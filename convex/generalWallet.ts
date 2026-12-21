/**
 * The buyer's wallet: one balance per customer account, not tied to any order.
 *
 *  - Top up any time, any amount (within limits), through Pesapal: startTopUp, then
 *    pesapalCheckout.openWalletPage shows Pesapal's page. Only Pesapal's confirmation adds money.
 *  - Spend it on any order: payFromWallet pays all or part of what an order's payment page asks
 *    (pay in full, Checkout with Kattale, an application fee, a plan payment). The rest, if any,
 *    is paid on Pesapal as usual.
 *  - Withdraw any time, free of charge: pending until the super admin pays it out
 *    (savings.adminWithdrawals / settleWithdrawal).
 *  - A savings goal (Save up for it, Save in app) is optional: it is a target, and its buy button
 *    uses this balance too.
 *
 * Top-ups take the mode of the Save in app option (sandbox or live). Balances count one mode at a
 * time, so test money never pays a real order.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { findViewerProfile } from "./lib/auth";
import { validatePhone } from "./lib/crm";
import { currencyExponent } from "./lib/money";
import { MAX_PENDING_WITHDRAWALS, MAX_TOP_UP, MAX_TOP_UPS_PER_DAY, MIN_TOP_UP, MIN_WITHDRAWAL, SAVE_IN_APP, isSaveInApp } from "./lib/savings";
import { CHANGED_HOW, paidSoFar, planForCustomer, planState, randomKey, settleIfPaid, usable } from "./payments";

type Ctx = QueryCtx | MutationCtx;
type Mode = "sandbox" | "live";
const DAY = 24 * 60 * 60 * 1000;
export const WALLET_CURRENCY = "UGX";

export async function viewerAccount(ctx: Ctx) {
  const viewer = await findViewerProfile(ctx);
  if (!viewer?.profile || viewer.profile.status !== "active") return null;
  return await ctx.db
    .query("customerAccounts")
    .withIndex("by_user", (q) => q.eq("userId", viewer.profile!._id))
    .first();
}

async function requireAccount(ctx: Ctx) {
  const account = await viewerAccount(ctx);
  if (!account) throw new ConvexError("Please sign in to your Solar Switch account.");
  return account;
}

/** The Save in app option that takes top-ups (switched on and ready), or null: saving is not open. */
export async function walletOption(ctx: Ctx, tenantId: Id<"tenants">) {
  const options = await ctx.db
    .query("paymentOptions")
    .withIndex("by_tenant_category", (q) => q.eq("tenantId", tenantId).eq("category", "wallet"))
    .collect();
  return options.find((o) => o.connector === SAVE_IN_APP && usable(o)) ?? null;
}

export async function walletRows(ctx: Ctx, accountId: Id<"customerAccounts">) {
  return await ctx.db.query("walletLedger").withIndex("by_account_time", (q) => q.eq("customerAccountId", accountId)).collect();
}

/** Where the balance stands, in one mode: available is what can be spent or withdrawn now. */
export function walletBalance(rows: Doc<"walletLedger">[], mode: Mode) {
  let toppedUp = 0;
  let spent = 0;
  let withdrawn = 0;
  let pendingWithdrawal = 0;
  for (const row of rows) {
    if (row.mode !== mode) continue;
    if (row.kind === "top_up" && row.status === "succeeded") toppedUp += row.amountMinor;
    if (row.kind === "reversal" && row.status === "succeeded") toppedUp -= row.amountMinor;
    if (row.kind === "spend" && row.status === "succeeded") spent += row.amountMinor;
    if (row.kind === "withdrawal" && row.status === "succeeded") withdrawn += row.amountMinor;
    if (row.kind === "withdrawal" && row.status === "pending") pendingWithdrawal += row.amountMinor;
  }
  return { toppedUpMinor: toppedUp, spentMinor: spent, withdrawnMinor: withdrawn, pendingWithdrawalMinor: pendingWithdrawal, availableMinor: toppedUp - spent - withdrawn - pendingWithdrawal };
}

/** The mode the wallet works in now: the Save in app option's, else sandbox (nothing live yet). */
async function walletMode(ctx: Ctx, tenantId: Id<"tenants">): Promise<Mode> {
  return (await walletOption(ctx, tenantId))?.mode ?? "sandbox";
}

