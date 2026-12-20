import { describe, expect, test } from "vitest";
import { CONNECTORS, PAYMENT_CATEGORIES, checkAnswers, checkQuestions, feeFor, fitsTotal, type Question } from "./paymentConnectors";

describe("checkout payment helpers", () => {
  test("the fee is a % of the order rounded up, plus a fixed amount", () => {
    expect(feeFor(1_000_000, {})).toBe(0);
    expect(feeFor(1_000_000, { feePercent: 2.5 })).toBe(25_000);
    expect(feeFor(999, { feePercent: 1 })).toBe(10);
    expect(feeFor(1_000_000, { feePercent: 1, feeFixedMinor: 500 })).toBe(10_500);
  });

  test("an option takes only orders inside its limits", () => {
    expect(fitsTotal(500, {})).toBe(true);
    expect(fitsTotal(500, { minTotalMinor: 600 })).toBe(false);
    expect(fitsTotal(500, { maxTotalMinor: 400 })).toBe(false);
    expect(fitsTotal(500, { minTotalMinor: 500, maxTotalMinor: 500 })).toBe(true);
  });

  test("answers are checked by type and returned in the questions' order", () => {
    const questions: Question[] = [
      { key: "nin", label: "National ID number", type: "nationalId", required: true },
      { key: "income", label: "Monthly income", type: "number", required: true },
      { key: "born", label: "Date of birth", type: "date", required: false },
      { key: "job", label: "Work", type: "choice", required: true, options: ["Farmer", "Trader"] },
      { key: "share_consent", label: "I agree to share", type: "consent", required: true }
    ];
    const good = checkAnswers(questions, { share_consent: "yes", job: "Farmer", income: "1,200,000", nin: "cm 9001 2345 6789 a" });
    expect(good).toEqual({
      ok: true,
      answers: [
        { key: "nin", label: "National ID number", value: "CM900123456789A" },
        { key: "income", label: "Monthly income", value: "1200000" },
        { key: "job", label: "Work", value: "Farmer" },
        { key: "share_consent", label: "I agree to share", value: "yes" }
      ]
    });
    expect(checkAnswers(questions, { nin: "CM1234567", income: "lots", job: "Farmer", share_consent: "yes" })).toMatchObject({ ok: false });
    expect(checkAnswers(questions, { nin: "CM1234567", income: "5", job: "Pilot", share_consent: "yes" })).toMatchObject({ ok: false });
    expect(checkAnswers(questions, { nin: "CM1234567", income: "5", job: "Farmer" })).toEqual({ ok: false, message: "Please agree: I agree to share" });
  });

  test("question lists need unique simple keys and real choices", () => {
    expect(checkQuestions([{ key: "a", label: "A", type: "text", required: true }])).toBeNull();
    expect(checkQuestions([{ key: "a", label: "A", type: "text", required: true }, { key: "a", label: "B", type: "text", required: true }])).toMatch(/Two questions/);
    expect(checkQuestions([{ key: "Bad Key", label: "A", type: "text", required: true }])).toMatch(/short key/);
    expect(checkQuestions([{ key: "c", label: "C", type: "choice", required: true, options: ["only"] }])).toMatch(/two options/);
  });

  test("every category has at least one connector, and the sandbox test connector is sandbox only", () => {
    for (const c of PAYMENT_CATEGORIES) expect(CONNECTORS.some((x) => x.categories.includes(c))).toBe(true);
    expect(CONNECTORS.find((c) => c.key === "test")).toMatchObject({ sandboxOnly: true, ready: true });
    expect(CONNECTORS.find((c) => c.key === "manual_financier")).toMatchObject({ kind: "financier", ready: true });
  });
});
