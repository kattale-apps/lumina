/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { applicationFeeFor, takesApplicationFee } from "./lib/paymentConnectors";
import { addDays, ugandaToday } from "./lib/planSchedule";

/** What every application sends with it: the proposed plan, the standard terms, the reminders allowed. */
const PLAN = () => ({
  proposal: { depositMinor: 25_000, instalments: 4, frequency: "monthly" as const, firstDueDate: addDays(ugandaToday(Date.now()), 30) },
  standardTermsVersion: 1,
  reminderConsent: { call: true, sms: true, email: true }
});

const modules = import.meta.glob("./**/*.*s");
type T = ReturnType<typeof convexTest>;

async function registerUser(t: T, email: string) {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email });
    const profileId = await ctx.db.insert("userProfiles", { authSubject: userId, email, displayName: email.split("@")[0], status: "active", createdAt: 1, updatedAt: 1 });
    return { subject: `${userId}|test-session`, profileId };
  });
}

/** A pretend Pesapal: counts orders submitted and answers status checks with `status`. */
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

  // A signed-in customer with an account (application buttons are for account holders).
  const customer = await registerUser(t, "grace@example.ug");
  await t.run((ctx) => ctx.db.insert("customerAccounts", { tenantId, userId: customer.profileId, name: "Grace Namuli", phone: "+256700000000", createdAt: 1 }));
  const asCustomer = t.withIdentity({ subject: customer.subject });
  const order = { items: [{ productId, quantity: 1 }], deliveryLocation: "Kampala", name: "Grace Namuli", phone: "+256700000000" };
  return { t, tenantId, asOwner, asCustomer, order };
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

