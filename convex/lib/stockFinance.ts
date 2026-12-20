/**
 * Stock Finance rules that need no database: default settings, their limits, a shop's effective
 * rates, and the cap ladder. Kept apart from Convex so they can be tested on their own.
 *
 * Stock Finance lets a reseller shop's own friends (stock financiers) buy stock that Solar Switch
 * stores and the shop sells for them. It is off for every shop until the super admin switches it
 * on for that shop (convex/stockFinanceAdmin.ts). Design: "Solar Switch Stock Finance — design and
 * build spec".
 */
import { ConvexError } from "convex/values";

export type StockFinanceSettings = {
  /** Units of one product a new financier may hold unsold. */
  startingCap: number;
  /** The most any financier may hold unsold of one product, however far they move up. */
  maxCap: number;
  /** Days a financier must stay at a level before moving up. */
  daysPerLevel: number;
  /** Solar Switch's service fee: basis points of each sale (100 = 1%). */
  serviceFeeBps: number;
  /** Warehousing fee: basis points of each sale, charged once when the unit sells. */
  warehousingFeeBps: number;
  /** Financiers one shop may invite. */
  inviteLimit: number;
  /** Days after delivery before a sale is settled into the wallets. */
  returnWindowDays: number;
  /** Notice a financier gives before collecting (recalling) a unit. */
  recallNoticeHours: number;
  /** Smallest wallet top-up, in minor units of the company currency. */
  minTopUpMinor: number;
  /** Most a wallet may hold in unspent top-ups; null = no limit. */
  topUpCapMinor: number | null;
  /** Working days a withdrawal may take from request to payment. */
  withdrawalWorkingDays: number;
};

/** Decided December 2026. */
export const DEFAULT_SETTINGS: StockFinanceSettings = {
  startingCap: 5,
  maxCap: 80,
  daysPerLevel: 30,
  serviceFeeBps: 100,
  warehousingFeeBps: 200,
  inviteLimit: 10,
  returnWindowDays: 7,
  recallNoticeHours: 48,
  minTopUpMinor: 10_000,
  topUpCapMinor: null,
  withdrawalWorkingDays: 5
};

const LIMITS: Record<Exclude<keyof StockFinanceSettings, "topUpCapMinor">, { min: number; max: number; label: string }> = {
  startingCap: { min: 1, max: 1000, label: "The starting cap" },
  maxCap: { min: 1, max: 10_000, label: "The maximum cap" },
  daysPerLevel: { min: 0, max: 365, label: "Days per level" },
  serviceFeeBps: { min: 0, max: 5000, label: "The service fee" },
  warehousingFeeBps: { min: 0, max: 5000, label: "The warehousing fee" },
  inviteLimit: { min: 0, max: 1000, label: "The invite limit" },
  returnWindowDays: { min: 0, max: 90, label: "The return window" },
  recallNoticeHours: { min: 0, max: 720, label: "The recall notice" },
  minTopUpMinor: { min: 1, max: 1_000_000_000_000, label: "The minimum top-up" },
  withdrawalWorkingDays: { min: 1, max: 30, label: "The withdrawal time" }
};

/** Throws a message people can act on when a setting is outside its limits. */
export function validateSettings(s: StockFinanceSettings) {
  for (const [key, rule] of Object.entries(LIMITS) as [keyof typeof LIMITS, (typeof LIMITS)[keyof typeof LIMITS]][]) {
    const value = s[key];
    if (!Number.isInteger(value) || value < rule.min || value > rule.max) {
      throw new ConvexError(`${rule.label} must be a whole number from ${rule.min} to ${rule.max}.`);
    }
  }
  if (s.maxCap < s.startingCap) throw new ConvexError("The maximum cap cannot be below the starting cap.");
  if (s.topUpCapMinor !== null && (!Number.isInteger(s.topUpCapMinor) || s.topUpCapMinor < s.minTopUpMinor)) {
    throw new ConvexError("The top-up limit must be a whole amount, at least the minimum top-up, or no limit.");
  }
  return s;
}

/** A per-shop rate override: unset, or a whole number of basis points within the setting's limits. */
export function validateShopRate(bps: number | null, label: string) {
  if (bps === null) return null;
  if (!Number.isInteger(bps) || bps < 0 || bps > 5000) throw new ConvexError(`${label} must be from 0% to 50%.`);
  return bps;
}

export function validateShopInviteLimit(limit: number | null) {
  if (limit === null) return null;
  if (!Number.isInteger(limit) || limit < 0 || limit > 1000) throw new ConvexError("The invite limit must be a whole number from 0 to 1000.");
  return limit;
}