/** The signed-in buyer's wallet: balance, limits, history, and whether top-ups are open. */
export async function walletSummary(ctx: Ctx, account: Doc<"customerAccounts">) {
  const option = await walletOption(ctx, account.tenantId);
  const mode = option?.mode ?? "sandbox";
  const rows = await walletRows(ctx, account._id);
  const balance = walletBalance(rows, mode);
  return {
    ...balance,
    currency: WALLET_CURRENCY,
    exponent: currencyExponent(WALLET_CURRENCY),
    sandbox: mode === "sandbox",
    // Top-ups need the Save in app option switched on (its Pesapal keys set).
    canTopUp: option !== null,
    providerFeePercent: option?.providerFeePercent ?? null,
    limits: { minTopUpMinor: MIN_TOP_UP, maxTopUpMinor: MAX_TOP_UP, minWithdrawalMinor: MIN_WITHDRAWAL },
    phone: account.phone ?? "",
    topUpPending: rows.some((r) => r.kind === "top_up" && r.status === "pending" && r.providerUrl),
    history: rows
      .filter((r) => r.mode === mode && !(r.kind === "top_up" && r.status !== "succeeded" && !r.providerUrl))
      .map((r) => ({ reference: r.reference, kind: r.kind, amountMinor: r.amountMinor, status: r.status, note: r.note ?? null, at: r.settledAt ?? r.createdAt }))
      .reverse()
      .slice(0, 50)
  };
}

/**
 * A top-up of the buyer's choosing: waiting for Pesapal, whose page the wallet then opens
 * (pesapalCheckout.openWalletPage). A top-up not finished yet is replaced by the new one.
 */
export const startTopUp = mutation({
  args: { amountMinor: v.number() },
  handler: async (ctx, args) => {
    const account = await requireAccount(ctx);
    const option = await walletOption(ctx, account.tenantId);
    if (!option) throw new ConvexError("Topping up your wallet is not open yet. Please try again later.");
    if (!Number.isInteger(args.amountMinor) || args.amountMinor < MIN_TOP_UP || args.amountMinor > MAX_TOP_UP) {
      throw new ConvexError(`Top up a whole amount from ${MIN_TOP_UP.toLocaleString("en-US")} to ${MAX_TOP_UP.toLocaleString("en-US")}.`);
    }
    const now = Date.now();
    const rows = await walletRows(ctx, account._id);
    if (rows.filter((r) => r.kind === "top_up" && r.createdAt > now - DAY).length >= MAX_TOP_UPS_PER_DAY) {
      throw new ConvexError("You have started many top-ups today. Please try again tomorrow, or contact us on WhatsApp.");
    }
    for (const row of rows) {
      // Money that still arrives for a replaced top-up is recorded all the same (pesapalCheckout).
      if (row.kind === "top_up" && row.status === "pending") await ctx.db.patch(row._id, { status: "failed", note: "Replaced by a new top-up", settledAt: now });
    }
    const ledgerId = await ctx.db.insert("walletLedger", {
      tenantId: account.tenantId,
      customerAccountId: account._id,
      kind: "top_up",
      amountMinor: args.amountMinor,
      currency: WALLET_CURRENCY,
      status: "pending",
      connector: "pesapal",
      mode: option.mode,
      reference: `TOP-${randomKey(10)}`,
      createdAt: now
    });
    return { ledgerId };
  }
});

/** The buyer asks for some or all of their balance back, to their mobile money. Free of charge. */
export const requestWithdrawal = mutation({
  args: { amountMinor: v.number(), phone: v.string() },
  handler: async (ctx, args) => {
    const account = await requireAccount(ctx);
    const mode = await walletMode(ctx, account.tenantId);
    const rows = await walletRows(ctx, account._id);
    const balance = walletBalance(rows, mode);
    if (!Number.isInteger(args.amountMinor) || args.amountMinor < 1 || args.amountMinor < Math.min(MIN_WITHDRAWAL, balance.availableMinor)) {
      throw new ConvexError(`Withdraw a whole amount of at least ${MIN_WITHDRAWAL.toLocaleString("en-US")} (or all your balance, if less).`);
    }
    if (args.amountMinor > balance.availableMinor) throw new ConvexError("That is more than your wallet balance.");
    if (rows.filter((r) => r.kind === "withdrawal" && r.status === "pending").length >= MAX_PENDING_WITHDRAWALS) {
      throw new ConvexError("You have withdrawals waiting already. We will pay them out soon.");
    }
    await ctx.db.insert("walletLedger", {
      tenantId: account.tenantId,
      customerAccountId: account._id,
      kind: "withdrawal",
      amountMinor: args.amountMinor,
      currency: WALLET_CURRENCY,
      status: "pending",
      connector: "mobile_money",
      mode,
      reference: `WDR-${randomKey(10)}`,
      payoutTo: validatePhone(args.phone),
      note: "Withdrawal requested (free of charge)",
      createdAt: Date.now()
    });
    return { ok: true };
  }
});

/** What an order's payment page asks now (null: nothing can be paid on it now). */
function dueOn(plan: Doc<"paymentPlans">, ledger: Doc<"paymentLedger">[]) {
  if (isSaveInApp(plan)) return null;
  const onPlan = plan.status === "approved" && plan.applicationFeeMinor !== undefined && plan.schedule !== undefined;
  if (plan.status !== "awaiting_payment" && !onPlan) return null;
  const due = onPlan ? planState(plan, ledger, Date.now())!.payNextMinor : plan.amountMinor - paidSoFar(ledger);
  return due > 0 ? { dueMinor: due, onPlan } : null;
}

