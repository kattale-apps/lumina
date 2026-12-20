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
