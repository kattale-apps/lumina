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
  const { optionId: fullId } = await asOwner.mutation(api.payments.saveOption, {
    tenantId, category: "full", connector: "pesapal", mode: "sandbox", name: "By MoMo, by card", providerName: "Pesapal", accountsOnly: false, terms: "Pay in full.", questions: []
  });
  await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId: fullId, enabled: true });
  const order = { items: [{ productId, quantity: 1 }], deliveryLocation: "Kampala" };
  return { t, tenantId, asOwner, asCustomer: customers[0], asOther: customers[1], optionId, fullId, order };
}

/** Tops up the wallet through the pretend Pesapal. */
async function topUp(t: T, pesapal: ReturnType<typeof fakePesapal>, as: ReturnType<T["withIdentity"]>, amount: number) {
  const { ledgerId } = await as.mutation(api.generalWallet.startTopUp, { amountMinor: amount });
  await as.action(api.pesapalCheckout.openWalletPage, { ledgerId });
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

describe("The wallet: one balance for any order; a goal is optional", () => {
  test("top up with no goal, pay part of any order from the wallet and the rest on Pesapal, withdraw for free", async () => {
    const { t, tenantId, asOwner, asCustomer, asOther, fullId, order } = await setup();
    const pesapal = fakePesapal();
    expect(await topUp(t, pesapal, asCustomer, 100_000)).toMatchObject({ status: "completed", planId: null });
    expect(pesapal.submitted[0]).toMatchObject({ amount: 100_000, description: "Solar Switch wallet top-up" });
    expect((await asCustomer.query(api.wallet.myWallet, {}))!.general).toMatchObject({ availableMinor: 100_000, canTopUp: true, sandbox: true });

    // Pay in full (UGX 125,000): 100,000 from the wallet, the rest on Pesapal.
    const started = (await asCustomer.mutation(api.payments.startCheckout, { ...order, optionId: fullId, termsVersion: 1, answers: [] }))!;
    const link = { planId: started.planId, key: started.accessKey };
    // Someone else holding the link never sees nor spends the buyer's wallet.
    expect(await asOther.query(api.generalWallet.forPlan, link)).toBeNull();
    await expect(asOther.mutation(api.generalWallet.payFromWallet, link)).rejects.toThrow(/Only the buyer/);
    expect(await asCustomer.query(api.generalWallet.forPlan, link)).toEqual({ availableMinor: 100_000, useMinor: 100_000, dueMinor: 125_000 });
    expect(await asCustomer.mutation(api.generalWallet.payFromWallet, link)).toEqual({ paidMinor: 100_000, leftMinor: 25_000 });
    expect(await t.query(api.payments.planStatus, link)).toMatchObject({ payNowMinor: 25_000, paidMinor: 100_000, status: "awaiting_payment" });
    await t.action(api.pesapalCheckout.openPage, link);
    expect(pesapal.submitted[1]).toMatchObject({ amount: 25_000 });
    pesapal.status = { ...pesapal.status, status_code: 1, amount: 25_000 };
    await t.action(internal.pesapalCheckout.check, { trackingId: "track-0000-0002" });
    expect((await t.run((ctx) => ctx.db.get(started.orderId)))!.payment).toMatchObject({ status: "paid" });

    // Top up again and withdraw some: waiting until the super admin pays it out.
    await topUp(t, pesapal, asCustomer, 30_000);
    await asCustomer.mutation(api.generalWallet.requestWithdrawal, { amountMinor: 10_000, phone: "+256 700 000000" });
    expect((await asCustomer.query(api.wallet.myWallet, {}))!.general).toMatchObject({ availableMinor: 20_000, pendingWithdrawalMinor: 10_000, spentMinor: 100_000 });
    const waiting = (await asOwner.query(api.savings.adminWithdrawals, { tenantId })).find((w) => w.status === "pending")!;
    expect(waiting).toMatchObject({ amountMinor: 10_000, number: "", customerName: "Grace Namuli" });
    await asOwner.mutation(api.savings.settleWithdrawal, { tenantId, ledgerId: waiting.id, outcome: "paid", reference: "MM-1" });
    expect((await asCustomer.query(api.wallet.myWallet, {}))!.general).toMatchObject({ availableMinor: 20_000, withdrawnMinor: 10_000, pendingWithdrawalMinor: 0 });
    await expect(asCustomer.mutation(api.generalWallet.requestWithdrawal, { amountMinor: 50_000, phone: "+256 700 000000" })).rejects.toThrow(/more than your wallet/);
  });

  test("a savings goal is bought with the wallet balance", async () => {
    const { t, asCustomer, optionId, order } = await setup();
    const pesapal = fakePesapal();
    const goal = (await asCustomer.mutation(api.payments.startCheckout, { ...order, optionId, termsVersion: 1, answers: [] }))!;
    await topUp(t, pesapal, asCustomer, 100_000);
    await expect(asCustomer.mutation(api.savings.buyWithSavings, { planId: goal.planId })).rejects.toThrow(/does not cover/);
    const shown = (await asCustomer.query(api.wallet.myWallet, {}))!.goals[0];
    expect(shown).toMatchObject({ walletMinor: 100_000, goalMinor: 125_000 });
    await topUp(t, pesapal, asCustomer, 30_000);
    expect(await asCustomer.mutation(api.savings.buyWithSavings, { planId: goal.planId })).toMatchObject({ totalMinor: 125_000, leftMinor: 5_000 });
    expect((await t.run((ctx) => ctx.db.get(goal.orderId)))!.payment).toMatchObject({ status: "paid" });
    const wallet = (await asCustomer.query(api.wallet.myWallet, {}))!;
    expect(wallet.general.availableMinor).toBe(5_000);
    expect(wallet.goals[0]).toMatchObject({ status: "paid", availableMinor: 0 });
    expect(wallet.savingsMinor).toBe(5_000);
  });
});
