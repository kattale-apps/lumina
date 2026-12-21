"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import { CustomerShell } from "@/components/CustomerShell";
import { LogoLoader } from "@/components/LogoLoader";
import { useT, type MessageKey } from "@/lib/i18n";

type Wallet = NonNullable<FunctionReturnType<typeof api.wallet.myWallet>>;
type Plan = Wallet["plans"][number];
type Schedule = NonNullable<Plan["schedule"]>;
type PaymentRow = Schedule["rows"][number];
type Goal = Wallet["goals"][number];

const errorText = (e: unknown, fallback: string) => (e instanceof ConvexError && typeof e.data === "string" ? e.data : fallback);
const parseWhole = (text: string) => {
  const clean = text.replace(/[,\s]/g, "");
  return /^\d+$/.test(clean) ? Number(clean) : Number.NaN;
};

/**
 * Save in app: one goal, its items at today's price, the savings, and saving, buying, withdrawing
 * (free) and stopping. A top-up opens Pesapal's page in a sheet; it closes when the money arrives.
 */
function SavingsGoal({ goal, onTopUp }: { goal: Goal; onTopUp: () => void }) {
  const t = useT();
  const m = (minor: number) => money(minor, goal.currency, goal.exponent);
  const buy = useMutation(api.savings.buyWithSavings);
  const withdraw = useMutation(api.savings.requestWithdrawal);
  const stop = useMutation(api.savings.stopSaving);
  const [out, setOut] = useState("");
  const [phone, setPhone] = useState(goal.phone ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const open = goal.status === "awaiting_payment";
  // A goal is a target: what counts toward it is the wallet balance, plus anything kept on the
  // goal itself from before the wallet had one balance.
  const have = Math.max(0, goal.availableMinor) + goal.walletMinor;
  const toGo = Math.max(0, goal.goalMinor - have);
  const percent = goal.goalMinor > 0 ? Math.min(100, Math.round((have / goal.goalMinor) * 100)) : 0;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setDone("");
    try {
      await action();
    } catch (e) {
      setError(errorText(e, t("common.genericError")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="record-card wallet-plan">
      <div className="wallet-plan-head">
        <h2>{t("save.goalTitle", { number: goal.number })}</h2>
        <span className="record-meta">{t("save.title")} {goal.sandbox ? <span className="pill pill-warn">{t("pay.sandbox")}</span> : null}</span>
      </div>
      <p className={goal.status === "paid" ? "form-success" : goal.status === "cancelled" ? "muted" : "stat-value"}>{t(`save.status.${goal.status}` as MessageKey)}</p>
      {open ? (
        <div className="save-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <span style={{ width: `${percent}%` }} />
        </div>
      ) : null}
      <dl className="kattale-bill">
        <dt>{open ? t("save.goal") : t("plan.total")}</dt>
        <dd>{m(goal.goalMinor)}</dd>
        {goal.savedMinor > 0 ? (
          <>
            <dt>{t("save.keptOnGoal")}</dt>
            <dd>{m(Math.max(0, goal.availableMinor))}</dd>
          </>
        ) : null}
        {goal.pendingWithdrawalMinor > 0 ? (
          <>
            <dt>{t("save.pendingWithdrawal")}</dt>
            <dd>{m(goal.pendingWithdrawalMinor)}</dd>
          </>
        ) : null}
        {open ? (
          <>
            <dt>{t("save.inWallet")}</dt>
            <dd>{m(goal.walletMinor)}</dd>
            <dt className="kattale-total">{t("save.toGo")}</dt>
            <dd className="kattale-total">{m(toGo)}</dd>
          </>
        ) : null}
      </dl>
      {open && goal.startTotalMinor !== null && goal.startTotalMinor !== goal.goalMinor ? <p className="hint">{t("save.goalChanged", { amount: m(goal.startTotalMinor) })}</p> : null}
      {open && !goal.available ? <p className="auth-message">{t("save.unavailable")}</p> : null}
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      {done ? <p className="form-success" role="status">{done}</p> : null}

      {open ? (
        <button type="button" className="button button-small button-secondary wallet-goal-topup" onClick={onTopUp}>
          ➕ {t("wallet.topUpWallet")}
        </button>
      ) : null}

      {open && goal.available && have >= goal.goalMinor ? (
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => run(async () => {
            await buy({ planId: goal.id });
            setDone(t("save.bought"));
          })}
        >
          {t("save.buy", { amount: m(goal.goalMinor) })}
        </button>
      ) : null}

      {goal.availableMinor > 0 ? (
        <details>
          <summary>{t("save.withdrawTitle")}</summary>
          <form
            className="save-row"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await withdraw({ planId: goal.id, amountMinor: parseWhole(out), phone });
                setOut("");
                setDone(t("save.withdrawn"));
              });
            }}
          >
            <label htmlFor={`wd-${goal.id}`}>{t("save.withdrawAmount")}</label>
            <input id={`wd-${goal.id}`} inputMode="numeric" value={out} onChange={(e) => setOut(e.target.value)} />
            <button type="button" className="chip" onClick={() => setOut(String(goal.availableMinor))}>{t("save.withdrawAll")}</button>
            <label htmlFor={`wp-${goal.id}`}>{t("save.withdrawPhone")}</label>
            <input id={`wp-${goal.id}`} type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <button type="submit" className="button button-secondary" disabled={busy || !out.trim() || !phone.trim()}>{t("save.withdraw")}</button>
          </form>
        </details>
      ) : null}

      <h3>{t("wallet.items")}</h3>
      <ul className="order-lines">
        {goal.items.map((i, n) => (
          <li key={n}>
            {i.quantity} × {i.name} ({i.model}) · {i.unitPriceMinor === null ? "—" : m(i.unitPriceMinor * i.quantity)}
          </li>
        ))}
      </ul>

      {goal.history.length ? (
        <details>
          <summary>{t("save.history")}</summary>
          <ul className="record-list">
            {goal.history.map((h) => (
              <li key={h.reference} className="record-card">
                <span className="record-title">{t(`save.kind.${h.kind}` as MessageKey)} · {m(h.amountMinor)} · {t(`save.state.${h.status}` as MessageKey)}</span>
                <span className="record-meta">{new Date(h.at).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <details>
        <summary>{t("save.terms")}</summary>
        <div className="pay-terms">{goal.termsText}</div>
      </details>
      {open ? (
        <button
          type="button"
          className="link-button"
          disabled={busy}
          onClick={() => { if (window.confirm(t("save.stopConfirm"))) void run(() => stop({ planId: goal.id }).then(() => undefined)); }}
        >
          {t("save.stop")}
        </button>
      ) : null}

    </article>
  );
}

const QUICK_TOP_UPS = [10_000, 50_000, 100_000, 500_000];

/** No buyer account yet (usually staff): the name and phone that open one, and with it the wallet. */
function OpenWallet() {
  const t = useT();
  const register = useMutation(api.shop.registerCustomer);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="wallet-topup"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        register({ name, phone })
          .catch((err) => setError(errorText(err, t("common.genericError"))))
          .finally(() => setBusy(false));
      }}
    >
      <p className="pay-subhead">{t("wallet.openTitle")}</p>
      <span className="hint">{t("wallet.openHint")}</span>
      <label htmlFor="ow-name">{t("estimate.yourName")}</label>
      <input id="ow-name" required maxLength={100} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
      <label htmlFor="ow-phone">{t("estimate.phone")}</label>
      <input id="ow-phone" required type="tel" autoComplete="tel" placeholder="+256 700 000000" value={phone} onChange={(e) => setPhone(e.target.value)} />
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      <button type="submit" className="button" disabled={busy || !name.trim() || !phone.trim()}>{t("wallet.openButton")}</button>
    </form>
  );
}

/**
 * The wallet at a glance, always first: one balance for any order, what is due now on plans (with
 * Pay), topping up (Pesapal), withdrawing (free) and the history. A savings goal is optional.
 */
function WalletSummary({ wallet }: { wallet: Wallet }) {
  const t = useT();
  const g = wallet.general;
  const startTopUp = useMutation(api.generalWallet.startTopUp);
  const openPage = useAction(api.pesapalCheckout.openWalletPage);
  const withdraw = useMutation(api.generalWallet.requestWithdrawal);
  const [amount, setAmount] = useState("");
  const [out, setOut] = useState("");
  const [phone, setPhone] = useState(g.phone);
  const [sheet, setSheet] = useState<{ url: string; toppedUpAt: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const m = (minor: number) => money(minor, g.currency, g.exponent);
  // What needs paying now: missed or due plan payments, and application fees not paid yet.
  const due = wallet.plans.flatMap((p) => {
    const pm = (minor: number) => money(minor, p.currency, p.exponent);
    const link = `/pay/${p.id}?k=${encodeURIComponent(p.accessKey)}`;
    if (p.schedule && p.schedule.dueNowMinor > 0) return [{ id: p.id, label: t("wallet.dueOn", { number: p.number }), amount: pm(p.schedule.dueNowMinor), link }];
    const fee = p.status === "awaiting_payment" ? Math.max(0, p.applicationFeeMinor - p.feePaidMinor) : 0;
    return fee > 0 ? [{ id: p.id, label: t("wallet.feeOn", { number: p.number }), amount: pm(fee), link }] : [];
  });

  // The top-up arrived: close Pesapal's page.
  useEffect(() => {
    if (sheet && g.toppedUpMinor > sheet.toppedUpAt) setSheet(null);
  }, [g.toppedUpMinor, sheet]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setDone("");
    try {
      await action();
    } catch (e) {
      setError(errorText(e, t("common.genericError")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="wallet-summary" id="wallet-top-up" aria-labelledby="wallet-balance-title">
      <div className="wallet-balance">
        <span id="wallet-balance-title">{t("wallet.balanceTitle")} {g.sandbox ? <span className="pill pill-warn">{t("pay.sandbox")}</span> : null}</span>
        <strong>{m(wallet.savingsMinor)}</strong>
        <span className="wallet-balance-hint">{t("wallet.balanceHint")}</span>
        {g.pendingWithdrawalMinor > 0 ? <span className="wallet-balance-hint">{t("wallet.withdrawWaiting", { amount: m(g.pendingWithdrawalMinor) })}</span> : null}
      </div>

      {due.length ? (
        <div className="wallet-due">
          <p className="pay-subhead">{t("wallet.dueTitle")}</p>
          <ul>
            {due.map((d) => (
              <li key={d.id}>
                <span>{d.label}</span>
                <Link className="button button-small" href={d.link}>{t("wallet.payDue", { amount: d.amount })}</Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      {done ? <p className="form-success" role="status">{done}</p> : null}

      {g.canTopUp ? (
        <form
          className="wallet-topup"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const { ledgerId } = await startTopUp({ amountMinor: parseWhole(amount) });
              const page = await openPage({ ledgerId });
              setSheet({ url: page.url, toppedUpAt: g.toppedUpMinor });
              setAmount("");
            });
          }}
        >
          <p className="pay-subhead">{t("wallet.topUpTitle")}</p>
          <label htmlFor="topup-amount">{t("save.topUpLabel")}</label>
          <input id="topup-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <div className="quick-row" role="group" aria-label={t("save.topUpLabel")}>
            {QUICK_TOP_UPS.map((q) => (
              <button key={q} type="button" className={parseWhole(amount) === q ? "chip chip-on" : "chip"} onClick={() => setAmount(q.toLocaleString("en-US"))}>{m(q)}</button>
            ))}
          </div>
          <button type="submit" className="button" disabled={busy || !amount.trim()}>{busy ? t("pay.opening") : t("save.topUp")}</button>
          <span className="hint">
            {t("save.topUpRange", { min: m(g.limits.minTopUpMinor), max: m(g.limits.maxTopUpMinor) })} {t("kattale.providerFee", { provider: "Pesapal" })}
            {g.providerFeePercent !== null ? ` (${g.providerFeePercent}%)` : ""}
          </span>
          {g.topUpPending ? <span className="hint">{t("save.topUpPending")}</span> : null}
        </form>
      ) : (
        <p className="hint">{t("wallet.topUpSoon")}</p>
      )}

      <p className="hint wallet-goal-note">
        {t("wallet.useAnywhere")} <Link href="/shop">{t("wallet.goalOptional")}</Link>
      </p>

      {g.availableMinor > 0 ? (
        <details>
          <summary>{t("save.withdrawTitle")}</summary>
          <form
            className="wallet-topup"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await withdraw({ amountMinor: parseWhole(out), phone });
                setOut("");
                setDone(t("save.withdrawn"));
              });
            }}
          >
            <label htmlFor="wd-amount">{t("save.withdrawAmount")}</label>
            <input id="wd-amount" inputMode="numeric" value={out} onChange={(e) => setOut(e.target.value)} />
            <button type="button" className="chip" onClick={() => setOut(String(g.availableMinor))}>{t("save.withdrawAll")}</button>
            <label htmlFor="wd-phone">{t("save.withdrawPhone")}</label>
            <input id="wd-phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <button type="submit" className="button button-secondary" disabled={busy || !out.trim() || !phone.trim()}>{t("save.withdraw")}</button>
          </form>
        </details>
      ) : null}

      {g.history.length ? (
        <details>
          <summary>{t("save.history")}</summary>
          <ul className="record-list">
            {g.history.map((h) => (
              <li key={h.reference} className="record-card">
                <span className="record-title">{t(`wallet.kind.${h.kind}` as MessageKey)} · {m(h.amountMinor)} · {t(`save.state.${h.status}` as MessageKey)}</span>
                <span className="record-meta">{new Date(h.at).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {sheet ? (
        <div className="pay-sheet-backdrop" role="dialog" aria-modal="true" aria-label="Pesapal">
          <div className="pay-sheet">
            <button type="button" className="product-sheet-close" aria-label={t("pay.closePage")} onClick={() => setSheet(null)}>×</button>
            <iframe className="pay-sheet-frame" src={sheet.url} title="Pesapal" allow="payment" />
          </div>
        </div>
      ) : null}
    </section>
  );
}

const money = (minor: number, currency: string, exponent: number) =>
  `${currency} ${(minor / 10 ** exponent).toLocaleString("en-US", { maximumFractionDigits: exponent })}`;

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const STATE_CLASS: Record<PaymentRow["state"], string> = { paid: "pill pill-ok", due: "pill pill-warn", missed: "pill pill-bad", upcoming: "pill pill-muted" };

/** The plan's payments as a month calendar, starting at the month of the next payment. */
function Calendar({ schedule, today, m }: { schedule: Schedule; today: string; m: (minor: number) => string }) {
  const t = useT();
  const start = (schedule.next?.dueDate ?? schedule.rows[0]?.dueDate ?? today).slice(0, 7);
  const [month, setMonth] = useState(start);
  const byDay = useMemo(() => {
    const map = new Map<string, PaymentRow[]>();
    for (const r of schedule.rows) map.set(r.dueDate, [...(map.get(r.dueDate) ?? []), r]);
    return map;
  }, [schedule.rows]);
  const [y, mo] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, mo - 1, 1));
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, mo - 1 + n, 1));
    setMonth(d.toISOString().slice(0, 7));
  };
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" }));
  return (
    <div className="plan-calendar">
      <div className="plan-calendar-head">
        <button type="button" className="button button-small button-secondary" aria-label={t("wallet.prevMonth")} onClick={() => shift(-1)}>‹</button>
        <strong>{first.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" })}</strong>
        <button type="button" className="button button-small button-secondary" aria-label={t("wallet.nextMonth")} onClick={() => shift(1)}>›</button>
      </div>
      <div className="plan-calendar-grid" role="grid">
        {weekdays.map((w) => <span key={w} className="plan-calendar-weekday">{w}</span>)}
        {cells.map((date, i) => {
          const due = date ? byDay.get(date) : undefined;
          const state = due?.find((r) => r.state === "missed")?.state ?? due?.find((r) => r.state === "due")?.state ?? due?.[0]?.state;
          return (
            <span key={i} className={`plan-calendar-day${date === today ? " plan-calendar-today" : ""}${state ? ` plan-calendar-${state}` : ""}`} role="gridcell">
              {date ? <span>{Number(date.slice(8))}</span> : null}
              {due ? <small>{m(due.reduce((s, r) => s + r.amountMinor - r.paidMinor, 0) || due.reduce((s, r) => s + r.amountMinor, 0))}</small> : null}
            </span>
          );
        })}
      </div>
      <p className="hint">
        <span className={STATE_CLASS.paid}>{t("wallet.state.paid")}</span> <span className={STATE_CLASS.due}>{t("wallet.state.due")}</span>{" "}
        <span className={STATE_CLASS.missed}>{t("wallet.state.missed")}</span> <span className={STATE_CLASS.upcoming}>{t("wallet.state.upcoming")}</span>
      </p>
    </div>
  );
}

function PlanCard({ plan, today }: { plan: Plan; today: string }) {
  const t = useT();
  const [view, setView] = useState<"list" | "calendar">("list");
  const m = (minor: number) => money(minor, plan.currency, plan.exponent);
  const s = plan.schedule;
  const terms = plan.standardTerms;
  const consent = plan.reminderConsent;
  return (
    <article className="record-card wallet-plan">
      <div className="wallet-plan-head">
        <h2>{t("wallet.planTitle", { category: t(`pay.cat.${plan.category}` as MessageKey), provider: plan.providerName })}</h2>
        <span className="record-meta">{t("wallet.order", { number: plan.number })} {plan.sandbox ? <span className="pill pill-warn">{t("pay.sandbox")}</span> : null}</span>
      </div>
      <p className={plan.status === "approved" || plan.status === "paid" ? "form-success" : plan.status === "declined" || plan.status === "cancelled" ? "auth-message" : "stat-value"}>
        {t(`wallet.status.${plan.status}` as MessageKey)}
      </p>
      {plan.decisionNote ? <p className="hint">{t("wallet.note", { note: plan.decisionNote })}</p> : null}

      {s ? (
        <>
          {s.missedCount > 0 ? <p className="auth-message" role="alert">{t("pay.planMissed", { count: s.missedCount })}</p> : null}
          <dl className="kattale-bill">
            <dt>{t("plan.total")}</dt>
            <dd>{m(s.totalMinor)}</dd>
            <dt>{t("wallet.paid")}</dt>
            <dd>{m(s.paidMinor)}</dd>
            <dt>{t("wallet.remaining")}</dt>
            <dd>{m(s.remainingMinor)}</dd>
            {s.next ? (
              <>
                <dt className="kattale-total">{t("wallet.next")}</dt>
                <dd className="kattale-total">{m(s.next.amountMinor)} · {day(s.next.dueDate)}</dd>
              </>
            ) : null}
          </dl>
          {plan.status === "approved" && s.payNextMinor > 0 ? (
            <Link className="button" href={`/pay/${plan.id}?k=${encodeURIComponent(plan.accessKey)}`}>{t("wallet.payNow", { amount: m(s.payNextMinor) })}</Link>
          ) : null}
          <div className="record-actions" role="tablist">
            <button type="button" role="tab" aria-selected={view === "list"} className={view === "list" ? "chip chip-on" : "chip"} onClick={() => setView("list")}>{t("wallet.list")}</button>
            <button type="button" role="tab" aria-selected={view === "calendar"} className={view === "calendar" ? "chip chip-on" : "chip"} onClick={() => setView("calendar")}>{t("wallet.calendar")}</button>
          </div>
          {view === "list" ? (
            <ul className="record-list">
              {s.rows.map((r, n) => (
                <li key={n} className="record-card">
                  <span className="record-title">{day(r.dueDate)} · {r.kind === "deposit" ? t("wallet.deposit") : t("wallet.payment")} · {m(r.amountMinor)}</span>
                  <span className="record-meta">
                    <span className={STATE_CLASS[r.state]}>{t(`wallet.state.${r.state}` as MessageKey)}</span>
                    {r.paidMinor > 0 && r.paidMinor < r.amountMinor ? ` · ${t("wallet.partPaid", { amount: m(r.paidMinor) })}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Calendar schedule={s} today={today} m={m} />
          )}
          <p className="hint">{t("wallet.chargeNote", { percent: String(s.chargePercent) })}</p>
        </>
      ) : plan.proposal ? (
        <p className="hint">
          {t(plan.proposal.frequency === "weekly" ? "wallet.proposedWeekly" : "wallet.proposedMonthly", {
            deposit: m(plan.proposal.depositMinor),
            count: plan.proposal.instalments,
            date: day(plan.proposal.firstDueDate)
          })}
          {plan.proposedTotalMinor !== null ? ` ${t("wallet.proposedTotal", { amount: m(plan.proposedTotalMinor) })}` : ""}
        </p>
      ) : null}
      {plan.status === "awaiting_payment" ? (
        <Link className="button button-secondary" href={`/pay/${plan.id}?k=${encodeURIComponent(plan.accessKey)}`}>{t("wallet.payFee", { amount: m(plan.applicationFeeMinor ?? 0) })}</Link>
      ) : null}

      <h3>{t("wallet.items")}</h3>
      <ul className="order-lines">
        {plan.items.map((i, n) => <li key={n}>{i.quantity} × {i.name} ({i.model}) · {m(i.unitPriceMinor * i.quantity)}</li>)}
      </ul>
      <p className="hint">{t("wallet.feeLine", { amount: m(plan.applicationFeeMinor ?? 0), paid: m(plan.feePaidMinor) })}</p>

      <details>
        <summary>{t("wallet.termsTitle")}</summary>
        {consent ? (
          <p>
            {t("wallet.remindersAllowed", {
              channels: [consent.call && t("plan.remind.call"), consent.sms && t("plan.remind.sms"), consent.email && t("plan.remind.email"), t("wallet.inApp")].filter(Boolean).join(", ")
            })}
          </p>
        ) : null}
        {terms ? (
          <>
            <p className="pay-subhead">{t("plan.standardTerms", { version: terms.version })}</p>
            <ul className="hint">
              <li>{t("plan.graceLine", { days: terms.graceDays, fee: m(terms.lateFeeMinor) })}</li>
              <li>{t("plan.cancelLine", { percent: String(terms.cancellationFeePercent), fixed: m(terms.cancellationFeeFixedMinor) })}</li>
              {plan.cancellationFeeMinor !== null ? <li>{t("wallet.cancelNow", { amount: m(plan.cancellationFeeMinor) })}</li> : null}
            </ul>
            <div className="pay-terms">{terms.text}</div>
          </>
        ) : null}
        <p className="pay-subhead">{t("pay.terms", { version: plan.termsVersion })}</p>
        <div className="pay-terms">{plan.termsText}</div>
      </details>
    </article>
  );
}

export default function WalletPage() {
  const t = useT();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const wallet = useQuery(api.wallet.myWallet, isAuthenticated ? {} : "skip");
  // A goal's "Top up your wallet": back up to the top-up form.
  const toTopUp = () => document.getElementById("wallet-top-up")?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <CustomerShell signedIn={isAuthenticated}>
      <section className="workspace-section">
        <h1>{t("wallet.title")}</h1>
        {isLoading || (isAuthenticated && wallet === undefined) ? (
          <LogoLoader message={t("pay.loading")} />
        ) : !isAuthenticated ? (
          <p>
            {t("wallet.signIn")} <Link href="/sign-in">{t("common.signIn")}</Link>
          </p>
        ) : (
          <>
            {wallet ? (
              <>
                <WalletSummary wallet={wallet} />
                {wallet.goals.map((goal) => <SavingsGoal key={goal.id} goal={goal} onTopUp={toTopUp} />)}
                {wallet.plans.length ? <p className="hint">{t("wallet.intro")}</p> : null}
                {wallet.plans.map((plan) => <PlanCard key={plan.id} plan={plan} today={wallet.today} />)}
              </>
            ) : (
              <section className="wallet-summary">
                <OpenWallet />
              </section>
            )}
          </>
        )}
      </section>
    </CustomerShell>
  );
}
