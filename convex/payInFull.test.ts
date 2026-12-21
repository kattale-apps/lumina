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

describe("Pay in full with Pesapal (sandbox)", () => {
  test("a guest pays the whole order (plus any fee) on Pesapal's page; the order is paid; no Academy contribution", async () => {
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
    const pesapal = fakePesapal();

    const { optionId } = await asOwner.mutation(api.payments.saveOption, {
      tenantId, category: "full", connector: "pesapal", mode: "sandbox", name: "By MoMo, by card", providerName: "Pesapal",
      accountsOnly: false, terms: "Pay in full.", questions: [], feeFixedMinor: 1_000, providerFeePercent: 3.5
    });
    await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId, enabled: true });
    const shown = (await t.query(api.payments.checkoutOptions, {})).categories;
    expect(shown.map((c) => c.category)).toEqual(["full"]);
    expect(shown[0].options[0]).toMatchObject({ comingSoon: false, application: false, contribution: null, payThrough: "Pesapal" });

    const started = (await t.mutation(api.payments.startCheckout, {
      items: [{ productId, quantity: 1 }], deliveryLocation: "Kampala", name: "Guest Buyer", phone: "+256700000009", optionId, termsVersion: 1, answers: []
    }))!;
    const link = { planId: started.planId, key: started.accessKey };
    expect(await t.query(api.payments.planStatus, link)).toMatchObject({ payOnline: true, payNowMinor: 126_000, providerName: "Pesapal", status: "awaiting_payment" });
    expect(await t.action(api.pesapalCheckout.openPage, link)).toEqual({ url: "https://pay.test/frame/1" });
    expect(pesapal.submitted[0]).toMatchObject({ amount: 126_000, currency: "UGX", description: expect.stringMatching(/^Solar Switch order /) });

    pesapal.status = { ...pesapal.status, status_code: 1, amount: 130_410 };
    expect(await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0001" })).toMatchObject({ status: "completed" });
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!.status).toBe("paid");
    expect((await t.run((ctx) => ctx.db.get(started.orderId)))!.payment).toMatchObject({ status: "paid" });
    expect(await t.run((ctx) => ctx.db.query("academyFund").collect())).toEqual([]);
  });
});

describe("Operator command (command line only)", () => {
  test("switches an option on with the same checks and swaps placeholder terms for the starter terms", async () => {
    const t = convexTest(schema, modules);
    const owner = await registerUser(t, "owner@acme.ug");
    const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug" });
    const asOwner = t.withIdentity({ subject: owner.subject });
    const { optionId } = await asOwner.mutation(api.payments.saveOption, {
      tenantId, category: "full", connector: "pesapal", mode: "sandbox", name: "By MoMo, by card", providerName: "Pesapal",
      accountsOnly: false, terms: "Coming soon.", questions: []
    });
    const done = await t.mutation(internal.payments.operatorSetOption, { optionId, enabled: true, terms: "starter" });
    expect(done).toMatchObject({ enabled: true, termsVersion: 2 });
    const option = (await t.run((ctx) => ctx.db.get(optionId)))!;
    expect(option.terms).toContain("You pay the full price of your order");
    // Same terms again: no new version.
    expect(await t.mutation(internal.payments.operatorSetOption, { optionId, terms: "starter" })).toMatchObject({ termsVersion: 2 });

    // A financier option without its application fee cannot be switched on, as on the Payments page.
    const { optionId: plan } = await asOwner.mutation(api.payments.saveOption, {
      tenantId, category: "instalments", connector: "manual_financier", mode: "sandbox", name: "Plan", providerName: "Partner",
      accountsOnly: true, terms: "Coming soon.", questions: []
    });
    await expect(t.mutation(internal.payments.operatorSetOption, { optionId: plan, enabled: true })).rejects.toThrow(/application fee/);
  });
});
