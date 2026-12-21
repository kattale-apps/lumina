"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";
import { buildSchedule, planTotal, type Frequency } from "../../../../convex/lib/planSchedule";

type Row = FunctionReturnType<typeof api.applications.list>["rows"][number];
type Detail = FunctionReturnType<typeof api.applications.get>;

const STATUS_LABEL: Record<Row["status"], string> = {
  awaiting_payment: "Waiting for the application fee",
  awaiting_decision: "To review",
  approved: "Approved · paying",
  declined: "Declined",
  paid: "Paid in full",
  failed: "Failed",
  cancelled: "Cancelled"
};

const STATE_LABEL = { paid: "Paid", due: "Due", missed: "Missed", upcoming: "Upcoming" } as const;

const money = (minor: number, currency: string, exponent: number) =>
  `${currency} ${(minor / 10 ** exponent).toLocaleString("en-US", { maximumFractionDigits: exponent })}`;

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function proposalText(p: NonNullable<Row["proposal"]>, m: (minor: number) => string) {
  return `deposit ${m(p.depositMinor)}, then ${p.instalments} ${p.frequency} payment${p.instalments === 1 ? "" : "s"} from ${day(p.firstDueDate)}`;
}

/** Super admin: give an application to a finance agent (or take it back). */
function Assign({ tenantId, plan }: { tenantId: Id<"tenants">; plan: Detail }) {
  const agents = useQuery(api.applications.financeAgents, { tenantId });
  const assign = useMutation(api.applications.assign);
  const [error, setError] = useState("");
  if (!agents) return null;
  return (
    <div className="pay-question">
      <label htmlFor="app-agent">Finance agent</label>
      <select
        id="app-agent"
        value={plan.assignedTo ?? ""}
        onChange={async (e) => {
          setError("");
          try {
            await assign({ tenantId, planId: plan.id, agentUserId: (e.target.value || null) as Id<"userProfiles"> | null });
          } catch (err) {
            setError(errorMessage(err));
          }
        }}
      >
        <option value="">Nobody yet (you review it)</option>
        {agents.map((a) => <option key={a.userId} value={a.userId}>{a.name}</option>)}
      </select>
      {agents.length === 0 ? <span className="hint">No finance agents yet. Invite one on the Staff page with the role &quot;Finance agent&quot;.</span> : null}
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
    </div>
  );
}

