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
    await ctx.db.insert("userProfiles", { authSubject: userId, email, displayName: email.split("@")[0], status: "active", createdAt: 1, updatedAt: 1 });
    return { subject: `${userId}|test-session` };
  });
}

const TERMS = "1. Your contribution to the Solar Switch App Academy is non-refundable.";

/** A pretend Pesapal: counts orders submitted and answers status checks with `status`. */
function fakePesapal() {
  const state = {
    submitted: [] as Record<string, unknown>[],
    status: { status_code: 0, amount: 0, currency: "UGX", payment_method: "Visa", payment_account: "476173**0010", confirmation_code: "CONF-1" } as Record<string, unknown>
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
  const option = (category: "kattale" | "full", connector: string, providerFeePercent?: number) =>
    asOwner.mutation(api.payments.saveOption, {
      tenantId, category, connector, mode: "sandbox", name: category === "kattale" ? "Pesapal" : "Test", accountsOnly: false, terms: TERMS, questions: [], providerFeePercent
    });
  const { optionId: kattale } = await option("kattale", "pesapal", 3.5);
  await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId: kattale, enabled: true });
  const order = { items: [{ productId, quantity: 1 }], deliveryLocation: "Kampala", name: "Grace Namuli", phone: "+256700000000" };
  // A guest checks out with Kattale (the shop price is UGX 125,000).
  const checkout = (contributionMinor?: number) =>
    t.mutation(api.payments.startCheckout, { ...order, optionId: kattale, termsVersion: 1, answers: [], contributionMinor });
  return { t, tenantId, asOwner, option, kattale, order, checkout };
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