export type ShopOverrides = { serviceFeeBps?: number; warehousingFeeBps?: number; inviteLimit?: number };

/** The rates and invite limit that apply to one shop: its own where set, otherwise the company's. */
export function effectiveForShop(settings: StockFinanceSettings, shop: ShopOverrides | null) {
  return {
    serviceFeeBps: shop?.serviceFeeBps ?? settings.serviceFeeBps,
    warehousingFeeBps: shop?.warehousingFeeBps ?? settings.warehousingFeeBps,
    inviteLimit: shop?.inviteLimit ?? settings.inviteLimit
  };
}

/** Units a financier at this level may hold unsold of one product: the starting cap, doubled for each level above 1, never above the maximum. */
export function capForLevel(level: number, settings: Pick<StockFinanceSettings, "startingCap" | "maxCap">) {
  if (!Number.isInteger(level) || level < 1) throw new ConvexError("A cap level starts at 1.");
  let cap = settings.startingCap;
  for (let l = 1; l < level && cap < settings.maxCap; l++) cap *= 2;
  return Math.min(cap, settings.maxCap);
}

/** "1%" from 100 basis points, "1.25%" from 125. */
export function percentLabel(bps: number) {
  return `${Number((bps / 100).toFixed(2))}%`;
}

// ---------------------------------------------------------------- wallets

export type Buckets = { saved: number; cashback: number; earnings: number };
export type Bucket = keyof Buckets;

/** Buying stock spends top-ups first, then earnings, then cash back. */
export const PURCHASE_ORDER: readonly Bucket[] = ["saved", "earnings", "cashback"];
/** A withdrawal takes earnings first, then cash back, then top-ups. */
export const WITHDRAW_ORDER: readonly Bucket[] = ["earnings", "cashback", "saved"];

export const totalOf = (b: Buckets) => b.saved + b.cashback + b.earnings;

/** How much to take from each part of a wallet, in the given order. Throws if there is not enough. */
export function takeFrom(balance: Buckets, amountMinor: number, order: readonly Bucket[]): Buckets {
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) throw new ConvexError("The amount must be more than zero.");
  if (amountMinor > totalOf(balance)) throw new ConvexError("Your wallet does not have enough for this.");
  const out: Buckets = { saved: 0, cashback: 0, earnings: 0 };
  let left = amountMinor;
  for (const b of order) {
    const take = Math.min(left, Math.max(0, balance[b]));
    out[b] = take;
    left -= take;
  }
  return out;
}

const DAY = 86_400_000;
/** Uganda is UTC+3 all year. */
const KAMPALA_OFFSET = 3 * 3_600_000;

/** The same time of day `days` working days (Monday to Friday) after `from`, in Kampala. Public holidays are not counted yet. */
export function addWorkingDays(from: number, days: number) {
  let t = from;
  let left = days;
  while (left > 0) {
    t += DAY;
    const weekday = new Date(t + KAMPALA_OFFSET).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left--;
  }
  return t;
}

// ---------------------------------------------------------------- selling and settlement

export type Split = { kind: "percent"; financierBps: number } | { kind: "fixed"; financierMinor: number };

export const DEFAULT_SPLIT: Split = { kind: "percent", financierBps: 5000 };

export function validateSplit(split: Split): Split {
  if (split.kind === "percent") {
    if (!Number.isInteger(split.financierBps) || split.financierBps < 0 || split.financierBps > 10_000) {
      throw new ConvexError("The financier's share must be from 0% to 100%.");
    }
  } else if (!Number.isInteger(split.financierMinor) || split.financierMinor < 0) {
    throw new ConvexError("The fixed amount per unit must be zero or more.");
  }
  return split;
}

export function splitLabel(split: Split, format: (minor: number) => string) {
  return split.kind === "percent"
    ? `Financier ${percentLabel(split.financierBps)} of the margin, shop ${percentLabel(10_000 - split.financierBps)}`
    : `Financier ${format(split.financierMinor)} per unit sold (never more than the margin), shop the rest`;
}

/** `amount * bps / 10 000`, rounded half up, in exact integer maths. */
export function bpsOf(amountMinor: number, bps: number) {
  return Number((BigInt(amountMinor) * BigInt(bps) + BigInt(5_000)) / BigInt(10_000));
}

export type SettlementInput = {
  /** What the shop is paid for the unit through the app. */
  saleMinor: number;
  /** What the owner paid for the unit. */
  unitPriceMinor: number;
  serviceFeeBps: number;
  warehousingFeeBps: number;
  ownerKind: "financier" | "shop";
  split: Split;
};

