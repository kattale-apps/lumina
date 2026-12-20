import { describe, expect, test } from "vitest";
import { DEFAULT_SETTINGS, capForLevel, effectiveForShop, percentLabel, validateSettings } from "./stockFinance";

describe("Stock Finance rules", () => {
  test("the decided defaults", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      startingCap: 5,
      maxCap: 80,
      serviceFeeBps: 100,
      warehousingFeeBps: 200,
      inviteLimit: 10,
      returnWindowDays: 7,
      recallNoticeHours: 48,
      minTopUpMinor: 10_000,
      topUpCapMinor: null,
      withdrawalWorkingDays: 5
    });
    expect(() => validateSettings({ ...DEFAULT_SETTINGS })).not.toThrow();
  });

  test("the cap starts at the starting cap and doubles each level, never above the maximum", () => {
    expect([1, 2, 3, 4, 5, 6, 9].map((l) => capForLevel(l, DEFAULT_SETTINGS))).toEqual([5, 10, 20, 40, 80, 80, 80]);
    // A different starting cap from the super admin.
    expect([1, 2, 3, 4, 5, 6].map((l) => capForLevel(l, { startingCap: 3, maxCap: 80 }))).toEqual([3, 6, 12, 24, 48, 80]);
    expect(() => capForLevel(0, DEFAULT_SETTINGS)).toThrow(/starts at 1/);
  });

  test("settings outside their limits are refused with a message people can act on", () => {
    expect(() => validateSettings({ ...DEFAULT_SETTINGS, maxCap: 4 })).toThrow(/maximum cap cannot be below the starting cap/);
    expect(() => validateSettings({ ...DEFAULT_SETTINGS, serviceFeeBps: 5001 })).toThrow(/service fee/);
    expect(() => validateSettings({ ...DEFAULT_SETTINGS, startingCap: 2.5 })).toThrow(/starting cap must be a whole number/);
    expect(() => validateSettings({ ...DEFAULT_SETTINGS, topUpCapMinor: 5_000 })).toThrow(/top-up limit/);
    expect(() => validateSettings({ ...DEFAULT_SETTINGS, topUpCapMinor: 50_000_000 })).not.toThrow();
  });

  test("a shop's own rates replace the company's only where set", () => {
    expect(effectiveForShop(DEFAULT_SETTINGS, null)).toEqual({ serviceFeeBps: 100, warehousingFeeBps: 200, inviteLimit: 10 });
    expect(effectiveForShop(DEFAULT_SETTINGS, { warehousingFeeBps: 150 })).toEqual({ serviceFeeBps: 100, warehousingFeeBps: 150, inviteLimit: 10 });
    expect(effectiveForShop(DEFAULT_SETTINGS, { serviceFeeBps: 0, inviteLimit: 3 })).toEqual({ serviceFeeBps: 0, warehousingFeeBps: 200, inviteLimit: 3 });
  });

  test("percent labels", () => {
    expect([100, 200, 125, 0].map(percentLabel)).toEqual(["1%", "2%", "1.25%", "0%"]);
  });
});

import { addWorkingDays, purchaseAllowance, salesLine, settleUnit, takeFrom } from "./stockFinance";

describe("Stock Finance money rules", () => {
  test("the worked example: 1% service, 2% warehousing, 50/50", () => {
    expect(settleUnit({ saleMinor: 2_150_000, unitPriceMinor: 1_890_000, serviceFeeBps: 100, warehousingFeeBps: 200, ownerKind: "financier", split: { kind: "percent", financierBps: 5000 } })).toEqual({
      serviceFeeMinor: 21_500, warehousingFeeMinor: 43_000, marginMinor: 195_500, cashbackMinor: 1_890_000, ownerEarningsMinor: 97_750, shopEarningsMinor: 97_750
    });
  });

  test("fixed amounts never exceed the margin; a loss reduces cash back; the shop's own unit is all the shop's", () => {
    const base = { saleMinor: 2_150_000, unitPriceMinor: 1_890_000, serviceFeeBps: 100, warehousingFeeBps: 200 } as const;
    expect(settleUnit({ ...base, ownerKind: "financier", split: { kind: "fixed", financierMinor: 300_000 } })).toMatchObject({ ownerEarningsMinor: 195_500, shopEarningsMinor: 0 });
    expect(settleUnit({ ...base, saleMinor: 1_900_000, ownerKind: "financier", split: { kind: "percent", financierBps: 5000 } })).toMatchObject({ marginMinor: -47_000, cashbackMinor: 1_843_000, ownerEarningsMinor: 0, shopEarningsMinor: 0 });
    expect(settleUnit({ ...base, ownerKind: "shop", split: { kind: "percent", financierBps: 5000 } })).toMatchObject({ cashbackMinor: 1_890_000, ownerEarningsMinor: 195_500, shopEarningsMinor: 0 });
  });

  test("taking money out of a wallet in order", () => {
    expect(takeFrom({ saved: 20_000, cashback: 100, earnings: 5_000 }, 22_000, ["saved", "earnings", "cashback"])).toEqual({ saved: 20_000, earnings: 2_000, cashback: 0 });
    expect(() => takeFrom({ saved: 1, cashback: 0, earnings: 0 }, 2, ["saved"])).toThrow(/not have enough/);
  });

  test("working days skip weekends (Kampala time)", () => {
    const friday = Date.parse("2026-12-18T09:00:00+03:00");
    expect(new Date(addWorkingDays(friday, 5)).toISOString()).toBe("2026-12-25T06:00:00.000Z");
    expect(new Date(addWorkingDays(friday, 1)).toISOString()).toBe("2026-12-21T06:00:00.000Z");
  });

  test("purchase allowance: cap, owner limit, shop ceiling, freeze", () => {
    expect(purchaseAllowance({ cap: 5, ownerLimit: null, heldUnsold: 2, ceiling: 10, shopHeldUnsold: 2, frozen: false })).toBe(3);
    expect(purchaseAllowance({ cap: 5, ownerLimit: 3, heldUnsold: 2, ceiling: 10, shopHeldUnsold: 2, frozen: false })).toBe(1);
    expect(purchaseAllowance({ cap: 40, ownerLimit: null, heldUnsold: 0, ceiling: 6, shopHeldUnsold: 4, frozen: false })).toBe(2);
    expect(purchaseAllowance({ cap: 5, ownerLimit: null, heldUnsold: 0, ceiling: 10, shopHeldUnsold: 0, frozen: true })).toBe(0);
  });

  test("sales lines say only what real sales show", () => {
    expect(salesLine({ sold30: 6, sold90: 14, appSold90: 30, ahead: 9 })).toBe("This shop sold 6 in the last 30 days and 14 in the last 90. 9 units are ahead of yours. At that pace, yours would start selling in about 6 to 8 weeks.");
    expect(salesLine({ sold30: 1, sold90: 2, appSold90: 9, ahead: 3 })).toBe("Only 2 sales through this shop in 90 days. Too few to estimate.");
    expect(salesLine({ sold30: 0, sold90: 0, appSold90: 11, ahead: 0 })).toBe("No sales through this shop yet. Across Solar Switch, 11 sold in the last 90 days.");
    expect(salesLine({ sold30: 0, sold90: 0, appSold90: 0, ahead: 0 })).toBe("No sales of this product through the app yet.");
  });
});
