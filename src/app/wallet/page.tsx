"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import { CustomerShell } from "@/components/CustomerShell";
import { LogoLoader } from "@/components/LogoLoader";
import { useT, type MessageKey } from "@/lib/i18n";

type Wallet = NonNullable<FunctionReturnType<typeof api.wallet.myWallet>>;
type Plan = Wallet["plans"][number];
type Schedule = NonNullable<Plan["schedule"]>;
type PaymentRow = Schedule["rows"][number];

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
        ) : !wallet || wallet.plans.length === 0 ? (
          <p className="muted">{t("wallet.empty")}</p>
        ) : (
          <>
            <p className="hint">{t("wallet.intro")}</p>
            {wallet.plans.map((plan) => <PlanCard key={plan.id} plan={plan} today={wallet.today} />)}
          </>
        )}
      </section>
    </CustomerShell>
  );
}
