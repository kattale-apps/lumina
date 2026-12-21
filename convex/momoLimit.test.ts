/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
type T = ReturnType<typeof convexTest>;

async function registerUser(t: T, email: string) {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email });
    const profileId = await ctx.db.insert("userProfiles", { authSubject: userId, email, displayName: email.split("@")[0], status: "active", createdAt: 1, updatedAt: 1 });
    return { subject: `${userId}|test-session`, profileId };
  });
}

/** A pretend Pesapal: records orders submitted and answers status checks with `status`. */
function fakePesapal() {
  const state = {
    submitted: [] as Record<string, unknown>[],
    status: { status_code: 0, amount: 0, currency: "UGX", payment_method: "MTN", payment_account: "2567****000", confirmation_code: "CONF-1" } as Record<string, unknown>
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const u = String(url);
    if (u.includes("RequestToken")) return Response.json({ token: "tok", error: null, status: "200" });
    if (u.includes("SubmitOrderRequest")) {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      state.submitted.push(body);
      const n = state.submitted.length;
      return Response.json({ order_tracking_id: `track-0000-000${n}`, merchant_reference: body.id, redirect_url: `https://pay.test/frame/${n}`, error: null, status: "200" });
    }
    if (u.includes("GetTransactionStatus")) return Response.json({ ...state.status, error: null, status: "200" });
    return new Response("not found", { status: 404 });
  });
  return state;
}

beforeEach(() => {
  vi.stubEnv("PESAPAL_SANDBOX_CONSUMER_KEY", "key");
  vi.stubEnv("PESAPAL_SANDBOX_CONSUMER_SECRET", "secret");
  vi.stubEnv("PESAPAL_SANDBOX_IPN_ID", "ipn-1");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function setUp() {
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
  const { optionId } = await asOwner.mutation(api.payments.saveOption, {
    tenantId, category: "full", connector: "pesapal", mode: "sandbox", name: "By MoMo, by card", providerName: "Pesapal",
    accountsOnly: false, terms: "Pay in full.", questions: [], feeFixedMinor: 1_000
  });
  await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId, enabled: true });
  // 50 panels at UGX 125,000 plus the UGX 1,000 fee: UGX 6,251,000, above the limit.
  const started = (await t.mutation(api.payments.startCheckout, {
    items: [{ productId, quantity: 50 }], deliveryLocation: "Kampala", name: "Guest Buyer", phone: "+256700000009", optionId, termsVersion: 1, answers: []
  }))!;
  return { t, started, link: { planId: started.planId, key: started.accessKey } };
}

describe("Mobile money limit (UGX 5,000,000 in one payment)", () => {
  test("mobile money in parts: at most the limit in each payment, the order paid once all parts are", async () => {
    const { t, started, link } = await setUp();
    const pesapal = fakePesapal();
    expect(await t.query(api.payments.planStatus, link)).toMatchObject({
      payOnline: true, payNowMinor: 6_251_000, momo: { limitMinor: 5_000_000, dueMinor: 6_251_000, parts: 2, inParts: null }
    });

    // Paid by card first (one payment), then changed to parts: the unpaid page for the whole bill is closed.
    await t.mutation(api.payments.choosePayInParts, { ...link, inParts: false });
    await t.action(api.pesapalCheckout.openPage, link);
    expect(pesapal.submitted[0]).toMatchObject({ amount: 6_251_000 });
    await t.mutation(api.payments.choosePayInParts, { ...link, inParts: null });
    await t.mutation(api.payments.choosePayInParts, { ...link, inParts: true });
    const status = await t.query(api.payments.planStatus, link);
    expect(status).toMatchObject({ payNowMinor: 5_000_000, momo: { inParts: true, parts: 2 } });
    expect(status.payments).toEqual([]);

    await t.action(api.pesapalCheckout.openPage, link);
    expect(pesapal.submitted[1]).toMatchObject({ amount: 5_000_000, description: expect.stringMatching(/part payment$/) });
    pesapal.status = { ...pesapal.status, status_code: 1, amount: 5_000_000 };
    await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0002" });
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!.status).toBe("awaiting_payment");
    // The rest is below the limit: no choice to make, one more payment.
    expect(await t.query(api.payments.planStatus, link)).toMatchObject({ payNowMinor: 1_251_000, momo: null, paidMinor: 5_000_000 });

    await t.action(api.pesapalCheckout.openPage, link);
    expect(pesapal.submitted[2]).toMatchObject({ amount: 1_251_000 });
    pesapal.status = { ...pesapal.status, status_code: 1, amount: 1_251_000 };
    await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0003" });
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!.status).toBe("paid");
    expect((await t.run((ctx) => ctx.db.get(started.orderId)))!.payment).toMatchObject({ status: "paid" });
  });

  test("by card: one payment of the whole bill; a bill below the limit has no choice", async () => {
    const { t, started, link } = await setUp();
    const pesapal = fakePesapal();
    await t.mutation(api.payments.choosePayInParts, { ...link, inParts: false });
    expect(await t.query(api.payments.planStatus, link)).toMatchObject({ payNowMinor: 6_251_000, momo: { inParts: false } });
    await t.action(api.pesapalCheckout.openPage, link);
    expect(pesapal.submitted[0]).toMatchObject({ amount: 6_251_000, description: expect.not.stringMatching(/part/) });
    pesapal.status = { ...pesapal.status, status_code: 1, amount: 6_251_000 };
    await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0001" });
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!.status).toBe("paid");
    await expect(t.mutation(api.payments.choosePayInParts, { ...link, inParts: true })).rejects.toThrow(/not waiting/);
  });
});
