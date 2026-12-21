/**
 * Save in app (Save up for it, connector "solar_switch_wallet"): the buyer saves toward a chosen
 * order in their Solar Switch App wallet, in amounts they choose, through Pesapal. No application
 * fee. Nothing is reserved and no price is held: the goal is the items' current shop price (prices
 * move with exchange rates and availability). Once the savings cover it, the buyer buys at that
 * price. Savings can be withdrawn at any time, free of charge; stopping early changes nothing else.
 *
 * Every amount lives in paymentLedger: top-ups (payment, purpose "saving"), withdrawals (refund,
 * purpose "withdrawal": pending until the super admin pays it out, failed if it is not), and a
 * provider's reversal of a top-up (refund, purpose "saving"). A plan bought with its savings
 * (status "paid") has spent its amountMinor.
 */

export const SAVE_IN_APP = "solar_switch_wallet";
/** The smallest top-up and withdrawal, and the largest top-up at a time (minor units, UGX). */
export const MIN_TOP_UP = 1_000;
export const MAX_TOP_UP = 50_000_000;
export const MIN_WITHDRAWAL = 1_000;
/** Top-ups started per plan per day, and withdrawals waiting at once. */
export const MAX_TOP_UPS_PER_DAY = 20;
export const MAX_PENDING_WITHDRAWALS = 3;

export function isSaveInApp(plan: { connector: string }) {
  return plan.connector === SAVE_IN_APP;
}

type Row = { kind: string; status: string; purpose?: string; amountMinor: number };

/** Where a goal's savings stand. available is what can be spent or withdrawn now. */
export function savingsBalance(ledger: Row[], spentMinor: number) {
  let savedMinor = 0;
  let withdrawnMinor = 0;
  let pendingWithdrawalMinor = 0;
  for (const row of ledger) {
    if (row.purpose === "saving" && row.status === "succeeded") savedMinor += row.kind === "payment" ? row.amountMinor : row.kind === "refund" ? -row.amountMinor : 0;
    if (row.purpose === "withdrawal" && row.kind === "refund") {
      if (row.status === "succeeded") withdrawnMinor += row.amountMinor;
      if (row.status === "pending") pendingWithdrawalMinor += row.amountMinor;
    }
  }
  return {
    savedMinor,
    withdrawnMinor,
    pendingWithdrawalMinor,
    spentMinor,
    availableMinor: savedMinor - withdrawnMinor - pendingWithdrawalMinor - spentMinor
  };
}