/** On an order's payment page: the buyer's own wallet balance it can use (null: not theirs, or nothing to use). */
export const forPlan = query({
  args: { planId: v.id("paymentPlans"), key: v.string() },
  handler: async (ctx, args) => {
    const plan = await planForCustomer(ctx, args.planId, args.key);
    const account = await viewerAccount(ctx);
    if (!account || plan.customerAccountId !== account._id || plan.currency !== WALLET_CURRENCY) return null;
    const ledger = await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect();
    const due = dueOn(plan, ledger);
    if (!due) return null;
    const balance = walletBalance(await walletRows(ctx, account._id), plan.mode);
    if (balance.availableMinor <= 0) return null;
    return { availableMinor: balance.availableMinor, useMinor: Math.min(balance.availableMinor, due.dueMinor), dueMinor: due.dueMinor };
  }
});

/**
 * Pays what an order's payment page asks, or part of it, from the buyer's wallet. Any payment
 * opened on Pesapal for the old amount is closed (money that still arrives on it is recorded).
 */
export const payFromWallet = mutation({
  args: { planId: v.id("paymentPlans"), key: v.string(), amountMinor: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const plan = await planForCustomer(ctx, args.planId, args.key);
    const account = await requireAccount(ctx);
    if (plan.customerAccountId !== account._id) throw new ConvexError("Only the buyer can pay this order from their own wallet.");
    if (plan.currency !== WALLET_CURRENCY) throw new ConvexError("Your wallet pays orders in UGX only.");
    const ledger = await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect();
    const due = dueOn(plan, ledger);
    if (!due) throw new ConvexError("Nothing is waiting to be paid on this order.");
    const balance = walletBalance(await walletRows(ctx, account._id), plan.mode);
    if (balance.availableMinor <= 0) throw new ConvexError("Your wallet is empty. Top it up first.");
    const most = Math.min(balance.availableMinor, due.dueMinor);
    const amount = args.amountMinor ?? most;
    if (!Number.isInteger(amount) || amount < 1 || amount > most) {
      throw new ConvexError(`Use a whole amount up to ${most.toLocaleString("en-US")}.`);
    }
    const now = Date.now();
    const pending = ledger.find((row) => row.kind === "payment" && row.status === "pending");
    if (pending) await ctx.db.patch(pending._id, { status: "failed", note: CHANGED_HOW, settledAt: now });
    const reference = `WAL-${randomKey(10)}`;
    await ctx.db.insert("walletLedger", {
      tenantId: plan.tenantId,
      customerAccountId: account._id,
      kind: "spend",
      amountMinor: amount,
      currency: plan.currency,
      status: "succeeded",
      connector: SAVE_IN_APP,
      mode: plan.mode,
      reference,
      planId: plan._id,
      orderId: plan.orderId,
      note: "Paid an order from the wallet",
      createdAt: now,
      settledAt: now
    });
    const application = plan.applicationFeeMinor !== undefined;
    await ctx.db.insert("paymentLedger", {
      tenantId: plan.tenantId,
      planId: plan._id,
      orderId: plan.orderId,
      kind: "payment",
      amountMinor: amount,
      currency: plan.currency,
      status: "succeeded",
      connector: SAVE_IN_APP,
      mode: plan.mode,
      reference,
      providerReference: reference,
      note: "Paid from the buyer's wallet",
      purpose: application ? (due.onPlan ? "instalment" : "application_fee") : undefined,
      createdAt: now,
      settledAt: now
    });
    await settleIfPaid(ctx, plan._id, `wallet ${reference}`);
    return { paidMinor: amount, leftMinor: due.dueMinor - amount };
  }
});

/**
 * A savings goal bought with the goal's own savings first (saved before the wallet), then the
 * wallet balance: the wallet part moves into the goal as a saving, then the goal is bought.
 */
export async function moveToGoal(ctx: MutationCtx, account: Doc<"customerAccounts">, plan: Doc<"paymentPlans">, amountMinor: number) {
  if (amountMinor <= 0) return;
  const now = Date.now();
  const reference = `WAL-${randomKey(10)}`;
  await ctx.db.insert("walletLedger", {
    tenantId: plan.tenantId,
    customerAccountId: account._id,
    kind: "spend",
    amountMinor,
    currency: plan.currency,
    status: "succeeded",
    connector: SAVE_IN_APP,
    mode: plan.mode,
    reference,
    planId: plan._id,
    orderId: plan.orderId,
    note: "Bought a savings goal",
    createdAt: now,
    settledAt: now
  });
  await ctx.db.insert("paymentLedger", {
    tenantId: plan.tenantId,
    planId: plan._id,
    orderId: plan.orderId,
    kind: "payment",
    amountMinor,
    currency: plan.currency,
    status: "succeeded",
    connector: SAVE_IN_APP,
    mode: plan.mode,
    reference,
    providerReference: reference,
    purpose: "saving",
    note: "From the wallet balance",
    createdAt: now,
    settledAt: now
  });
}
