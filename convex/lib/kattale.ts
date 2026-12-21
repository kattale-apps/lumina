/**
 * Checkout with Kattale: our social-enterprise checkout button.
 *
 * The buyer adds a contribution to the Solar Switch App Academy (to teach more people about
 * solar) to the bill. Rules, as decided on 2026-12-21:
 *  - The contribution is required (any amount the buyer chooses; no set minimum) and is added
 *    to the bill. (Until 2026-12-21 the smallest was UGX 5,000; removed at the owner's request.)
 *  - It goes in full to the Academy fund (the academyFund ledger) once the payment is confirmed.
 *  - It is non-refundable.
 *  - The payment provider's service fee (Pesapal) is not part of the bill: the provider adds it
 *    on its payment page. Checkout tells the buyer and shows an estimate up front.
 * The other checkout buttons stay available; this one is an extra choice.
 *
 * Shared by the server (which always checks again) and the checkout screen.
 */

export const ACADEMY_NAME = "Solar Switch App Academy";

/** Contributions are in Uganda shillings, which have no minor units. */
export const CONTRIBUTION_CURRENCY = "UGX";
/** No set minimum: one whole shilling is the smallest amount that counts as a contribution. */
export const MIN_CONTRIBUTION = 1;
/** Guards against a typo (an extra zero or two) on a payment that cannot be refunded. */
export const MAX_CONTRIBUTION = 10_000_000;
/** Amounts offered as one-tap suggestions beside the contribution box (not a minimum). */
export const QUICK_CONTRIBUTIONS = [5_000, 10_000, 20_000, 50_000] as const;

/** Whether Checkout with Kattale can take an order in this currency. */
export function kattaleTakes(currency: string) {
  return currency.toUpperCase() === CONTRIBUTION_CURRENCY;
}

/**
 * Checks the contribution the buyer typed (in shillings). Returns the amount, or a message the
 * buyer can act on.
 */
export function checkContribution(amount: number | undefined, currency: string): { ok: true; amount: number } | { ok: false; message: string } {
  if (!kattaleTakes(currency)) return { ok: false, message: "Checkout with Kattale takes Uganda shillings only." };
  if (amount === undefined || !Number.isFinite(amount)) {
    return { ok: false, message: `Please enter your contribution to the ${ACADEMY_NAME} (any amount you choose).` };
  }
  if (Math.round(amount) !== amount) return { ok: false, message: "Enter the contribution in whole shillings." };
  if (amount < MIN_CONTRIBUTION) {
    return { ok: false, message: `Please enter a contribution to the ${ACADEMY_NAME} above zero.` };
  }
  if (amount > MAX_CONTRIBUTION) {
    return { ok: false, message: `The largest contribution at checkout is UGX ${MAX_CONTRIBUTION.toLocaleString("en-US")}. Please check the amount.` };
  }
  return { ok: true, amount };
}

/** A contribution typed on screen ("10,000", "10000 ") as a number, or undefined. */
export function parseContribution(text: string) {
  const clean = text.replace(/[,\s]/g, "").replace(/^UGX/i, "");
  if (!/^\d{1,12}$/.test(clean)) return undefined;
  return Number(clean);
}

/**
 * The provider's service fee the buyer will most likely see on its payment page, from the
 * percentage on its rate card, rounded up. null when no rate is set. Only an estimate: the exact
 * fee depends on the method chosen there (card or mobile money).
 */
export function providerFeeEstimate(billMinor: number, percent: number | null | undefined) {
  if (percent === null || percent === undefined || !(percent > 0)) return null;
  return Math.ceil((billMinor * percent) / 100);
}
