import { describe, expect, test } from "vitest";
import { MAX_CONTRIBUTION, MIN_CONTRIBUTION, checkContribution, kattaleTakes, parseContribution, providerFeeEstimate } from "./kattale";

describe("Checkout with Kattale: the Academy contribution", () => {
  test("required, whole shillings, any amount above zero, with a typo cap", () => {
    expect(MIN_CONTRIBUTION).toBe(1);
    expect(checkContribution(1, "UGX")).toEqual({ ok: true, amount: 1 });
    expect(checkContribution(500, "UGX")).toEqual({ ok: true, amount: 500 });
    expect(checkContribution(5_000, "UGX")).toEqual({ ok: true, amount: 5_000 });
    expect(checkContribution(25_000, "ugx")).toEqual({ ok: true, amount: 25_000 });
    expect(checkContribution(undefined, "UGX")).toMatchObject({ ok: false, message: expect.stringMatching(/any amount you choose/) });
    expect(checkContribution(0, "UGX")).toMatchObject({ ok: false, message: expect.stringMatching(/above zero/) });
    expect(checkContribution(0, "UGX")).toMatchObject({ ok: false });
    expect(checkContribution(5_000.5, "UGX")).toMatchObject({ ok: false });
    expect(checkContribution(MAX_CONTRIBUTION + 1, "UGX")).toMatchObject({ ok: false, message: expect.stringMatching(/check the amount/) });
    expect(checkContribution(Number.NaN, "UGX")).toMatchObject({ ok: false });
  });

  test("shillings only", () => {
    expect(kattaleTakes("UGX")).toBe(true);
    expect(kattaleTakes("USD")).toBe(false);
    expect(checkContribution(10_000, "USD")).toMatchObject({ ok: false, message: expect.stringMatching(/Uganda shillings/) });
  });

  test("reads what the buyer typed", () => {
    expect(parseContribution("10,000")).toBe(10_000);
    expect(parseContribution(" 5000 ")).toBe(5_000);
    expect(parseContribution("UGX 20 000")).toBe(20_000);
    expect(parseContribution("")).toBeUndefined();
    expect(parseContribution("5k")).toBeUndefined();
    expect(parseContribution("-5000")).toBeUndefined();
  });

  test("the provider's fee is only an estimate, from its rate, rounded up; none without a rate", () => {
    expect(providerFeeEstimate(1_005_000, 3.5)).toBe(35_175);
    expect(providerFeeEstimate(1_000, 3.33)).toBe(34);
    expect(providerFeeEstimate(1_000_000, undefined)).toBeNull();
    expect(providerFeeEstimate(1_000_000, 0)).toBeNull();
  });
});
