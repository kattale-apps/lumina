/**
 * Payment plans for applications (instalments, pay as you use, save up for it with an outside
 * provider): the buyer's proposed plan, the schedule the finance agent approves, and where each
 * payment stands. Pure functions, shared by the server and the pages.
 *
 * Dates are calendar days ("YYYY-MM-DD") in Uganda (UTC+3). Money is in minor units.
 */

export type Frequency = "weekly" | "monthly";
export const FREQUENCIES: readonly Frequency[] = ["weekly", "monthly"];

/** A plan's shape: what the buyer proposes at checkout, and what the agent approves. */
export type PlanShape = {
  depositMinor: number;
  instalments: number;
  frequency: Frequency;
  firstDueDate: string;
};

export type ScheduleItem = { dueDate: string; amountMinor: number; kind: "deposit" | "instalment" };

/** The longest plan when the option sets none. */
export const DEFAULT_MAX_MONTHS = 24;
/** How far ahead the first payment may be, at checkout. */
export const MAX_FIRST_PAYMENT_DAYS = 92;
const UGANDA_OFFSET_MS = 3 * 60 * 60 * 1000;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Today's date in Uganda. */
export function ugandaToday(now: number) {
  return new Date(now + UGANDA_OFFSET_MS).toISOString().slice(0, 10);
}

/** A real calendar date "YYYY-MM-DD", or null. */
export function parseDay(text: string) {
  const m = DATE.exec(text);
  if (!m) return null;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return date.toISOString().slice(0, 10) === text ? date : null;
}

const day = (date: Date) => date.toISOString().slice(0, 10);

export function addDays(text: string, days: number) {
  const date = parseDay(text)!;
  date.setUTCDate(date.getUTCDate() + days);
  return day(date);
}

/** The same day `months` later; the 31st becomes the last day of a shorter month. */
export function addMonths(text: string, months: number) {
  const date = parseDay(text)!;
  const want = date.getUTCDate();
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(want, lastDay));
  return day(first);
}

/** The most payments allowed: one a month up to the longest plan, or the weeks in it. */
export function maxInstalments(frequency: Frequency, maxMonths: number | null | undefined) {
  const months = maxMonths && maxMonths > 0 ? maxMonths : DEFAULT_MAX_MONTHS;
  return frequency === "monthly" ? Math.floor(months) : Math.floor((months * 52) / 12);
}

/** The smallest deposit an option asks for on an order. */
export function minDeposit(totalMinor: number, minDepositPercent: number | null | undefined) {
  return minDepositPercent ? Math.ceil((totalMinor * minDepositPercent) / 100) : 0;
}

type Limits = { totalMinor: number; minDepositMinor: number; maxInstalments: number; maxAheadDays: number };

/** Checks a plan against its limits. The first problem, in words, or the plan as numbers. */
export function checkPlanShape(
  plan: { depositMinor: number; instalments: number; frequency: string; firstDueDate: string },
  limits: Limits,
  today: string
): { ok: true; plan: PlanShape } | { ok: false; message: string } {
  const { depositMinor, instalments, frequency, firstDueDate } = plan;
  if (!FREQUENCIES.includes(frequency as Frequency)) return { ok: false, message: "Choose weekly or monthly payments." };
  if (!Number.isInteger(depositMinor) || depositMinor < 0) return { ok: false, message: "Enter the deposit as a whole amount (0 for none)." };
  if (depositMinor < limits.minDepositMinor) return { ok: false, message: `The deposit must be at least ${limits.minDepositMinor.toLocaleString("en-US")}.` };
  if (depositMinor >= limits.totalMinor) return { ok: false, message: "The deposit must be less than the total; to pay it all now, choose Pay in full." };
  if (!Number.isInteger(instalments) || instalments < 1) return { ok: false, message: "Choose how many payments, at least 1." };
  if (instalments > limits.maxInstalments) return { ok: false, message: `At most ${limits.maxInstalments} ${frequency === "weekly" ? "weekly" : "monthly"} payments.` };
  if (limits.totalMinor - depositMinor < instalments) return { ok: false, message: "Too many payments for this amount." };
  if (!parseDay(firstDueDate)) return { ok: false, message: "Choose the date of the first payment." };
  if (firstDueDate <= today) return { ok: false, message: "The first payment must be after today." };
  if (firstDueDate > addDays(today, limits.maxAheadDays)) return { ok: false, message: `The first payment must be within ${limits.maxAheadDays} days.` };
  return { ok: true, plan: { depositMinor, instalments, frequency: frequency as Frequency, firstDueDate } };
}

