import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * The standard terms every application (instalments, pay as you use, save up for it with an
 * outside provider) is made under, on top of the option's own terms: reminders, missed payments
 * and cancelling. The super admin edits them (convex/applications.ts); every change is a new
 * version, and a plan keeps the version its buyer accepted.
 */
export type StandardTerms = {
  version: number;
  text: string;
  // A payment not made this many days after its due date is a missed payment.
  graceDays: number;
  // Charged for each missed payment (minor units; 0: none).
  lateFeeMinor: number;
  // Cancelling a plan: a % of what is still owed and/or a fixed amount.
  cancellationFeePercent: number;
  cancellationFeeFixedMinor: number;
  // The plan charge: a % of the balance paid over time (after the deposit), added to the plan's
  // total, for pay in instalments and for pay as you use (0: none).
  instalmentsChargePercent: number;
  paygChargePercent: number;
};

export const REMINDER_CHANNELS = ["call", "sms", "email", "inApp"] as const;
export type ReminderConsent = { call: boolean; sms: boolean; email: boolean; inApp: boolean };

export const DEFAULT_STANDARD_TERMS_TEXT = `Standard terms for payment plans

1. Reminders. You allow Solar Switch and the provider of your plan to remind you about payments due, missed payments and changes to your plan in the ways you ticked: phone calls, SMS, email and in the app. Reminders in the app are always on. To change how you are reminded, contact us.

2. The plan charge. Paying over time adds the plan charge shown above: a percentage of the balance you pay after your deposit. It is included in your plan's total and in each payment.

3. Missed payments. A payment not made within the grace period after its due date is a missed payment. The late fee shown above applies to each missed payment. Missed payments are shared with the provider and may count against future applications. After repeated missed payments the provider may end the plan under its own terms.

4. Cancelling. You may ask to cancel your plan at any time. The cancellation fee shown above is taken from what you have paid. The application fee is never refunded.

5. Your information. Your application, your plan and your payments are shared with the provider named on the option you chose, to decide on and run your plan.`;

export const DEFAULT_STANDARD_TERMS: StandardTerms = {
  version: 1,
  text: DEFAULT_STANDARD_TERMS_TEXT,
  graceDays: 7,
  lateFeeMinor: 0,
  cancellationFeePercent: 0,
  cancellationFeeFixedMinor: 0,
  instalmentsChargePercent: 0,
  paygChargePercent: 0
};

/** The plan charge % for a category under these terms (save up for it: none). */
export function planChargePercent(terms: Pick<StandardTerms, "instalmentsChargePercent" | "paygChargePercent">, category: string) {
  if (category === "instalments") return terms.instalmentsChargePercent;
  if (category === "payg") return terms.paygChargePercent;
  return 0;
}

/** The company's current standard terms (the defaults until the super admin saves their own). */
export async function currentStandardTerms(ctx: QueryCtx, tenantId: Id<"tenants">): Promise<StandardTerms> {
  const row = await ctx.db
    .query("standardPlanTerms")
    .withIndex("by_tenant_version", (q) => q.eq("tenantId", tenantId))
    .order("desc")
    .first();
  if (!row) return DEFAULT_STANDARD_TERMS;
  return {
    version: row.version,
    text: row.text,
    graceDays: row.graceDays,
    lateFeeMinor: row.lateFeeMinor,
    cancellationFeePercent: row.cancellationFeePercent,
    cancellationFeeFixedMinor: row.cancellationFeeFixedMinor,
    instalmentsChargePercent: row.instalmentsChargePercent,
    paygChargePercent: row.paygChargePercent
  };
}
