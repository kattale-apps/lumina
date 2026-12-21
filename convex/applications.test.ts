/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { addDays, ugandaToday } from "./lib/planSchedule";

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

  const customer = await registerUser(t, "grace@example.ug");
  await t.run((ctx) => ctx.db.insert("customerAccounts", { tenantId, userId: customer.profileId, name: "Grace Namuli", phone: "+256700000000", createdAt: 1 }));
  const asCustomer = t.withIdentity({ subject: customer.subject });

  // Two finance agents.
  const agents = [];
  for (const email of ["agent1@acme.ug", "agent2@acme.ug"]) {
    const agent = await registerUser(t, email);
    await t.mutation(internal.admin.grantMembership, { tenantSlug: "acme", email, role: "finance_agent" });
    agents.push({ ...agent, as: t.withIdentity({ subject: agent.subject }) });
  }

  // Pay in instalments with MicroPay: UGX 10,000 application fee, a 20% deposit at least, 6 months at most.
  const { optionId } = await asOwner.mutation(api.payments.saveOption, {
    tenantId, category: "instalments", connector: "micropay", mode: "sandbox", name: "By MoMo, by card", providerName: "MicroPay",
    accountsOnly: true, terms: "MicroPay's own terms.", questions: [], applicationFeeFixedMinor: 10_000, minDepositPercent: 20, maxMonths: 6
  });
  await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId, enabled: true });
  const order = { items: [{ productId, quantity: 1 }], deliveryLocation: "Kampala", name: "Grace Namuli", phone: "+256700000000" };
  const today = ugandaToday(Date.now());
  const apply = {
    ...order,
    optionId,
    termsVersion: 1,
    answers: [{ key: "share_consent", value: "yes" }],
    proposal: { depositMinor: 25_000, instalments: 4, frequency: "monthly" as const, firstDueDate: addDays(today, 30) },
    standardTermsVersion: 1,
    reminderConsent: { call: true, sms: true, email: false }
  };
  return { t, tenantId, asOwner, asCustomer, agents, optionId, apply, today };
}