/** Approve with the payment plan (the buyer's proposal, which can be changed) or decline. */
function Decide({ tenantId, plan }: { tenantId: Id<"tenants">; plan: Detail }) {
  const decide = useMutation(api.applications.decide);
  const m = (minor: number) => money(minor, plan.currency, plan.exponent);
  const p = plan.proposal;
  const [deposit, setDeposit] = useState(String(p?.depositMinor ?? 0));
  const [count, setCount] = useState(String(p?.instalments ?? 3));
  const [frequency, setFrequency] = useState<Frequency>(p?.frequency ?? "monthly");
  const [first, setFirst] = useState(p && p.firstDueDate > plan.today ? p.firstDueDate : "");
  const [charge, setCharge] = useState(String(plan.standardChargePercent));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const num = (text: string) => Number(text.replace(/,/g, "").trim());
  const shape = { depositMinor: num(deposit), instalments: num(count), frequency, firstDueDate: first };
  const chargePercent = num(charge);
  const preview = useMemo(() => {
    const ok = Number.isInteger(shape.depositMinor) && shape.depositMinor >= 0 && shape.depositMinor < plan.orderTotalMinor && Number.isInteger(shape.instalments) && shape.instalments >= 1 && shape.instalments <= 520 && /^\d{4}-\d{2}-\d{2}$/.test(first) && chargePercent >= 0;
    if (!ok) return null;
    const totalMinor = planTotal(plan.orderTotalMinor, shape.depositMinor, chargePercent);
    return { totalMinor, items: buildSchedule({ ...shape, totalMinor, startDate: plan.today }) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deposit, count, frequency, first, charge, plan.orderTotalMinor, plan.today]);

  async function run(outcome: "approved" | "declined") {
    if (outcome === "declined" && !window.confirm("Decline this application? The application fee is not refunded.")) return;
    setBusy(true);
    setError("");
    try {
      await decide({ tenantId, planId: plan.id, outcome, note: note || undefined, plan: outcome === "approved" ? { shape, chargePercent } : undefined });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel-form">
      <h4>Decision</h4>
      <p className="hint">
        Start from the buyer&apos;s proposal and change it if needed. The deposit is due today; the plan charge is a % of the balance after
        the deposit, added to the total (standard terms: {plan.standardChargePercent}%).
      </p>
      <div className="form-grid-2">
        <div>
          <label htmlFor="d-dep">Deposit ({plan.currency})</label>
          <input id="d-dep" inputMode="numeric" value={deposit} onChange={(e) => setDeposit(e.target.value)} />
        </div>
        <div>
          <label htmlFor="d-n">Number of payments after the deposit</label>
          <input id="d-n" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
        </div>
        <div>
          <label htmlFor="d-f">How often</label>
          <select id="d-f" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
            <option value="monthly">Monthly</option>
            <option value="weekly">Weekly</option>
          </select>
        </div>
        <div>
          <label htmlFor="d-first">First payment</label>
          <input id="d-first" type="date" min={plan.today} value={first} onChange={(e) => setFirst(e.target.value)} />
        </div>
        <div>
          <label htmlFor="d-charge">Plan charge %</label>
          <input id="d-charge" inputMode="decimal" value={charge} onChange={(e) => setCharge(e.target.value)} />
        </div>
      </div>
      {preview ? (
        <>
          <p>
            <strong>Total over the plan: {m(preview.totalMinor)}</strong> (order {m(plan.orderTotalMinor)} + plan charge {m(preview.totalMinor - plan.orderTotalMinor)})
          </p>
          <ul className="order-lines">
            {preview.items.map((i, n) => <li key={n}>{day(i.dueDate)} · {i.kind === "deposit" ? "Deposit" : `Payment ${n + (preview.items[0].kind === "deposit" ? 0 : 1)}`} · {m(i.amountMinor)}</li>)}
          </ul>
        </>
      ) : (
        <p className="muted">Fill in the plan to see the payments.</p>
      )}
      <label htmlFor="d-note">Note to the buyer (optional, shown in their wallet)</label>
      <input id="d-note" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      <div className="record-actions">
        <button type="button" className="button" disabled={busy || !preview} onClick={() => run("approved")}>Approve with this plan</button>
        <button type="button" className="button button-danger-outline" disabled={busy} onClick={() => run("declined")}>Decline</button>
      </div>
    </div>
  );
}

function Application({ tenantId, planId, onClose }: { tenantId: Id<"tenants">; planId: Id<"paymentPlans">; onClose: () => void }) {
  const plan = useQuery(api.applications.get, { tenantId, planId });
  if (!plan) return <p className="muted">Loading the application…</p>;
  const m = (minor: number) => money(minor, plan.currency, plan.exponent);
  const consent = plan.reminderConsent;
  const terms = plan.standardTerms;
  const open = plan.status === "awaiting_payment" || plan.status === "awaiting_decision" || plan.status === "approved";
  return (
    <div className="panel-form pay-plan-detail">
      <div className="shop-cart-head">
        <h3>Order {plan.number} · {plan.customerName}</h3>
        <button type="button" className="shop-cart-close" aria-label="Close" onClick={onClose}>×</button>
      </div>
      <p>
        <span className="pill pill-info">{STATUS_LABEL[plan.status]}</span> {plan.sandbox ? <span className="pill pill-warn">Sandbox</span> : null}
      </p>
      <p>{plan.categoryLabel} · {plan.optionName} · {plan.providerName}{plan.providerContact ? ` (${plan.providerContact})` : ""}</p>
      <p>
        Phone {plan.contact.phone || "—"} · email {plan.contact.email || "—"} · deliver to {plan.deliveryLocation}
      </p>
      <h4>Items ordered</h4>
      <ul className="order-lines">
        {plan.items.map((i, n) => <li key={n}>{i.quantity} × {i.name} ({i.model}) · {m(i.unitPriceMinor * i.quantity)}</li>)}
      </ul>
      <p>
        Order total {m(plan.orderTotalMinor)} · application fee {m(plan.applicationFeeMinor)} {plan.feePaid ? "(paid, non-refundable)" : "(not paid yet)"}
      </p>
      {plan.proposal ? (
        <p>
          <strong>Proposed plan:</strong> {proposalText(plan.proposal, m)}
          {plan.proposedTotalMinor !== null ? ` · total ${m(plan.proposedTotalMinor)} with the standard plan charge` : ""}
        </p>
      ) : null}
      {plan.answers.length ? (
        <>
          <h4>Answers</h4>
          <dl className="pay-answers">
            {plan.answers.map((a) => (
              <div key={a.key}>
                <dt>{a.label}</dt>
                <dd>{a.value === "yes" ? "Yes" : a.value}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : null}
      {consent ? (
        <p>
          <strong>Reminders allowed:</strong> {[consent.call && "calls", consent.sms && "SMS", consent.email && "email", "in the app"].filter(Boolean).join(", ")}
        </p>
      ) : null}
      {terms ? (
        <details>
          <summary>Standard terms accepted (version {terms.version}, {new Date(terms.acceptedAt).toLocaleString()})</summary>
          <p className="hint">
            Grace period {terms.graceDays} days · late fee {m(terms.lateFeeMinor)} per missed payment · cancellation fee {terms.cancellationFeePercent}% of what is owed
            {terms.cancellationFeeFixedMinor ? ` + ${m(terms.cancellationFeeFixedMinor)}` : ""}
          </p>
          <div className="pay-terms">{terms.text}</div>
        </details>
      ) : null}
      <details>
        <summary>Option terms accepted (version {plan.termsVersion})</summary>
        <div className="pay-terms">{plan.termsText}</div>
      </details>
      {plan.admin && open ? <Assign tenantId={tenantId} plan={plan} /> : <p>Finance agent: {plan.assignedToName ?? "nobody yet"}</p>}
      {plan.status === "awaiting_decision" ? <Decide tenantId={tenantId} plan={plan} /> : null}
      {plan.status === "awaiting_payment" ? <p className="muted">The buyer has not paid the application fee yet; it can be decided once they have.</p> : null}
      {plan.decision ? <p>Decision: {plan.decision.outcome}{plan.decision.note ? ` (${plan.decision.note})` : ""}, by {plan.decision.by}, {new Date(plan.decision.at).toLocaleString()}</p> : null}
      {plan.schedule ? (
        <>
          <h4>Payment plan · {m(plan.schedule.totalMinor)} ({plan.schedule.chargePercent}% plan charge)</h4>
          <ul className="record-list">
            {plan.schedule.rows.map((r, n) => (
              <li key={n} className="record-card">
                <span className="record-title">{day(r.dueDate)} · {r.kind === "deposit" ? "Deposit" : "Payment"} · {m(r.amountMinor)}</span>
                <span className="record-meta">
                  <span className={r.state === "missed" ? "pill pill-bad" : r.state === "paid" ? "pill pill-ok" : "pill pill-info"}>{STATE_LABEL[r.state]}</span>
                  {r.paidMinor > 0 && r.paidMinor < r.amountMinor ? ` · ${m(r.paidMinor)} paid` : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {plan.payments.length ? (
        <>
          <h4>Payments</h4>
          <ul className="record-list">
            {plan.payments.map((p) => (
              <li key={p.reference} className="record-card">
                <span className="record-title">{p.kind === "refund" ? "Reversed" : p.purpose === "instalment" ? "Plan payment" : "Application fee"} · {m(p.amountMinor)} · {p.status}</span>
                <span className="record-meta">{p.reference} · {new Date(p.at).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** Approved plans with a payment due soon, due now or missed: who to remind, and how they agreed. */
function DueList({ tenantId }: { tenantId: Id<"tenants"> }) {
  const rows = useQuery(api.applications.dueList, { tenantId });
  if (!rows) return <p className="muted">Loading…</p>;
  if (rows.length === 0) return <p className="muted">Nothing due in the next 3 days, and nothing missed.</p>;
  return (
    <ul className="record-list">
      {rows.map((r) => {
        const m = (minor: number) => money(minor, r.currency, r.exponent);
        return (
          <li key={r.id} className="record-card">
            <div>
              <span className="record-title">
                {r.customerName} · order {r.number} {r.missedCount ? <span className="pill pill-bad">{r.missedCount} missed</span> : null}
              </span>
              <span className="record-meta">
                {r.dueNowMinor ? `${m(r.dueNowMinor)} due now` : `${m(r.next.amountMinor)} due ${day(r.next.dueDate)}`} · {r.optionName}
                {r.assignedToName ? ` · ${r.assignedToName}` : ""}
              </span>
              <span className="record-meta">
                Reminders allowed: {[r.consent.call && "calls", r.consent.sms && "SMS", r.consent.email && "email", "in the app"].filter(Boolean).join(", ")}
              </span>
            </div>
            <div className="record-actions">
              {r.consent.call && r.contact.phone ? <a className="button button-small button-secondary" href={`tel:${r.contact.phone}`}>Call</a> : null}
              {r.consent.sms && r.contact.phone ? <a className="button button-small button-secondary" href={`sms:${r.contact.phone}`}>SMS</a> : null}
              {r.consent.email && r.contact.email ? <a className="button button-small button-secondary" href={`mailto:${r.contact.email}`}>Email</a> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Applications({ tenantId }: { tenantId: Id<"tenants"> }) {
  const [tab, setTab] = useState<"open" | "all" | "due">("open");
  const list = useQuery(api.applications.list, tab === "due" ? "skip" : { tenantId, show: tab });
  const [open, setOpen] = useState<Id<"paymentPlans"> | null>(null);
  // Opened from a link (?plan=…).
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("plan");
    if (id) setOpen(id as Id<"paymentPlans">);
  }, []);
  return (
    <section className="workspace-section">
      <p className="hint">
        {list?.admin === false
          ? "The payment-plan applications the super admin gave you. Read each one, then approve it with its payment plan (the buyer's proposal, changed if needed) or decline it. The application fee is never refunded."
          : "Applications for Pay in instalments, Pay as you use and Save up for it with an outside financier. Once the buyer has paid the application fee, give each one to a finance agent, who approves it with the payment plan or declines it. Approved plans appear in the buyer's wallet, where they pay each payment through Pesapal."}
      </p>
      <div className="record-actions">
        <button type="button" className={tab === "open" ? "chip chip-on" : "chip"} onClick={() => setTab("open")}>Open</button>
        <button type="button" className={tab === "all" ? "chip chip-on" : "chip"} onClick={() => setTab("all")}>All</button>
        <button type="button" className={tab === "due" ? "chip chip-on" : "chip"} onClick={() => setTab("due")}>Due and missed</button>
      </div>
      {open ? <Application tenantId={tenantId} planId={open} onClose={() => setOpen(null)} /> : null}
      {tab === "due" ? (
        <DueList tenantId={tenantId} />
      ) : !list ? (
        <p className="muted">Loading applications…</p>
      ) : list.rows.length === 0 ? (
        <p className="muted">No applications {tab === "open" ? "open" : "yet"}.</p>
      ) : (
        <ul className="record-list">
          {list.rows.map((r) => {
            const m = (minor: number) => money(minor, r.currency, r.exponent);
            return (
              <li key={r.id} className="record-card">
                <div>
                  <span className="record-title">
                    Order {r.number} · {r.customerName} <span className="pill pill-info">{STATUS_LABEL[r.status]}</span> {r.sandbox ? <span className="pill pill-warn">Sandbox</span> : null}
                    {r.onPlan?.missedCount ? <span className="pill pill-bad">{r.onPlan.missedCount} missed</span> : null}
                  </span>
                  <span className="record-meta">
                    {r.categoryLabel} · {r.providerName} · order {m(r.orderTotalMinor)}
                    {r.proposal ? ` · proposed: ${proposalText(r.proposal, m)}` : ""}
                    {r.onPlan ? ` · ${m(r.onPlan.paidMinor)} of ${m(r.onPlan.totalMinor)} paid` : ""}
                  </span>
                  <span className="record-meta">{r.assignedToName ? `Finance agent: ${r.assignedToName}` : "Not given to a finance agent yet"} · {new Date(r.createdAt).toLocaleString()}</span>
                </div>
                <button type="button" className="button button-small button-secondary" onClick={() => setOpen(r.id)}>Open</button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default function ApplicationsPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Applications" allowedRoles={["super_admin", "finance_agent"]}>
        {(company) => <Applications tenantId={company.tenantId} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
