/**
 * Where an order's payment stands, in one word, for the buyer's My orders and the super admin's
 * Orders: paid, not paid yet, part paid, application fee not paid, waiting for the financier,
 * paying off a plan, saving up in the wallet, or closed (declined, failed, cancelled). Null: the
 * order had no online payment (sent on WhatsApp, or placed before checkout payments).
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { CATEGORY_LABELS } from "./paymentConnectors";
import { scheduleState, ugandaToday } from "./planSchedule";
import { isSaveInApp } from "./savings";

export type PayState = "paid" | "not_paid" | "part_paid" | "fee_unpaid" | "applying" | "on_plan" | "saving" | "closed";

/** Still waiting for the buyer to pay something (My orders lists these first). */
export const WAITING_ON_BUYER: PayState[] = ["not_paid", "part_paid", "fee_unpaid", "on_plan"];

function paid(ledger: Doc<"paymentLedger">[], only?: (row: Doc<"paymentLedger">) => boolean) {
  let sum = 0;
  for (const row of ledger) {
    if (row.status !== "succeeded" || (only && !only(row))) continue;
    if (row.kind === "payment") sum += row.amountMinor;
    if (row.kind === "refund") sum -= row.amountMinor;
  }
  return sum;
}

export async function orderPayment(ctx: QueryCtx, order: Doc<"shopOrders">, now: number) {
  const plan = order.paymentPlanId ? await ctx.db.get(order.paymentPlanId) : null;
  if (!plan) return order.payment?.status === "paid" ? { state: "paid" as PayState, plan: null } : null;
  const ledger = await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect();
  const paidMinor = paid(ledger);
  let state: PayState;
  let dueMinor = 0;
  if (plan.status === "paid") state = "paid";
  else if (plan.status === "awaiting_decision") state = "applying";
  else if (plan.status === "declined" || plan.status === "failed" || plan.status === "cancelled") state = "closed";
  else if (plan.status === "approved") {
    state = "on_plan";
    if (plan.schedule) {
      const onPlan = paid(ledger, (row) => row.purpose === "instalment");
      dueMinor = scheduleState(plan.schedule.items, onPlan, ugandaToday(now), plan.standardTerms?.graceDays ?? 0).payNextMinor;
    }
  } else if (isSaveInApp(plan)) state = "saving";
  else if (plan.applicationFeeMinor !== undefined) {
    state = "fee_unpaid";
    dueMinor = Math.max(0, plan.amountMinor - paidMinor);
  } else {
    dueMinor = Math.max(0, plan.amountMinor - paidMinor);
    state = paidMinor > 0 ? "part_paid" : "not_paid";
  }
  return {
    state,
    plan: {
      id: plan._id as Id<"paymentPlans">,
      accessKey: plan.accessKey,
      category: plan.category,
      categoryLabel: CATEGORY_LABELS[plan.category],
      optionName: plan.optionName,
      amountMinor: plan.amountMinor,
      paidMinor,
      dueMinor
    }
  };
}
