import type { Id } from "./_generated/dataModel";
import { query, type QueryCtx } from "./_generated/server";
import { findViewerProfile } from "./lib/auth";
import { currencyExponent } from "./lib/money";
import { CATEGORY_LABELS, connectorInfo } from "./lib/paymentConnectors";
import { addDays, cancellationFee, ugandaToday } from "./lib/planSchedule";
import { MAX_TOP_UP, MIN_TOP_UP, MIN_WITHDRAWAL, isSaveInApp } from "./lib/savings";
import { paidSoFar, planState } from "./payments";
import { currentPrice, goalBalance } from "./savings";
import { walletBalance, walletRows, walletSummary } from "./generalWallet";

/**
 * The customer's wallet: their applications (instalments, pay as you use, save up for it with an
 * outside financier) and, once approved, each payment plan: the items ordered, every payment
 * with its due date and where it stands (a list or a calendar), the "Pay now" link (Pesapal), and
 * the terms they agreed to: the option's own, and the standard terms on reminders, missed
 * payments and cancelling, with the reminders they allowed.
 *
 * Save in app (the Solar Switch App wallet, no application fee) will live here too.
 */

// A payment due within this many days counts as a reminder in the app.
export const REMIND_DAYS_AHEAD = 3;

async function viewerAccount(ctx: QueryCtx) {
  const viewer = await findViewerProfile(ctx);
  if (!viewer?.profile || viewer.profile.status !== "active") return null;
  return await ctx.db
    .query("customerAccounts")
    .withIndex("by_user", (q) => q.eq("userId", viewer.profile!._id))
    .first();
}