/**
 * The payments of a plan: the deposit (if any) due on `startDate`, then equal payments from the
 * first due date, weekly or monthly; the last one takes what is left over from rounding.
 */
export function buildSchedule(plan: PlanShape & { totalMinor: number; startDate: string }): ScheduleItem[] {
  const items: ScheduleItem[] = [];
  if (plan.depositMinor > 0) items.push({ dueDate: plan.startDate, amountMinor: plan.depositMinor, kind: "deposit" });
  const rest = plan.totalMinor - plan.depositMinor;
  const each = Math.floor(rest / plan.instalments);
  for (let i = 0; i < plan.instalments; i++) {
    const dueDate = plan.frequency === "monthly" ? addMonths(plan.firstDueDate, i) : addDays(plan.firstDueDate, 7 * i);
    const amountMinor = i === plan.instalments - 1 ? rest - each * (plan.instalments - 1) : each;
    items.push({ dueDate, amountMinor, kind: "instalment" });
  }
  return items;
}

export type PaymentState = "paid" | "due" | "missed" | "upcoming";

/**
 * Where each payment stands, given what has been paid toward the plan (paid in order, oldest
 * first). A payment not covered `graceDays` after its due date is missed.
 */
export function scheduleState(items: ScheduleItem[], paidMinor: number, today: string, graceDays: number) {
  let left = Math.max(0, paidMinor);
  const rows = items.map((item) => {
    const covered = Math.min(left, item.amountMinor);
    left -= covered;
    const state: PaymentState =
      covered >= item.amountMinor ? "paid" : addDays(item.dueDate, graceDays) < today ? "missed" : item.dueDate <= today ? "due" : "upcoming";
    return { ...item, paidMinor: covered, state };
  });
  const totalMinor = items.reduce((sum, i) => sum + i.amountMinor, 0);
  const owing = rows.filter((r) => r.state !== "paid");
  const dueNowMinor = owing.filter((r) => r.dueDate <= today).reduce((sum, r) => sum + r.amountMinor - r.paidMinor, 0);
  const next = owing[0] ?? null;
  return {
    rows,
    totalMinor,
    paidMinor: Math.min(Math.max(0, paidMinor), totalMinor),
    remainingMinor: Math.max(0, totalMinor - Math.max(0, paidMinor)),
    // What "Pay now" asks for: everything due by today, or else the next payment.
    payNextMinor: dueNowMinor > 0 ? dueNowMinor : next ? next.amountMinor - next.paidMinor : 0,
    dueNowMinor,
    next: next ? { dueDate: next.dueDate, amountMinor: next.amountMinor - next.paidMinor, state: next.state } : null,
    missedCount: rows.filter((r) => r.state === "missed").length
  };
}

/**
 * A plan's total: the order total plus the plan charge, a % of the balance paid over time (after
 * the deposit), rounded up.
 */
export function planTotal(orderTotalMinor: number, depositMinor: number, chargePercent: number) {
  return orderTotalMinor + Math.ceil((Math.max(0, orderTotalMinor - depositMinor) * chargePercent) / 100);
}

/** A cancellation fee: a % of what is still owed (rounded up) plus a fixed amount. */
export function cancellationFee(remainingMinor: number, terms: { cancellationFeePercent: number; cancellationFeeFixedMinor: number }) {
  return Math.ceil((remainingMinor * terms.cancellationFeePercent) / 100) + terms.cancellationFeeFixedMinor;
}
