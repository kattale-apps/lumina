/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { savingsBalance } from "./lib/savings";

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

  const customers = [];
  for (const [email, name, phone] of [["grace@example.ug", "Grace Namuli", "+256700000000"], ["paul@example.ug", "Paul Okello", "+256700000001"]]) {
    const c = await registerUser(t, email);
    await t.run((ctx) => ctx.db.insert("customerAccounts", { tenantId, userId: c.profileId, name, phone, createdAt: 1 }));
    customers.push(t.withIdentity({ subject: c.subject }));
  }
  const { optionId } = await asOwner.mutation(api.payments.saveOption, {
    tenantId, category: "wallet", connector: "solar_switch_wallet", mode: "sandbox", name: "Save in app", accountsOnly: true,
    terms: "Save in amounts you choose. Withdraw any time, free.", questions: [], providerFeePercent: 3.5
  });
  await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId, enabled: true });
  const order = { items: [{ productId, quantity: 1 }], deliveryLocation: "Kampala" };
  return { t, tenantId, asOwner, asCustomer: customers[0], asOther: customers[1], optionId, order };
}

/** Saves `amount` through the pretend Pesapal. */
async function save(t: T, pesapal: ReturnType<typeof fakePesapal>, as: ReturnType<T["withIdentity"]>, planId: any, amount: number) {
  const link = await as.mutation(api.savings.startTopUp, { planId, amountMinor: amount });
  await t.action(api.pesapalCheckout.openPage, link);
  pesapal.status = { ...pesapal.status, status_code: 1, amount };
  return await t.action(internal.pesapalCheckout.check, { trackingId: `track-0000-000${pesapal.submitted.length}` });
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

describe("Save in app", () => {
  test("balance: top-ups in, withdrawals (waiting or paid) and purchases out", () => {
    const rows = [
      { kind: "payment", status: "succeeded", purpose: "saving", amountMinor: 50_000 },
      { kind: "payment", status: "failed", purpose: "saving", amountMinor: 70_000 },
      { kind: "refund", status: "succeeded", purpose: "withdrawal", amountMinor: 5_000 },
      { kind: "refund", status: "pending", purpose: "withdrawal", amountMinor: 3_000 },
      { kind: "refund", status: "failed", purpose: "withdrawal", amountMinor: 9_000 }
    ];
    expect(savingsBalance(rows, 0)).toEqual({ savedMinor: 50_000, withdrawnMinor: 5_000, pendingWithdrawalMinor: 3_000, spentMinor: 0, availableMinor: 42_000 });
    expect(savingsBalance(rows, 40_000).availableMinor).toBe(2_000);
  });

  test("no application fee, nothing paid at checkout; account holders only", async () => {
    const { t, asCustomer, optionId, order } = await setup();
    const shown = (await t.query(api.payments.checkoutOptions, {})).categories.find((c) => c.category === "wallet")!.options[0];
    expect(shown).toMatchObject({ saveInApp: true, application: false, applicationFee: null, comingSoon: false, feePercent: 0 });
    await expect(t.mutation(api.payments.startCheckout, { ...order, name: "Guest", phone: "+256700000009", optionId, termsVersion: 1, answers: [] })).rejects.toThrow(/sign in/i);
    const started = (await asCustomer.mutation(api.payments.startCheckout, { ...order, optionId, termsVersion: 1, answers: [] }))!;
    expect(started.saveInApp).toBe(true);
    expect(await t.run((ctx) => ctx.db.get(started.planId))).toMatchObject({ status: "awaiting_payment", feeMinor: 0, payVia: "pesapal", amountMinor: 125_000 });
    expect(await t.run((ctx) => ctx.db.query("paymentLedger").collect())).toEqual([]);
    // Pesapal opens only for a top-up the buyer chose.
    await expect(t.action(api.pesapalCheckout.openPage, { planId: started.planId, key: started.accessKey })).rejects.toThrow(/how much to save/);
  });

  test("save any amount; the goal follows today's price; buy with savings; withdraw free of charge", async () => {
    const { t, tenantId, asOwner, asCustomer, asOther, optionId, order } = await setup();
    const pesapal = fakePesapal();
    const { planId, orderId } = (await asCustomer.mutation(api.payments.startCheckout, { ...order, optionId, termsVersion: 1, answers: [] }))!;
    await expect(asCustomer.mutation(api.savings.startTopUp, { planId, amountMinor: 500 })).rejects.toThrow(/from 1,000/);
    await expect(asOther.mutation(api.savings.startTopUp, { planId, amountMinor: 5_000 })).rejects.toThrow(/does not exist/);

    await save(t, pesapal, asCustomer, planId, 50_000);
    expect(pesapal.submitted[0]).toMatchObject({ amount: 50_000, description: expect.stringMatching(/savings/) });
    // A top-up never "pays" the order: the buyer decides when to buy.
    expect((await t.run((ctx) => ctx.db.get(planId)))!.status).toBe("awaiting_payment");
    let goal = (await asCustomer.query(api.wallet.myWallet, {}))!.goals[0];
    expect(goal).toMatchObject({ savedMinor: 50_000, availableMinor: 50_000, goalMinor: 125_000, available: true });
    await expect(asCustomer.mutation(api.savings.buyWithSavings, { planId })).rejects.toThrow(/does not cover/);

    // The price goes up (exchange rate): the goal follows it. Nothing was reserved at the old price.
    await asOwner.mutation(api.margins.setMarginRule, { tenantId, scope: "default", marginPercent: 30, floorMarginPercent: 10 });
    goal = (await asCustomer.query(api.wallet.myWallet, {}))!.goals[0];
    expect(goal).toMatchObject({ goalMinor: 130_000, startTotalMinor: 125_000 });

    // Withdrawals: free, any time; the super admin pays out (or not: the money stays saved).
    await expect(asCustomer.mutation(api.savings.requestWithdrawal, { planId, amountMinor: 60_000, phone: "0700000000" })).rejects.toThrow(/more than your savings/);
    await asCustomer.mutation(api.savings.requestWithdrawal, { planId, amountMinor: 10_000, phone: "0700000000" });
    await asCustomer.mutation(api.savings.requestWithdrawal, { planId, amountMinor: 5_000, phone: "0700000000" });
    expect((await asCustomer.query(api.wallet.myWallet, {}))!.goals[0]).toMatchObject({ availableMinor: 35_000, pendingWithdrawalMinor: 15_000 });
    const waiting = await asOwner.query(api.savings.adminWithdrawals, { tenantId });
    expect(waiting.map((w) => [w.amountMinor, w.status, w.customerName])).toEqual([[10_000, "pending", "Grace Namuli"], [5_000, "pending", "Grace Namuli"]]);
    await expect(asOwner.mutation(api.savings.settleWithdrawal, { tenantId, ledgerId: waiting[0].id, outcome: "paid" })).rejects.toThrow(/reference/);
    await asOwner.mutation(api.savings.settleWithdrawal, { tenantId, ledgerId: waiting[0].id, outcome: "paid", reference: "MP123" });
    await asOwner.mutation(api.savings.settleWithdrawal, { tenantId, ledgerId: waiting[1].id, outcome: "not_paid", note: "Wrong number" });
    await expect(asCustomer.mutation(api.savings.settleWithdrawal, { tenantId, ledgerId: waiting[1].id, outcome: "paid", reference: "x" })).rejects.toThrow();
    goal = (await asCustomer.query(api.wallet.myWallet, {}))!.goals[0];
    // Free of charge: exactly what was asked for left the savings.
    expect(goal).toMatchObject({ savedMinor: 50_000, withdrawnMinor: 10_000, pendingWithdrawalMinor: 0, availableMinor: 40_000 });

    // Enough saved for today's price: bought at 130,000; what is left stays saved.
    await save(t, pesapal, asCustomer, planId, 100_000);
    const bought = await asCustomer.mutation(api.savings.buyWithSavings, { planId });
    expect(bought).toEqual({ totalMinor: 130_000, leftMinor: 10_000 });
    expect(await t.run((ctx) => ctx.db.get(orderId))).toMatchObject({ totalMinor: 130_000, payment: { status: "paid", paidBy: "Save in app" }, items: [expect.objectContaining({ unitPriceMinor: 130_000 })] });
    expect((await t.run((ctx) => ctx.db.get(planId)))!.status).toBe("paid");
    goal = (await asCustomer.query(api.wallet.myWallet, {}))!.goals[0];
    expect(goal).toMatchObject({ status: "paid", availableMinor: 10_000, goalMinor: 130_000 });
    await expect(asCustomer.mutation(api.savings.startTopUp, { planId, amountMinor: 5_000 })).rejects.toThrow(/closed/);
    await asCustomer.mutation(api.savings.requestWithdrawal, { planId, amountMinor: 10_000, phone: "0700000000" });
    expect((await asCustomer.query(api.wallet.myWallet, {}))!.savingsMinor).toBe(0);
  });

  test("stopping early changes nothing else: the savings stay the buyer's to withdraw", async () => {
    const { t, asCustomer, optionId, order } = await setup();
    const pesapal = fakePesapal();
    const { planId, orderId } = (await asCustomer.mutation(api.payments.startCheckout, { ...order, optionId, termsVersion: 1, answers: [] }))!;
    await save(t, pesapal, asCustomer, planId, 20_000);
    await asCustomer.mutation(api.savings.stopSaving, { planId });
    expect((await t.run((ctx) => ctx.db.get(planId)))!.status).toBe("cancelled");
    expect((await t.run((ctx) => ctx.db.get(orderId)))!.status).toBe("cancelled");
    const wallet = (await asCustomer.query(api.wallet.myWallet, {}))!;
    expect(wallet.goals[0]).toMatchObject({ status: "cancelled", availableMinor: 20_000 });
    expect(wallet.savingsMinor).toBe(20_000);
    await asCustomer.mutation(api.savings.requestWithdrawal, { planId, amountMinor: 20_000, phone: "0700000000" });
    expect((await asCustomer.query(api.wallet.myWallet, {}))!.goals[0]).toMatchObject({ availableMinor: 0, pendingWithdrawalMinor: 20_000 });
  });
});