describe("Application fee (instalments, pay as you use, save up for it)", () => {
  test("a % of the order total and/or a fixed amount; the app's own Save in app has none", () => {
    expect(applicationFeeFor(125_000, { percent: 2, fixedMinor: 0 })).toBe(2_500);
    expect(applicationFeeFor(125_000, { percent: 0, fixedMinor: 20_000 })).toBe(20_000);
    expect(applicationFeeFor(125_001, { percent: 2, fixedMinor: 10_000 })).toBe(12_501);
    expect(takesApplicationFee({ category: "payg", connector: "payplug" })).toBe(true);
    expect(takesApplicationFee({ category: "wallet", connector: "sevenhills_sacco" })).toBe(true);
    expect(takesApplicationFee({ category: "wallet", connector: "solar_switch_wallet" })).toBe(false);
    expect(takesApplicationFee({ category: "full", connector: "pesapal" })).toBe(false);
  });

  test("the buyer pays only the application fee through Pesapal; then the application waits for the provider; the fee is never refunded", async () => {
    const { t, tenantId, asOwner, asCustomer, order } = await setup();
    const pesapal = fakePesapal();
    const base = { tenantId, category: "payg" as const, connector: "payplug", mode: "sandbox" as const, name: "By MoMo, by card", providerName: "PayPlug", accountsOnly: true, terms: "The application fee is non-refundable.", questions: [] };
    const { optionId } = await asOwner.mutation(api.payments.saveOption, base);
    // Not without an application fee.
    await expect(asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId, enabled: true })).rejects.toThrow(/Set the application fee/);
    await asOwner.mutation(api.payments.saveOption, { ...base, optionId, applicationFeePercent: 2, applicationFeeFixedMinor: 10_000, feePercent: 5, providerFeePercent: 3.5 });
    await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId, enabled: true });

    const shown = (await t.query(api.payments.checkoutOptions, {})).categories.find((c) => c.category === "payg")!.options[0];
    // No other fee on an application; the buyer sees the fee rule and who takes it.
    expect(shown).toMatchObject({ application: true, applicationFee: { percent: 2, fixedMinor: 10_000 }, payThrough: "Pesapal", feePercent: 0, comingSoon: false });
    const consent = shown.questions.find((q) => q.key === "share_consent")!;
    expect(consent.label).toMatch(/with PayPlug/);

    // UGX 125,000 order: 2% (2,500) + 10,000 = UGX 12,500.
    const started = (await asCustomer.mutation(api.payments.startCheckout, { ...order, optionId, termsVersion: shown.termsVersion, answers: [{ key: "share_consent", value: "yes" }], ...PLAN() }))!;
    const plan = await t.run((ctx) => ctx.db.get(started.planId));
    expect(plan).toMatchObject({ category: "payg", orderTotalMinor: 125_000, feeMinor: 0, applicationFeeMinor: 12_500, amountMinor: 12_500, payVia: "pesapal", status: "awaiting_payment" });
    const link = { planId: started.planId, key: started.accessKey };
    expect(await t.query(api.payments.planStatus, link)).toMatchObject({ applicationFeeMinor: 12_500, payOnline: true, providerName: "Pesapal", financierName: "PayPlug", providerFeeEstimateMinor: 438 });

    expect(await t.action(api.pesapalCheckout.openPage, link)).toEqual({ url: "https://pay.test/frame/1" });
    expect(pesapal.submitted[0]).toMatchObject({ amount: 12_500, currency: "UGX", description: expect.stringMatching(/application fee/) });
    pesapal.status = { ...pesapal.status, status_code: 1, amount: 12_938 };
    expect(await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0001" })).toMatchObject({ status: "completed" });

    // The fee is paid: the application goes to PayPlug. The order itself is not paid.
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!.status).toBe("awaiting_decision");
    expect((await t.run((ctx) => ctx.db.get(started.orderId)))!.payment).toMatchObject({ status: "awaiting" });

    // Declined: the application fee stays paid (non-refundable).
    await asOwner.mutation(api.payments.decideApplication, { tenantId, planId: started.planId, outcome: "declined" });
    const ledger = await t.run((ctx) => ctx.db.query("paymentLedger").collect());
    expect(ledger.filter((r) => r.kind === "refund")).toHaveLength(0);
    expect(ledger.filter((r) => r.status === "succeeded")).toEqual([expect.objectContaining({ kind: "payment", amountMinor: 12_500, connector: "pesapal" })]);
  });

  test("a chargeback of the fee sends the application back to waiting for its fee", async () => {
    const { t, tenantId, asOwner, asCustomer, order } = await setup();
    const pesapal = fakePesapal();
    const { optionId } = await asOwner.mutation(api.payments.saveOption, {
      tenantId, category: "wallet", connector: "sevenhills_sacco", mode: "sandbox", name: "By MoMo, by card", accountsOnly: true, terms: "T", questions: [], applicationFeeFixedMinor: 20_000
    });
    await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId, enabled: true });
    const started = (await asCustomer.mutation(api.payments.startCheckout, { ...order, optionId, termsVersion: 1, answers: [{ key: "share_consent", value: "yes" }], ...PLAN() }))!;
    await t.action(api.pesapalCheckout.openPage, { planId: started.planId, key: started.accessKey });
    pesapal.status = { ...pesapal.status, status_code: 1, amount: 20_000 };
    await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0001" });
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!.status).toBe("awaiting_decision");
    pesapal.status = { ...pesapal.status, status_code: 3 };
    await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0001" });
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!.status).toBe("awaiting_payment");
  });

  test("Save in app has no application fee, and can be switched on (top-ups through Pesapal)", async () => {
    const { tenantId, asOwner } = await setup();
    const { optionId } = await asOwner.mutation(api.payments.saveOption, {
      tenantId, category: "wallet", connector: "solar_switch_wallet", mode: "sandbox", name: "Save in app", accountsOnly: true, terms: "T", questions: [], applicationFeePercent: 5, comingSoon: true
    });
    const admin = await asOwner.query(api.payments.adminOptions, { tenantId });
    const row = admin.options.find((o) => o._id === optionId)!;
    expect(row.comingSoon).toBe(true);
    expect(row.applicationFeePercent).toBeUndefined();
    await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId, enabled: true });
    expect((await asOwner.query(api.payments.adminOptions, { tenantId })).options.find((o) => o._id === optionId)!.enabled).toBe(true);
  });
});
