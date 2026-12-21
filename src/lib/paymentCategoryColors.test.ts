import { describe, expect, test } from "vitest";
import { CONNECTORS, PAYMENT_CATEGORIES } from "../../convex/lib/paymentConnectors";
import { CATEGORY_COLORS, distinctTones, reddish } from "./paymentCategoryColors";

describe("option box colours under a payment button", () => {
  test("keep the provider's colour when it stands out", () => {
    // Pay in full (green): Pesapal keeps its blue, MicroPay its orange.
    expect(distinctTones("full", ["#1d64c4", "#c2570c"])).toEqual(["#1d64c4", "#c2570c"]);
  });

  test("never repeat a colour or take the button's own colour", () => {
    for (const category of PAYMENT_CATEGORIES) {
      // Every provider listed under this button, twice over (two options with the same provider).
      const colors = CONNECTORS.filter((c) => c.categories.includes(category) || c.soonCategories?.includes(category)).map((c) => c.color);
      const tones = distinctTones(category, [...colors, ...colors]);
      expect(new Set(tones).size).toBe(tones.length);
      expect(tones).not.toContain(CATEGORY_COLORS[category].color);
    }
  });

  test("never red or pink: red reads as a failed payment", () => {
    expect(reddish("#b91c1c")).toBe(true);
    expect(reddish("#be185d")).toBe(true);
    expect(reddish("#1d64c4")).toBe(false);
    for (const category of PAYMENT_CATEGORIES) {
      const tones = distinctTones(category, ["#dc2626", "#e11d48", "#c2570c", ...CONNECTORS.map((c) => c.color)]);
      for (const tone of tones) expect(reddish(tone)).toBe(false);
    }
  });

  test("Save up for it: 7Hills SACCO teal and the app wallet green no longer look alike", () => {
    const [sacco, wallet] = distinctTones("wallet", ["#0f7f73", "#1e7a46"]);
    expect(sacco).toBe("#0f7f73");
    expect(wallet).not.toBe("#1e7a46");
  });
});