describe("Checkout with Kattale (Academy contribution, Pesapal sandbox)", () => {
  test("a fifth checkout button, shown only once Pesapal's keys are set; the other buttons stay", async () => {
    const { t, asOwner, tenantId, option } = await setup();
    const { optionId: full } = await option("full", "test");
    await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId: full, enabled: true });
    const shown = await t.query(api.payments.checkoutOptions, {});
    expect(shown.categories.map((c) => c.category)).toEqual(["full", "kattale"]);
    const kattale = shown.categories.find((c) => c.category === "kattale")!.options[0];
    expect(kattale).toMatchObject({ contribution: { min: 5_000 }, providerFeePercent: 3.5, sandbox: true });
    expect(shown.categories.find((c) => c.category === "full")!.options[0].contribution).toBeNull();

    vi.stubEnv("PESAPAL_SANDBOX_IPN_ID", "");
    expect((await t.query(api.payments.checkoutOptions, {})).categories.map((c) => c.category)).toEqual(["full"]);
  });

  test("the contribution is required, at least UGX 5,000, added to the bill; refused on other buttons", async () => {
    const { t, asOwner, tenantId, option, order, checkout } = await setup();
    await expect(checkout()).rejects.toThrow(/at least UGX 5,000/);
    await expect(checkout(4_999)).rejects.toThrow(/smallest contribution/);
    const started = (await checkout(10_000))!;
    const plan = await t.run((ctx) => ctx.db.get(started.planId));
    expect(plan).toMatchObject({ category: "kattale", orderTotalMinor: 125_000, contributionMinor: 10_000, feeMinor: 0, amountMinor: 135_000, status: "awaiting_payment" });

    const status = await t.query(api.payments.planStatus, { planId: started.planId, key: started.accessKey });
    // Pesapal's fee is not on the bill; the buyer sees an estimate of it (3.5% of UGX 135,000).
    expect(status).toMatchObject({ contributionMinor: 10_000, amountMinor: 135_000, payOnline: true, providerName: "Pesapal", providerFeePercent: 3.5, providerFeeEstimateMinor: 4_725 });

    const { optionId: full } = await option("full", "test");
    await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId: full, enabled: true });
    await expect(t.mutation(api.payments.startCheckout, { ...order, optionId: full, termsVersion: 1, answers: [], contributionMinor: 5_000 })).rejects.toThrow(/only taken with Checkout with Kattale/);
  });

  test("paid through Pesapal: the order is paid and the Academy gets the full contribution, once", async () => {
    const { t, tenantId, asOwner, checkout } = await setup();
    const pesapal = fakePesapal();
    const started = (await checkout(10_000))!;
    const link = { planId: started.planId, key: started.accessKey };

    expect(await t.action(api.pesapalCheckout.openPage, link)).toEqual({ url: "https://pay.test/frame/1" });
    expect(pesapal.submitted[0]).toMatchObject({ amount: 135_000, currency: "UGX", notification_id: "ipn-1", callback_url: "https://www.solarswitchapp.com/pay/return" });
    // Opening it again shows the same Pesapal page: no second payment at Pesapal.
    expect(await t.action(api.pesapalCheckout.openPage, link)).toEqual({ url: "https://pay.test/frame/1" });
    expect(pesapal.submitted).toHaveLength(1);
    await expect(t.action(api.pesapalCheckout.openPage, { ...link, key: "wrong" })).rejects.toThrow(/not valid/);

    // Not paid yet: nothing changes.
    expect(await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0001" })).toMatchObject({ status: "pending" });
    // Pesapal confirms, with its own fee on top (UGX 4,725): accepted, the bill was covered.
    pesapal.status = { ...pesapal.status, status_code: 1, amount: 139_725 };
    expect(await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0001" })).toMatchObject({ status: "completed" });
    // The IPN reports it again: still paid once, credited once.
    const ipn = await t.fetch("/pesapal/ipn?OrderTrackingId=track-0000-0001&OrderMerchantReference=x&OrderNotificationType=IPNCHANGE");
    expect(await ipn.json()).toEqual({ orderNotificationType: "IPNCHANGE", orderTrackingId: "track-0000-0001", orderMerchantReference: "x", status: 200 });

    const plan = await t.run((ctx) => ctx.db.get(started.planId));
    expect(plan!.status).toBe("paid");
    expect((await t.run((ctx) => ctx.db.get(started.orderId)))!.payment).toMatchObject({ status: "paid" });
    const fund = await asOwner.query(api.payments.academyFund, { tenantId });
    expect(fund).toMatchObject({ balanceMinor: 10_000, contributions: 1 });
    expect(fund.entries).toEqual([expect.objectContaining({ kind: "contribution", amountMinor: 10_000, contributorName: "Grace Namuli" })]);

    // The return page finds the plan from Pesapal's tracking id.
    expect(await t.action(api.pesapalCheckout.returnTo, { trackingId: "track-0000-0001" })).toEqual(link);
    expect(await t.action(api.pesapalCheckout.returnTo, { trackingId: "not-ours-0000" })).toBeNull();
    expect(await t.action(api.pesapalCheckout.returnTo, { trackingId: "bad id!" })).toBeNull();
  });

  test("an underpayment or another currency never settles; a failed try opens a new payment next time", async () => {
    const { t, checkout } = await setup();
    const pesapal = fakePesapal();
    const started = (await checkout(5_000))!;
    const link = { planId: started.planId, key: started.accessKey };
    await t.action(api.pesapalCheckout.openPage, link);

    pesapal.status = { ...pesapal.status, status_code: 1, amount: 100_000 };
    expect(await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0001" })).toMatchObject({ status: "pending" });
    pesapal.status = { ...pesapal.status, status_code: 1, amount: 130_000, currency: "KES" };
    expect(await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0001" })).toMatchObject({ status: "pending" });
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!.status).toBe("awaiting_payment");

    pesapal.status = { ...pesapal.status, status_code: 2, currency: "UGX" };
    expect(await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0001" })).toMatchObject({ status: "failed" });
    expect(await t.action(api.pesapalCheckout.openPage, link)).toEqual({ url: "https://pay.test/frame/2" });
    expect(pesapal.submitted).toHaveLength(2);
    expect(await t.run(async (ctx) => (await ctx.db.query("academyFund").collect()).length)).toBe(0);
  });

  test("the contribution is non-refundable; only a provider's chargeback takes it out, as its own entry", async () => {
    const { t, tenantId, asOwner, checkout } = await setup();
    const pesapal = fakePesapal();
    const started = (await checkout(20_000))!;
    await t.action(api.pesapalCheckout.openPage, { planId: started.planId, key: started.accessKey });
    pesapal.status = { ...pesapal.status, status_code: 1, amount: 145_000 };
    await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0001" });
    // A paid plan cannot be cancelled, so the contribution stays.
    await expect(asOwner.mutation(api.payments.cancelPlan, { tenantId, planId: started.planId })).rejects.toThrow(/cannot be cancelled/);
    expect((await asOwner.query(api.payments.academyFund, { tenantId })).balanceMinor).toBe(20_000);

    pesapal.status = { ...pesapal.status, status_code: 3 };
    expect(await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0001" })).toMatchObject({ status: "reversed" });
    await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0001" });
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!.status).toBe("awaiting_payment");
    const fund = await asOwner.query(api.payments.academyFund, { tenantId });
    expect(fund.balanceMinor).toBe(0);
    expect(fund.entries.map((e) => [e.kind, e.amountMinor])).toEqual([["reversal", -20_000], ["contribution", 20_000]]);
  });

  test("the Academy fund is for the super admin only", async () => {
    const { t, tenantId } = await setup();
    const someone = await registerUser(t, "someone@mail.com");
    await expect(t.withIdentity({ subject: someone.subject }).query(api.payments.academyFund, { tenantId })).rejects.toThrow();
  });
});
