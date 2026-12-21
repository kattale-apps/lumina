/**
 * Mobile money in Uganda takes at most UGX 5,000,000 in one payment. A bill above that is paid
 * either by card (one payment: cards have a higher limit) or by mobile money in parts of at most
 * the limit each. Each part is its own payment at Pesapal, which may add its own fee to each, so
 * parts can cost more in all.
 */
export const MOMO_LIMIT_UGX = 5_000_000;

/** The limit in minor units of the plan's currency, or null where no limit is known. */
export function momoLimitMinor(currency: string) {
  // UGX has no minor units.
  return currency.toUpperCase() === "UGX" ? MOMO_LIMIT_UGX : null;
}

/** How many mobile money payments a bill takes (1 when there is no limit). */
export function momoParts(amountMinor: number, limitMinor: number | null) {
  if (!limitMinor || amountMinor <= limitMinor) return 1;
  return Math.ceil(amountMinor / limitMinor);
}

/** What one payment takes: what is owed, or at most the limit when paying in parts. */
export function partAmount(owedMinor: number, limitMinor: number | null, inParts: boolean) {
  return inParts && limitMinor ? Math.min(owedMinor, limitMinor) : owedMinor;
}
