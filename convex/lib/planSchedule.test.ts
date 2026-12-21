import { describe, expect, test } from "vitest";
import { addMonths, buildSchedule, cancellationFee, planTotal, checkPlanShape, maxInstalments, minDeposit, parseDay, scheduleState, ugandaToday } from "./planSchedule";

describe("payment plan schedule", () => {
  test("days: Uganda's date, real dates only, month ends kept", () => {
    expect(ugandaToday(Date.UTC(2026, 11, 21, 22, 30))).toBe("2026-12-22");
    expect(parseDay("2026-02-30")).toBeNull();
    expect(parseDay("2026-2-3")).toBeNull();
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-01-31", 2)).toBe("2026-03-31");
    expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
  });

  test("limits: the longest plan, the smallest deposit", () => {
    expect(maxInstalments("monthly", 6)).toBe(6);
    expect(maxInstalments("weekly", 6)).toBe(26);
    expect(maxInstalments("monthly", null)).toBe(24);
    expect(minDeposit(125_000, 20)).toBe(25_000);
    expect(minDeposit(125_001, 20)).toBe(25_001);
    expect(minDeposit(125_000, null)).toBe(0);
  });

  test("checks the buyer's proposal", () => {
    const limits = { totalMinor: 100_000, minDepositMinor: 20_000, maxInstalments: 6, maxAheadDays: 92 };
    const ok = { depositMinor: 20_000, instalments: 4, frequency: "monthly", firstDueDate: "2027-01-05" };
    expect(checkPlanShape(ok, limits, "2026-12-21")).toEqual({ ok: true, plan: ok });
    const bad = (change: Partial<typeof ok>) => {
      const r = checkPlanShape({ ...ok, ...change }, limits, "2026-12-21");
      return r.ok ? "ok" : r.message;
    };
    expect(bad({ depositMinor: 19_999 })).toMatch(/at least 20,000/);
    expect(bad({ depositMinor: 100_000 })).toMatch(/less than the total/);
    expect(bad({ depositMinor: 1.5 })).toMatch(/whole amount/);
    expect(bad({ instalments: 7 })).toMatch(/At most 6 monthly/);
    expect(bad({ instalments: 0 })).toMatch(/at least 1/);
    expect(bad({ frequency: "daily" })).toMatch(/weekly or monthly/);
    expect(bad({ firstDueDate: "2026-12-21" })).toMatch(/after today/);
    expect(bad({ firstDueDate: "2027-04-01" })).toMatch(/within 92 days/);
    expect(bad({ firstDueDate: "soon" })).toMatch(/date of the first payment/);
  });

  test("builds the payments: deposit today, then equal payments, the last takes the rounding", () => {
    expect(buildSchedule({ totalMinor: 100_000, depositMinor: 20_000, instalments: 3, frequency: "monthly", firstDueDate: "2027-01-31", startDate: "2026-12-21" })).toEqual([
      { dueDate: "2026-12-21", amountMinor: 20_000, kind: "deposit" },
      { dueDate: "2027-01-31", amountMinor: 26_666, kind: "instalment" },
      { dueDate: "2027-02-28", amountMinor: 26_666, kind: "instalment" },
      { dueDate: "2027-03-31", amountMinor: 26_668, kind: "instalment" }
    ]);
    const weekly = buildSchedule({ totalMinor: 30_000, depositMinor: 0, instalments: 3, frequency: "weekly", firstDueDate: "2026-12-28", startDate: "2026-12-21" });
    expect(weekly.map((i) => i.dueDate)).toEqual(["2026-12-28", "2027-01-04", "2027-01-11"]);
    expect(weekly.reduce((s, i) => s + i.amountMinor, 0)).toBe(30_000);
  });

  test("where each payment stands: paid in order; missed after the grace period", () => {
    const items = buildSchedule({ totalMinor: 100_000, depositMinor: 20_000, instalments: 4, frequency: "monthly", firstDueDate: "2027-01-10", startDate: "2026-12-21" });
    // Deposit paid, nothing more, on 2027-01-20 with 7 days' grace: January due, not yet missed.
    let s = scheduleState(items, 20_000, "2027-01-15", 7);
    expect(s.rows.map((r) => r.state)).toEqual(["paid", "due", "upcoming", "upcoming", "upcoming"]);
    expect(s).toMatchObject({ paidMinor: 20_000, remainingMinor: 80_000, dueNowMinor: 20_000, payNextMinor: 20_000, missedCount: 0, next: { dueDate: "2027-01-10", amountMinor: 20_000, state: "due" } });
    s = scheduleState(items, 30_000, "2027-01-18", 7);
    expect(s.rows[1]).toMatchObject({ state: "missed", paidMinor: 10_000 });
    expect(s).toMatchObject({ missedCount: 1, dueNowMinor: 10_000, payNextMinor: 10_000 });
    // Ahead of time: "Pay now" asks for the next payment.
    s = scheduleState(items, 40_000, "2027-01-15", 7);
    expect(s).toMatchObject({ dueNowMinor: 0, payNextMinor: 20_000, next: { dueDate: "2027-02-10", state: "upcoming" } });
    s = scheduleState(items, 100_000, "2027-06-01", 7);
    expect(s).toMatchObject({ remainingMinor: 0, payNextMinor: 0, next: null, missedCount: 0 });
  });

  test("plan total: the order plus the plan charge on the balance after the deposit", () => {
    expect(planTotal(125_000, 25_000, 10)).toBe(135_000);
    expect(planTotal(125_000, 0, 0)).toBe(125_000);
    expect(planTotal(100_001, 1, 3)).toBe(103_001);
  });

  test("cancellation fee: % of what is owed plus a fixed amount", () => {
    expect(cancellationFee(80_000, { cancellationFeePercent: 5, cancellationFeeFixedMinor: 10_000 })).toBe(14_000);
    expect(cancellationFee(0, { cancellationFeePercent: 5, cancellationFeeFixedMinor: 0 })).toBe(0);
  });
});