export const myWallet = query({
  args: {},
  handler: async (ctx) => {
    const account = await viewerAccount(ctx);
    if (!account) return null;
    const plans = await ctx.db
      .query("paymentPlans")
      .withIndex("by_customer_time", (q) => q.eq("customerAccountId", account._id))
      .order("desc")
      .take(100);
    const now = Date.now();
    const today = ugandaToday(now);
    const soon = addDays(today, REMIND_DAYS_AHEAD);
    const rows = [];
    // The wallet balance (one per buyer, for any order); goals are optional targets that use it.
    const general = await walletSummary(ctx, account);
    const walletEntries = await walletRows(ctx, account._id);
    // Save in app: each goal, its items at today's price, and its savings.
    const goals = [];
    for (const plan of plans) {
      if (isSaveInApp(plan)) {
        const order = await ctx.db.get(plan.orderId);
        if (!order) continue;
        const option = await ctx.db.get(plan.optionId);
        const ledger = await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect();
        const balance = goalBalance(plan, ledger);
        const open = plan.status === "awaiting_payment";
        const price = open ? await currentPrice(ctx, order) : null;
        goals.push({
          id: plan._id,
          accessKey: plan.accessKey,
          number: order.number ?? "",
          status: plan.status,
          sandbox: plan.mode === "sandbox",
          currency: plan.currency,
          exponent: currencyExponent(plan.currency),
          // Open goals: today's shop price (the goal); bought: what was paid.
          goalMinor: price ? price.totalMinor : plan.amountMinor,
          available: price ? price.available : true,
          startTotalMinor: plan.status === "paid" ? null : order.totalMinor,
          items: (price?.lines ?? order.items.map((i) => ({ productId: i.productId, name: `${i.brand} ${i.name}`, model: i.model, quantity: i.quantity, startPriceMinor: i.unitPriceMinor, unitPriceMinor: i.unitPriceMinor }))),
          ...balance,
          // The wallet balance that can go toward this goal too (same mode: test money stays test).
          walletMinor: Math.max(0, walletBalance(walletEntries, plan.mode).availableMinor),
          // A top-up started but not confirmed by Pesapal yet.
          topUpPending: ledger.some((row) => row.purpose === "saving" && row.kind === "payment" && row.status === "pending" && row.providerUrl),
          history: ledger
            .filter((row) => row.purpose === "saving" || row.purpose === "withdrawal")
            .filter((row) => !(row.kind === "payment" && row.status !== "succeeded" && !row.providerUrl))
            .map((row) => ({ reference: row.reference, kind: row.purpose === "withdrawal" ? ("withdrawal" as const) : row.kind === "refund" ? ("reversal" as const) : ("top_up" as const), amountMinor: row.amountMinor, status: row.status, at: row.settledAt ?? row.createdAt }))
            .reverse(),
          providerFeePercent: option?.providerFeePercent ?? null,
          limits: { minTopUpMinor: MIN_TOP_UP, maxTopUpMinor: MAX_TOP_UP, minWithdrawalMinor: MIN_WITHDRAWAL },
          phone: account.phone ?? order.customerPhone,
          termsVersion: plan.termsVersion,
          termsText: plan.termsText,
          createdAt: plan.createdAt
        });
        continue;
      }
      if (plan.applicationFeeMinor === undefined) continue;
      const order = await ctx.db.get(plan.orderId);
      const option = await ctx.db.get(plan.optionId);
      const ledger = await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect();
      const state = plan.status === "approved" || plan.status === "paid" ? planState(plan, ledger, now) : null;
      const terms = plan.standardTerms ?? null;
      rows.push({
        id: plan._id,
        // The plan's own payment page (Pesapal), opened with its key.
        accessKey: plan.accessKey,
        number: order?.number ?? "",
        category: plan.category,
        categoryLabel: CATEGORY_LABELS[plan.category],
        optionName: plan.optionName,
        providerName: option?.providerName || connectorInfo(plan.connector)?.name || "",
        sandbox: plan.mode === "sandbox",
        status: plan.status,
        currency: plan.currency,
        exponent: currencyExponent(plan.currency),
        orderTotalMinor: plan.orderTotalMinor,
        applicationFeeMinor: plan.applicationFeeMinor,
        feePaidMinor: paidSoFar(ledger.filter((row) => row.purpose !== "instalment")),
        items: order ? order.items.map((i) => ({ name: `${i.brand} ${i.name}`, model: i.model, quantity: i.quantity, unitPriceMinor: i.unitPriceMinor })) : [],
        proposal: plan.proposal ?? null,
        proposedTotalMinor: plan.proposedTotalMinor ?? null,
        decisionNote: plan.decision?.note ?? null,
        schedule: plan.schedule && state
          ? {
              frequency: plan.schedule.frequency,
              chargePercent: plan.schedule.chargePercent,
              rows: state.rows,
              totalMinor: state.totalMinor,
              paidMinor: state.paidMinor,
              remainingMinor: state.remainingMinor,
              payNextMinor: state.payNextMinor,
              dueNowMinor: state.dueNowMinor,
              next: state.next,
              missedCount: state.missedCount,
              // A reminder in the app: something missed, due now, or due within a few days.
              remind: state.missedCount > 0 || state.dueNowMinor > 0 || (state.next !== null && state.next.dueDate <= soon)
            }
          : null,
        cancellationFeeMinor: terms && state ? cancellationFee(state.remainingMinor, terms) : null,
        termsVersion: plan.termsVersion,
        termsText: plan.termsText,
        standardTerms: terms,
        reminderConsent: plan.reminderConsent ?? null,
        createdAt: plan.createdAt
      });
    }
    return {
      today,
      plans: rows,
      goals,
      general,
      // Everything in the app the buyer can spend or withdraw now: the wallet balance, plus any
      // savings kept on a goal from before the wallet had one balance.
      savingsMinor: Math.max(0, general.availableMinor) + goals.reduce((sum, g) => sum + Math.max(0, g.availableMinor), 0),
      savingsCurrency: general.currency,
      savingsExponent: general.exponent
    };
  }
});

/** How many of the customer's plans need their attention (a payment missed, due, or due soon). */
export async function walletReminders(ctx: QueryCtx, accountId: Id<"customerAccounts">) {
  const plans = await ctx.db
    .query("paymentPlans")
    .withIndex("by_customer_time", (q) => q.eq("customerAccountId", accountId))
    .order("desc")
    .take(100);
  const now = Date.now();
  const soon = addDays(ugandaToday(now), REMIND_DAYS_AHEAD);
  let count = 0;
  for (const plan of plans) {
    if (plan.status !== "approved" || !plan.schedule) continue;
    const ledger = await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect();
    const state = planState(plan, ledger, now);
    if (state && (state.missedCount > 0 || state.dueNowMinor > 0 || (state.next !== null && state.next.dueDate <= soon))) count++;
  }
  return count;
}
