/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
type T = ReturnType<typeof convexTest>;

async function registerUser(t: T, email: string) {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email });
    await ctx.db.insert("userProfiles", { authSubject: userId, email, displayName: email.split("@")[0], status: "active", createdAt: Date.now(), updatedAt: Date.now() });
    return { subject: `${userId}|test-session` };
  });
}

async function setup() {
  const t = convexTest(schema, modules);
  const owner = await registerUser(t, "owner@acme.ug");
  const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug" });
  const asOwner = t.withIdentity({ subject: owner.subject });
  await asOwner.mutation(api.estimator.updateEstimatorSettings, { tenantId, enabled: true, tariffPerKwh: 800 });
  await asOwner.mutation(api.catalogue.loadStandardCategories, { tenantId });
  const cats = (await asOwner.query(api.catalogue.listCategories, { tenantId })).categories;
  const { productId } = await asOwner.mutation(api.products.createProduct, {
    tenantId, categoryId: cats.find((c) => c.key === "pv_panel")!.id, name: "Panel", brand: "B", model: "M1", sku: "P-1",
    specValues: { rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2, voc_temp_coeff: -0.27, max_system_voltage: 1500 }
  });
  await asOwner.mutation(api.products.setCost, { productId, currency: "UGX", amount: 100_000 });
  await asOwner.mutation(api.margins.setMarginRule, { tenantId, scope: "default", marginPercent: 25, floorMarginPercent: 10 });
  const { productId: cable } = await asOwner.mutation(api.products.createProduct, {
    tenantId, categoryId: cats.find((c) => c.key === "cable")!.id, name: "Silicone wire 10 AWG (per metre)", brand: "C", model: "10#", sku: "C-10",
    specValues: { cable_type: "Battery", conductor_size: 5.26, awg: 10, length: 1 }
  });
  await asOwner.mutation(api.products.setCost, { productId: cable, currency: "UGX", amount: 2_000 });
  return { t, tenantId, asOwner, productId };
}

describe("Staff buy too, and every order shows where its payment stands", () => {
  test("staff buy for themselves (their own orders) or for a customer (shown as placed for them)", async () => {
    const { t, tenantId, asOwner, productId } = await setup();
    // For themselves: an account of their own is made from the name and phone typed.
    const mine = await asOwner.mutation(api.shop.placeOrder, {
      items: [{ productId, quantity: 1 }], deliveryLocation: "Kampala", name: "Owner", phone: "+256 701 000001", forSelf: true
    });
    // For a customer: the customer's name and phone; not on the staff member's account.
    const theirs = await asOwner.mutation(api.shop.placeOrder, {
      items: [{ productId, quantity: 2 }], deliveryLocation: "Gulu", name: "Customer Jane", phone: "+256 702 000002"
    });
    const account = await asOwner.query(api.shop.myAccount, {});
    expect(account).toMatchObject({ signedIn: true, account: { name: "Owner" } });

    const orders = await asOwner.query(api.shop.myOrders, {});
    expect(orders.map((o) => [o.id, o.placedFor, o.changeable, o.payment])).toEqual([
      [theirs.orderId, "Customer Jane", false, null],
      [mine.orderId, null, true, null]
    ]);

    const listing = await asOwner.query(api.shop.listOrders, { tenantId });
    const kinds = Object.fromEntries(listing.orders.map((o) => [o.id, o.originator.kind]));
    expect(kinds[mine.orderId!]).toBe("staff_self");
    expect(kinds[theirs.orderId!]).toBe("staff");
  });

  test("an unpaid checkout: Continue to pay for the buyer; the super admin sees it as not paid, with its plan", async () => {
    const { t, tenantId, asOwner, productId } = await setup();
    const { optionId } = await asOwner.mutation(api.payments.saveOption, {
      tenantId, category: "full", connector: "test", mode: "sandbox", name: "Test", accountsOnly: false, terms: "t", questions: []
    });
    await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId, enabled: true });
    const started = (await asOwner.mutation(api.payments.startCheckout, {
      items: [{ productId, quantity: 1 }], deliveryLocation: "Kampala", name: "Owner", phone: "+256 701 000001", forSelf: true,
      optionId, termsVersion: 1, answers: []
    }))!;
    const [order] = await asOwner.query(api.shop.myOrders, {});
    expect(order.payment).toMatchObject({ state: "not_paid", dueMinor: 125_000, link: `/pay/${started.planId}?k=${encodeURIComponent(started.accessKey)}` });

    const admin = (await asOwner.query(api.shop.listOrders, { tenantId })).orders[0];
    expect(admin.payment).toMatchObject({ state: "not_paid", planId: started.planId, dueMinor: 125_000, categoryLabel: expect.any(String) });
    expect(JSON.stringify(admin.payment)).not.toContain(started.accessKey);

    // Not paid yet: its items can still change, from the payment page too (only for its buyer).
    const link = { planId: started.planId, key: started.accessKey };
    expect(await asOwner.query(api.payments.changeInfo, link)).toMatchObject({ orderId: started.orderId, items: [{ productId, quantity: 1 }] });
    expect(await t.query(api.payments.changeInfo, link)).toBeNull();

    await asOwner.mutation(api.payments.sandboxSettle, { planId: started.planId, key: started.accessKey, outcome: "succeeded" });
    expect(await asOwner.query(api.payments.changeInfo, link)).toBeNull();
    const [paid] = await asOwner.query(api.shop.myOrders, {});
    expect(paid.payment).toMatchObject({ state: "paid", link: null });
    // The wallet is theirs too (the plan is on their own account).
    expect(await asOwner.query(api.wallet.myWallet, {})).not.toBeNull();
  });
});