/**
 * One sold unit: Solar Switch's fees come off the sale first; the owner gets the purchase price
 * back (cash back), and the margin left is split by the agreement. A sale that does not cover the
 * fees and the price reduces the cash back and pays no earnings. The shop's own unit: all to the shop.
 */
export function settleUnit(i: SettlementInput) {
  const serviceFeeMinor = bpsOf(i.saleMinor, i.serviceFeeBps);
  const warehousingFeeMinor = bpsOf(i.saleMinor, i.warehousingFeeBps);
  const net = i.saleMinor - serviceFeeMinor - warehousingFeeMinor;
  const marginMinor = net - i.unitPriceMinor;
  let cashbackMinor = i.unitPriceMinor;
  let ownerEarningsMinor = 0;
  let shopEarningsMinor = 0;
  if (marginMinor < 0) {
    cashbackMinor = Math.max(0, net);
  } else if (i.ownerKind === "shop") {
    ownerEarningsMinor = marginMinor;
  } else {
    ownerEarningsMinor = i.split.kind === "percent" ? bpsOf(marginMinor, i.split.financierBps) : Math.min(i.split.financierMinor, marginMinor);
    shopEarningsMinor = marginMinor - ownerEarningsMinor;
  }
  return { serviceFeeMinor, warehousingFeeMinor, marginMinor, cashbackMinor, ownerEarningsMinor, shopEarningsMinor };
}

/**
 * The most a shop may hold unsold in financed units of one product: its last 60 days of app sales,
 * but never less than the starting cap (so a shop's first sales do not shrink it).
 */
export function shopCeiling(sold60: number, startingCap: number) {
  return Math.max(sold60, startingCap);
}

/** Units one buyer may still buy of a product. */
export function purchaseAllowance(a: { cap: number | null; ownerLimit: number | null; heldUnsold: number; ceiling: number; shopHeldUnsold: number; frozen: boolean }) {
  if (a.frozen) return 0;
  const personal = a.cap === null ? Infinity : Math.min(a.cap, a.ownerLimit ?? Infinity) - a.heldUnsold;
  return Math.max(0, Math.min(personal, a.ceiling - a.shopHeldUnsold));
}

/** Plain words for how fast a product sells, from real app sales only. Units and weeks; never money. */
export function salesLine(s: { sold30: number; sold90: number; appSold90: number; ahead: number }) {
  if (s.sold90 >= 3) {
    const paces = [s.sold30 / 30, s.sold90 / 90].filter((p) => p > 0);
    const fast = Math.max(...paces);
    const slow = Math.min(...paces);
    const lead = `This shop sold ${s.sold30} in the last 30 days and ${s.sold90} in the last 90.`;
    if (s.ahead === 0) return `${lead} None are waiting ahead of yours.`;
    const near = Math.max(1, Math.round(s.ahead / (fast * 7)));
    const far = Math.max(near, Math.round(s.ahead / (slow * 7)));
    const range = near === far ? `about ${near} week${near === 1 ? "" : "s"}` : `about ${near} to ${far} weeks`;
    return `${lead} ${s.ahead} unit${s.ahead === 1 ? " is" : "s are"} ahead of yours. At that pace, yours would start selling in ${range}.`;
  }
  if (s.sold90 > 0) return `Only ${s.sold90} sale${s.sold90 === 1 ? "" : "s"} through this shop in 90 days. Too few to estimate.`;
  if (s.appSold90 > 0) return `No sales through this shop yet. Across Solar Switch, ${s.appSold90} sold in the last 90 days.`;
  return "No sales of this product through the app yet.";
}

/** Units unsold this long stop a financier's cap from growing for that product. */
export const FREEZE_AFTER_DAYS = 120;

export const DEFAULT_TERMS = `1. You buy the units listed in each purchase at the price shown. Each unit has its own serial number, and it is yours.
2. Solar Switch stores your units in its warehouse, photographs them on arrival and at every monthly count, and is responsible for them while they are in its care.
3. The shop sells your units for you through the Solar Switch app, oldest first. You can set the lowest price a unit may sell for.
4. When a unit is sold and the return window has passed, Solar Switch takes its service and warehousing fees from the sale. You get your purchase price back (cash back) and your agreed share of what is left; the shop keeps the rest. Both are paid into your wallet.
5. No return is promised. You are paid only when your units sell, and how fast they sell depends on customers.
6. You can collect any unsold unit from the warehouse after giving notice, instead of waiting for it to sell.
7. Withdrawals from your wallet are confirmed with you by email and take up to 5 working days.`;