/** Pays the plan's next payment through the pretend Pesapal, for `amount`. */
async function payThroughPesapal(t: T, pesapal: ReturnType<typeof fakePesapal>, link: { planId: never; key: string } | { planId: any; key: string }, amount: number) {
  await t.action(api.pesapalCheckout.openPage, link);
  const n = pesapal.submitted.length;
  pesapal.status = { ...pesapal.status, status_code: 1, amount };
  return await t.action(internal.pesapalCheckout.check, { trackingId: `track-0000-000${n}` });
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

describe("Applications: proposed plan, finance agent, wallet", () => {
  test("checkout takes the buyer's proposed plan, the standard terms and the reminders they allow", async () => {
    const { t, asCustomer, apply, today } = await setup();
    const shown = await t.query(api.payments.checkoutOptions, {});
    expect(shown.standardTerms).toMatchObject({ version: 1, graceDays: 7 });
    expect(shown.categories.find((c) => c.category === "instalments")!.options[0]).toMatchObject({ maxMonths: 6, minDepositPercent: 20 });

    const { proposal: _p, ...noProposal } = apply;
    await expect(asCustomer.mutation(api.payments.startCheckout, noProposal)).rejects.toThrow(/propose your payment plan/);
    await expect(asCustomer.mutation(api.payments.startCheckout, { ...apply, standardTermsVersion: 2 })).rejects.toThrow(/standard terms/);
    // UGX 125,000 order: the deposit must be at least 20% (25,000).
    await expect(asCustomer.mutation(api.payments.startCheckout, { ...apply, proposal: { ...apply.proposal, depositMinor: 24_999 } })).rejects.toThrow(/at least 25,000/);
    await expect(asCustomer.mutation(api.payments.startCheckout, { ...apply, proposal: { ...apply.proposal, instalments: 7 } })).rejects.toThrow(/At most 6 monthly/);

    const started = (await asCustomer.mutation(api.payments.startCheckout, apply))!;
    const plan = (await t.run((ctx) => ctx.db.get(started.planId)))!;
    expect(plan).toMatchObject({
      status: "awaiting_payment",
      applicationFeeMinor: 10_000,
      proposal: apply.proposal,
      // No plan charge in the default standard terms.
      proposedTotalMinor: 125_000,
      standardTerms: { version: 1, graceDays: 7, instalmentsChargePercent: 0 },
      reminderConsent: { call: true, sms: true, email: false, inApp: true }
    });
    expect(plan.standardTerms!.text).toMatch(/Missed payments/);
    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test("a proposed plan is refused on a pay-in-full option", async () => {
    const { tenantId, asOwner, asCustomer, apply } = await setup();
    const { optionId } = await asOwner.mutation(api.payments.saveOption, { tenantId, category: "full", connector: "test", mode: "sandbox", name: "Test", accountsOnly: false, terms: "T", questions: [] });
    await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId, enabled: true });
    await expect(asCustomer.mutation(api.payments.startCheckout, { ...apply, optionId, answers: [] })).rejects.toThrow(/only taken with an application/);
  });

  test("the super admin gives it to a finance agent, who approves it with the plan; the buyer pays from their wallet", async () => {
    const { t, tenantId, asOwner, asCustomer, agents, apply, today } = await setup();
    const pesapal = fakePesapal();
    const started = (await asCustomer.mutation(api.payments.startCheckout, apply))!;
    const link = { planId: started.planId, key: started.accessKey };
    await payThroughPesapal(t, pesapal, link, 10_000);
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!.status).toBe("awaiting_decision");
    const feeRow = (await t.run((ctx) => ctx.db.query("paymentLedger").collect()))[0];
    expect(feeRow).toMatchObject({ purpose: "application_fee", status: "succeeded", amountMinor: 10_000 });

    // Before it is given to them, an agent sees nothing and cannot decide.
    const [agent1, agent2] = agents;
    expect((await agent1.as.query(api.applications.list, { tenantId })).rows).toHaveLength(0);
    await expect(agent1.as.mutation(api.applications.decide, { tenantId, planId: started.planId, outcome: "declined" })).rejects.toThrow(/not one of yours/);
    // Approving goes through the Applications page, with the plan.
    await expect(asOwner.mutation(api.payments.decideApplication, { tenantId, planId: started.planId, outcome: "approved" })).rejects.toThrow(/Applications page/);

    const agentList = await asOwner.query(api.applications.financeAgents, { tenantId });
    expect(agentList.map((a) => a.name)).toEqual(["agent1", "agent2"]);
    await asOwner.mutation(api.applications.assign, { tenantId, planId: started.planId, agentUserId: agent1.profileId });
    await expect(asOwner.mutation(api.applications.assign, { tenantId, planId: started.planId, agentUserId: (await t.run((ctx) => ctx.db.query("userProfiles").first()))!._id })).rejects.toThrow(/active finance agent/);
    await expect(agent2.as.query(api.applications.get, { tenantId, planId: started.planId })).rejects.toThrow(/not one of yours/);
    const mine = await agent1.as.query(api.applications.list, { tenantId });
    expect(mine.rows).toEqual([expect.objectContaining({ customerName: "Grace Namuli", providerName: "MicroPay", assignedToName: "agent1", proposal: apply.proposal, feePaid: true })]);
    const detail = await agent1.as.query(api.applications.get, { tenantId, planId: started.planId });
    expect(detail).toMatchObject({ reminderConsent: { call: true, sms: true, email: false, inApp: true }, contact: { phone: "+256700000000", email: "grace@example.ug" }, items: [expect.objectContaining({ quantity: 1 })] });
    // Agents never reach the super admin's tools.
    await expect(agent1.as.query(api.applications.financeAgents, { tenantId })).rejects.toThrow();
    await expect(agent1.as.query(api.payments.adminPlans, { tenantId })).rejects.toThrow();

    // Approved with a changed plan: a deposit today, then 2 monthly payments, and a 10% plan
    // charge set by the agent on the balance after the deposit (100,000): total 135,000.
    const firstDueDate = addDays(today, 31);
    await agent1.as.mutation(api.applications.decide, {
      tenantId, planId: started.planId, outcome: "approved", note: "Approved for 2 months",
      plan: { chargePercent: 10, shape: { depositMinor: 25_000, instalments: 2, frequency: "monthly", firstDueDate } }
    });
    const approved = (await t.run((ctx) => ctx.db.get(started.planId)))!;
    expect(approved).toMatchObject({ status: "approved", amountMinor: 145_000, decision: { outcome: "approved", by: "agent1" } });
    expect(approved.schedule).toMatchObject({ chargePercent: 10, totalMinor: 135_000 });
    expect(approved.schedule!.items).toEqual([
      { dueDate: today, amountMinor: 25_000, kind: "deposit" },
      { dueDate: firstDueDate, amountMinor: 55_000, kind: "instalment" },
      expect.objectContaining({ amountMinor: 55_000, kind: "instalment" })
    ]);

    // The wallet: the plan, its items, the terms agreed to; the deposit is due today (a reminder).
    const wallet = (await asCustomer.query(api.wallet.myWallet, {}))!;
    expect(wallet.plans).toHaveLength(1);
    expect(wallet.plans[0]).toMatchObject({
      status: "approved",
      providerName: "MicroPay",
      decisionNote: "Approved for 2 months",
      reminderConsent: { call: true, sms: true, email: false, inApp: true },
      standardTerms: { version: 1 },
      schedule: { totalMinor: 135_000, chargePercent: 10, paidMinor: 0, payNextMinor: 25_000, remind: true, next: { dueDate: today, amountMinor: 25_000, state: "due" } }
    });
    expect((await asCustomer.query(api.inbox.myInbox, {}))!.wallet).toBe(1);
    expect(await agent1.as.query(api.applications.dueList, { tenantId })).toEqual([expect.objectContaining({ customerName: "Grace Namuli", dueNowMinor: 25_000, consent: expect.objectContaining({ call: true }) })]);
    expect(await agent2.as.query(api.applications.dueList, { tenantId })).toEqual([]);
    expect(await t.query(api.payments.planStatus, link)).toMatchObject({ payOnline: true, payNowMinor: 25_000 });

    // The deposit, then the two payments (ahead of time), each through Pesapal.
    await payThroughPesapal(t, pesapal, link, 25_000);
    expect(pesapal.submitted.at(-1)).toMatchObject({ amount: 25_000, description: expect.stringMatching(/payment plan/) });
    expect((await asCustomer.query(api.wallet.myWallet, {}))!.plans[0].schedule).toMatchObject({ paidMinor: 25_000, payNextMinor: 55_000, remind: false });
    expect((await asCustomer.query(api.inbox.myInbox, {}))!.wallet).toBe(0);
    await payThroughPesapal(t, pesapal, link, 55_000);
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!.status).toBe("approved");
    await payThroughPesapal(t, pesapal, link, 55_000);
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!.status).toBe("paid");
    expect((await t.run((ctx) => ctx.db.get(started.orderId)))!.payment).toMatchObject({ status: "paid" });

    // A chargeback of the last payment opens the plan again.
    pesapal.status = { ...pesapal.status, status_code: 3 };
    await t.action(internal.pesapalCheckout.check, { trackingId: `track-0000-000${pesapal.submitted.length}` });
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!.status).toBe("approved");
    expect((await t.run((ctx) => ctx.db.get(started.orderId)))!.payment).toMatchObject({ status: "awaiting" });
    expect((await asCustomer.query(api.wallet.myWallet, {}))!.plans[0].schedule).toMatchObject({ paidMinor: 80_000, remainingMinor: 55_000 });
  });

  test("declined: the fee stays paid; the agent cannot decide twice", async () => {
    const { t, tenantId, asOwner, asCustomer, agents, apply } = await setup();
    const pesapal = fakePesapal();
    const started = (await asCustomer.mutation(api.payments.startCheckout, apply))!;
    await payThroughPesapal(t, pesapal, { planId: started.planId, key: started.accessKey }, 10_000);
    await asOwner.mutation(api.applications.assign, { tenantId, planId: started.planId, agentUserId: agents[0].profileId });
    await agents[0].as.mutation(api.applications.decide, { tenantId, planId: started.planId, outcome: "declined", note: "Income too low" });
    await expect(agents[0].as.mutation(api.applications.decide, { tenantId, planId: started.planId, outcome: "declined" })).rejects.toThrow(/already been decided/);
    const wallet = (await asCustomer.query(api.wallet.myWallet, {}))!;
    expect(wallet.plans[0]).toMatchObject({ status: "declined", decisionNote: "Income too low", schedule: null, feePaidMinor: 10_000 });
    expect((await t.run((ctx) => ctx.db.query("paymentLedger").collect())).filter((r) => r.kind === "refund")).toHaveLength(0);
  });

  test("the super admin edits the standard terms: a new version, which checkout then asks for", async () => {
    const { t, tenantId, asOwner, asCustomer, agents, apply } = await setup();
    const current = await asOwner.query(api.applications.standardTerms, { tenantId });
    const saved = await asOwner.mutation(api.applications.saveStandardTerms, {
      tenantId, text: current.text, graceDays: 3, lateFeeMinor: 5_000, cancellationFeePercent: 5, cancellationFeeFixedMinor: 10_000, instalmentsChargePercent: 10, paygChargePercent: 15
    });
    expect(saved.version).toBe(2);
    // Saving the same again makes no new version.
    expect((await asOwner.mutation(api.applications.saveStandardTerms, { tenantId, text: current.text, graceDays: 3, lateFeeMinor: 5_000, cancellationFeePercent: 5, cancellationFeeFixedMinor: 10_000, instalmentsChargePercent: 10, paygChargePercent: 15 })).version).toBe(2);
    await expect(agents[0].as.mutation(api.applications.saveStandardTerms, { tenantId, text: current.text, graceDays: 1, lateFeeMinor: 0, cancellationFeePercent: 0, cancellationFeeFixedMinor: 0, instalmentsChargePercent: 0, paygChargePercent: 0 })).rejects.toThrow();
    await expect(asCustomer.mutation(api.payments.startCheckout, apply)).rejects.toThrow(/standard terms/);
    expect((await t.query(api.payments.checkoutOptions, {})).standardTerms).toMatchObject({ version: 2, graceDays: 3, lateFeeMinor: 5_000 });
    const started = (await asCustomer.mutation(api.payments.startCheckout, { ...apply, standardTermsVersion: 2 }))!;
    // The buyer's proposed total includes the 10% plan charge on the balance after the deposit.
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!).toMatchObject({ proposedTotalMinor: 135_000, standardTerms: { version: 2, cancellationFeePercent: 5, instalmentsChargePercent: 10 } });
    // The agent's plan starts from that % unless they change it.
    const fee = await t.run((ctx) => ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", started.planId)).first());
    await t.run((ctx) => ctx.db.patch(fee!._id, { status: "succeeded", settledAt: 1 }));
    await t.run((ctx) => ctx.db.patch(started.planId, { status: "awaiting_decision" }));
    await asOwner.mutation(api.applications.decide, {
      tenantId, planId: started.planId, outcome: "approved",
      plan: { shape: { depositMinor: 45_000, instalments: 4, frequency: "weekly", firstDueDate: addDays(ugandaToday(Date.now()), 7) } }
    });
    // 125,000 + 10% of 80,000.
    expect((await t.run((ctx) => ctx.db.get(started.planId)))!.schedule).toMatchObject({ chargePercent: 10, totalMinor: 133_000 });
  });
});
