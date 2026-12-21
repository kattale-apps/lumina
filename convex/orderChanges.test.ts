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
  const buyer = await registerUser(t, "buyer@mail.com");
  const asBuyer = t.withIdentity({ subject: buyer.subject });
  await asBuyer.mutation(api.shop.registerCustomer, { name: "Buyer", phone: "+256 700 000000" });
  return { t, tenantId, asOwner, asBuyer, productId, cable };
}

describe("My orders: order again, change an order before paying", () => {
  test("a new, unpaid order can be changed: the changed one replaces it, which is cancelled", async () => {
    const { t, tenantId, asOwner, asBuyer, productId, cable } = await setup();
    const first = await asBuyer.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 1 }], deliveryLocation: "Mbale" });
    let mine = await asBuyer.query(api.shop.myOrders, {});
    expect(mine[0]).toMatchObject({ changeable: true, status: "new" });

    const second = await asBuyer.mutation(api.shop.placeOrder, {
      items: [{ productId, quantity: 2 }, { productId: cable, quantity: 12 }], deliveryLocation: "Mbale", replacesOrderId: first.orderId!
    });
    mine = await asBuyer.query(api.shop.myOrders, {});
    expect(mine.map((o) => [o.number, o.status])).toEqual([[second.number, "new"], [first.number, "cancelled"]]);
    expect(mine[1].changeable).toBe(false);
    // Cables sold by the metre say so.
    expect(mine[0].items.find((i) => i.productId === cable)).toMatchObject({ quantity: 12, perMetre: true });

    // A cancelled (or confirmed) order cannot be replaced again.
    await expect(asBuyer.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 1 }], deliveryLocation: "Mbale", replacesOrderId: first.orderId! })).rejects.toThrow(/can no longer be changed/);
    await asOwner.mutation(api.shop.setOrderStatus, { tenantId, orderId: second.orderId!, status: "confirmed" });
    expect((await asBuyer.query(api.shop.myOrders, {}))[0].changeable).toBe(false);
    await expect(asBuyer.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 1 }], deliveryLocation: "Mbale", replacesOrderId: second.orderId! })).rejects.toThrow(/can no longer be changed/);
    void t;
  });

  test("only its own customer can change an order, and not once money has come in", async () => {
    const { t, tenantId, asOwner, asBuyer, productId } = await setup();
    const placed = await asBuyer.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 1 }], deliveryLocation: "Mbale" });
    // A guest (or anyone else) cannot replace it.
    await expect(t.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 1 }], deliveryLocation: "x", name: "Guest", phone: "+256 700 000111", replacesOrderId: placed.orderId! })).rejects.toThrow(/not found in your orders/);
    const other = await registerUser(t, "other@mail.com");
    const asOther = t.withIdentity({ subject: other.subject });
    await asOther.mutation(api.shop.registerCustomer, { name: "Other", phone: "+256 700 000222" });
    await expect(asOther.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 1 }], deliveryLocation: "x", replacesOrderId: placed.orderId! })).rejects.toThrow(/not found in your orders/);

    // A payment received on it: no longer changeable.
    const { optionId } = await asOwner.mutation(api.payments.saveOption, {
      tenantId, category: "full", connector: "test", mode: "sandbox", name: "Test", accountsOnly: false, terms: "t", questions: []
    });
    await t.run(async (ctx) => {
      const order = (await ctx.db.get(placed.orderId!))!;
      const planId = await ctx.db.insert("paymentPlans", {
        tenantId: order.tenantId, orderId: order._id, optionId, category: "full", connector: "test", mode: "sandbox", optionName: "Test",
        status: "awaiting_payment", currency: "UGX", orderTotalMinor: order.totalMinor, feeMinor: 0, amountMinor: order.totalMinor,
        termsVersion: 1, termsText: "t", termsAcceptedAt: 1, answers: [], accessKey: "k", createdAt: 1, updatedAt: 1
      });
      await ctx.db.insert("paymentLedger", {
        tenantId: order.tenantId, planId, orderId: order._id, kind: "payment", status: "succeeded", amountMinor: 1000, currency: "UGX",
        reference: "R1", connector: "test", mode: "sandbox", createdAt: 1, settledAt: 1
      });
    });
    expect((await asBuyer.query(api.shop.myOrders, {}))[0].changeable).toBe(false);
  });
});
