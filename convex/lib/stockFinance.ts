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
