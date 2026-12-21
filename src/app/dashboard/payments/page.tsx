"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";
import { takesApplicationFee } from "../../../../convex/lib/paymentConnectors";
import { CATEGORY_LOOK, OptionSwitch, STATUS_LABEL, categoryStyle, feeText, money, optionState } from "./shared";

const TABS = [
  { key: "options", label: "Payment options" },
  { key: "terms", label: "Standard terms" },
  { key: "withdrawals", label: "Withdrawals" },
  { key: "plans", label: "Payment plans" },
  { key: "academy", label: "Academy fund" }
] as const;
type Tab = (typeof TABS)[number]["key"];

/** The five checkout buttons at a glance, then each button's options in its own colour. */
function Options({ tenantId }: { tenantId: Id<"tenants"> }) {
  const admin = useQuery(api.payments.adminOptions, { tenantId });
  const saved = useSearchParams().get("saved");
  const [error, setError] = useState("");
  const scrolled = useRef(false);

  // Back from an option's page: bring the option just saved (or its button) into view.
  useEffect(() => {
    if (!admin || scrolled.current) return;
    scrolled.current = true;
    const target = (saved && document.getElementById(`opt-${saved}`)) || (window.location.hash && document.getElementById(window.location.hash.slice(1)));
    if (target) target.scrollIntoView({ block: saved ? "center" : "start" });
  }, [admin, saved]);

  if (!admin) return <p className="muted">Loading payment options…</p>;
  const connectorName = (key: string) => admin.connectors.find((c) => c.key === key)?.name ?? key;

  return (
    <>
      <p className="hint">
        Checkout shows these five buttons. Options switched <strong>On</strong> can be chosen by buyers; options marked &quot;Coming soon&quot; show greyed
        out under their button. With nothing switched on at all, there is no payment step: the order is placed and staff confirm it.
      </p>

      <div className="pay-overview">
        {admin.categories.map((c) => {
          const rows = admin.options.filter((o) => o.category === c.key);
          const live = rows.filter((o) => o.live).length;
          const soon = rows.filter((o) => !o.live && o.comingSoon).length;
          return (
            <a key={c.key} href={`#cat-${c.key}`} className={live ? "pay-tile pay-tile-live" : "pay-tile"} style={categoryStyle(c.key)}>
              <span className="pay-cat-badge">{CATEGORY_LOOK[c.key].n}</span>
              <span className="pay-tile-name">{c.label}</span>
              <span className="pay-tile-status">
                {live ? `● ${live} on at checkout` : "Nothing on"}
                {soon ? ` · ${soon} coming soon` : ""}
              </span>
            </a>
          );
        })}
      </div>

      {error ? <p className="auth-message" role="alert">{error}</p> : null}

      {admin.categories.map((c) => {
        const rows = admin.options.filter((o) => o.category === c.key);
        const look = CATEGORY_LOOK[c.key];
        return (
          <section key={c.key} id={`cat-${c.key}`} className="pay-cat-block" style={categoryStyle(c.key)}>
            <header className="pay-cat-head">
              <span className="pay-cat-badge">{look.n}</span>
              <div>
                <h3>{c.label}</h3>
                <p className="hint">{look.about}</p>
              </div>
              <Link className="button button-small button-secondary" href={`/dashboard/payments/option?category=${c.key}`}>+ Add an option</Link>
            </header>
            {rows.length === 0 ? <p className="muted pay-cat-empty">No options yet.</p> : null}
            <ul className="pay-opt-list">
              {rows.map((o) => {
                const state = optionState(o);
                return (
                  <li key={o._id} id={`opt-${o._id}`} className={`pay-opt pay-opt-${state.key}${saved === o._id ? " pay-opt-saved" : ""}`}>
                    <div className="pay-opt-main">
                      <span className="pay-opt-top">
                        <span className={`pay-state pay-state-${state.key}`}>{state.label}</span>
                        {o.mode === "sandbox" ? <span className="pill pill-info">Sandbox</span> : <span className="pill pill-warn">Live money</span>}
                        {saved === o._id ? <span className="pill pill-ok">Saved</span> : null}
                      </span>
                      <span className="pay-opt-name">{o.name}</span>
                      <span className="record-meta">
                        {connectorName(o.connector)}{o.providerName ? ` · ${o.providerName}` : ""} · {o.accountsOnly ? "signed-in buyers only" : "guests too"}
                      </span>
                      <span className="record-meta">
                        {takesApplicationFee(o) ? `Application fee ${feeText(o, admin.currency, admin.exponent)} · ` : ""}terms version {o.termsVersion} · {o.questions.length} question{o.questions.length === 1 ? "" : "s"}
                      </span>
                      {state.key === "blocked" ? <span className="hint">Buyers cannot see it yet: its provider is not ready (for Pesapal, the keys for this mode are not set).</span> : null}
                    </div>
                    <div className="pay-opt-actions">
                      <Link className="button button-small button-secondary" href={`/dashboard/payments/option?id=${o._id}`}>Change</Link>
                      <OptionSwitch tenantId={tenantId} option={o} onError={setError} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}

function Plans({ tenantId }: { tenantId: Id<"tenants"> }) {
  const [show, setShow] = useState<"open" | "all">("open");
  const plans = useQuery(api.payments.adminPlans, { tenantId, show });
  return (
    <>
      <div className="record-actions">
        <button type="button" className={show === "open" ? "chip chip-on" : "chip"} onClick={() => setShow("open")}>Open</button>
        <button type="button" className={show === "all" ? "chip chip-on" : "chip"} onClick={() => setShow("all")}>All</button>
      </div>
      {!plans ? <p className="muted">Loading plans…</p> : plans.length === 0 ? <p className="muted">No payment plans {show === "open" ? "open" : "yet"}.</p> : null}
      <ul className="record-list pay-plan-list">
        {(plans ?? []).map((p) => (
          <li key={p.id} className="record-card pay-plan-row" style={categoryStyle(p.category)}>
            <div>
              <span className="record-title">
                Order {p.number} · {p.customerName} <span className="pill pill-info">{STATUS_LABEL[p.status]}</span> {p.sandbox ? <span className="pill pill-warn">Sandbox</span> : null}
              </span>
              <span className="record-meta">
                <strong className="pay-cat-text">{p.categoryLabel}</strong> · {p.optionName} · {money(p.paidMinor, p.currency, p.exponent)} of {money(p.amountMinor, p.currency, p.exponent)} paid{p.contributionMinor ? ` (incl. Academy contribution ${money(p.contributionMinor, p.currency, p.exponent)})` : ""}{p.applicationFeeMinor !== null ? ` (application fee, non-refundable)` : ""} · {new Date(p.createdAt).toLocaleString()}
              </span>
            </div>
            <Link className="button button-small button-secondary" href={`/dashboard/payments/plan?id=${p.id}`}>Open</Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/** The Solar Switch App Academy fund: contributions from Checkout with Kattale, never refunded. */
function AcademyFund({ tenantId }: { tenantId: Id<"tenants"> }) {
  const fund = useQuery(api.payments.academyFund, { tenantId });
  if (!fund) return <p className="muted">Loading the fund…</p>;
  const m = (minor: number) => money(minor, fund.currency, fund.exponent);
  return (
    <>
      <p className="hint">
        Contributions made with Checkout with Kattale, credited in full once the payment is confirmed. They are non-refundable; only a
        payment the provider reverses (a chargeback) takes one out, as its own line.
      </p>
      <p className="stat-value">{m(fund.balanceMinor)}</p>
      <p className="muted">{fund.contributions} contribution{fund.contributions === 1 ? "" : "s"}</p>
      {fund.entries.length === 0 ? <p className="muted">No contributions yet.</p> : null}
      <ul className="record-list">
        {fund.entries.map((e) => (
          <li key={e.id} className="record-card">
            <span className="record-title">
              {e.kind === "contribution" ? "Contribution" : "Reversed by the provider"} · {money(e.amountMinor, e.currency, fund.exponent)}
            </span>
            <span className="record-meta">Order {e.orderNumber} · {e.contributorName} · {e.reference} · {new Date(e.at).toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** The tabs across the top; counts show what needs attention. */
function TabBar({ tenantId, tab }: { tenantId: Id<"tenants">; tab: Tab }) {
  const admin = useQuery(api.payments.adminOptions, { tenantId });
  const withdrawals = useQuery(api.savings.adminWithdrawals, { tenantId });
  const count: Partial<Record<Tab, number>> = {
    options: admin?.options.filter((o) => o.live).length,
    withdrawals: withdrawals?.filter((w) => w.status === "pending").length
  };
  return (
    <nav className="pay-tabs" aria-label="Payments sections">
      {TABS.map((t) => (
        <Link key={t.key} href={`/dashboard/payments?tab=${t.key}`} scroll={false} aria-current={tab === t.key ? "page" : undefined} className={tab === t.key ? "pay-tab pay-tab-on" : "pay-tab"}>
          {t.label}
          {count[t.key] ? <span className={t.key === "withdrawals" ? "pay-tab-count pay-tab-count-due" : "pay-tab-count"}>{t.key === "options" ? `${count[t.key]} on` : count[t.key]}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

function PaymentsHub({ tenantId }: { tenantId: Id<"tenants"> }) {
  const asked = useSearchParams().get("tab");
  const tab: Tab = TABS.some((t) => t.key === asked) ? (asked as Tab) : "options";
  return (
    <>
      <TabBar tenantId={tenantId} tab={tab} />
      <section className="workspace-section pay-tab-body">
        {tab === "options" ? <Options tenantId={tenantId} /> : null}
        {tab === "terms" ? <StandardTermsEditor tenantId={tenantId} /> : null}
        {tab === "withdrawals" ? <Withdrawals tenantId={tenantId} /> : null}
        {tab === "plans" ? <Plans tenantId={tenantId} /> : null}
        {tab === "academy" ? <AcademyFund tenantId={tenantId} /> : null}
      </section>
    </>
  );
}

export default function PaymentsPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Payments" allowedRoles={["super_admin"]}>
        {(company) => (
          <Suspense fallback={<p className="muted">Loading…</p>}>
            <PaymentsHub tenantId={company.tenantId} />
          </Suspense>
        )}
      </CompanyPage>
    </ConfiguredOnly>
  );
}

type TermsDraft = { text: string; graceDays: string; lateFee: string; cancelPercent: string; cancelFixed: string; instalmentsCharge: string; paygCharge: string };

/**
 * The standard terms every application (instalments, pay as you use, save up for it with an
 * outside financier) is made under, on top of each option's own terms: the plan charge %,
 * reminders, missed payments and cancelling. Buyers accept them at checkout; each save is a new
 * version, and plans keep the version accepted.
 */
function StandardTermsEditor({ tenantId }: { tenantId: Id<"tenants"> }) {
  const current = useQuery(api.applications.standardTerms, { tenantId });
  const save = useMutation(api.applications.saveStandardTerms);
  const [draft, setDraft] = useState<TermsDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (current && draft === null) {
      setDraft({
        text: current.text,
        graceDays: String(current.graceDays),
        lateFee: String(current.lateFeeMinor),
        cancelPercent: String(current.cancellationFeePercent),
        cancelFixed: String(current.cancellationFeeFixedMinor),
        instalmentsCharge: String(current.instalmentsChargePercent),
        paygCharge: String(current.paygChargePercent)
      });
    }
  }, [current, draft]);

  if (!current || !draft) return null;
  const set = (key: keyof TermsDraft) => (e: { target: { value: string } }) => setDraft({ ...draft, [key]: e.target.value });
  const num = (text: string) => Number(text.replace(/,/g, "").trim() || "0");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const saved = await save({
        tenantId,
        text: draft.text,
        graceDays: num(draft.graceDays),
        lateFeeMinor: num(draft.lateFee),
        cancellationFeePercent: num(draft.cancelPercent),
        cancellationFeeFixedMinor: num(draft.cancelFixed),
        instalmentsChargePercent: num(draft.instalmentsCharge),
        paygChargePercent: num(draft.paygCharge)
      });
      setMessage(saved.version === current!.version ? "No changes to save." : `Saved as version ${saved.version}. New applications accept this version.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h2 className="pay-tab-title">Standard terms for payment plans</h2>
      <p className="hint">
        Every application (Pay in instalments, Pay as you use, and Save up for it with an outside financier) is made under these terms as well
        as the option&apos;s own. Buyers accept them at checkout and choose how they may be reminded (calls, SMS, email; in the app always).
        Now: version {current.version}. Saving a change makes a new version; plans already made keep the version their buyer accepted.
      </p>
      <form className="panel-form" onSubmit={submit}>
        <p className="pay-subhead">Plan charge (added to the plan&apos;s total)</p>
        <p className="hint">
          A % of the balance paid over time (the order total less the deposit). It is the starting point: the finance agent (or you) can set
          the final % on each application when approving it. Save up for it has none.
        </p>
        <div className="form-grid-2">
          <div>
            <label htmlFor="st-ic">Pay in instalments: plan charge %</label>
            <input id="st-ic" inputMode="decimal" value={draft.instalmentsCharge} onChange={set("instalmentsCharge")} />
          </div>
          <div>
            <label htmlFor="st-pc">Pay as you use: plan charge %</label>
            <input id="st-pc" inputMode="decimal" value={draft.paygCharge} onChange={set("paygCharge")} />
          </div>
        </div>
        <p className="pay-subhead">Missed payments and cancelling</p>
        <div className="form-grid-2">
          <div>
            <label htmlFor="st-grace">Grace period (days after a due date)</label>
            <input id="st-grace" inputMode="numeric" value={draft.graceDays} onChange={set("graceDays")} />
          </div>
          <div>
            <label htmlFor="st-late">Late fee per missed payment ({current.currency})</label>
            <input id="st-late" inputMode="numeric" value={draft.lateFee} onChange={set("lateFee")} />
          </div>
          <div>
            <label htmlFor="st-cp">Cancellation fee (% of what is still owed)</label>
            <input id="st-cp" inputMode="decimal" value={draft.cancelPercent} onChange={set("cancelPercent")} />
          </div>
          <div>
            <label htmlFor="st-cf">Cancellation fee (fixed, {current.currency})</label>
            <input id="st-cf" inputMode="numeric" value={draft.cancelFixed} onChange={set("cancelFixed")} />
          </div>
        </div>
        <label htmlFor="st-text">The terms (shown in full at checkout and in the buyer&apos;s wallet)</label>
        <textarea id="st-text" rows={12} maxLength={20000} value={draft.text} onChange={set("text")} />
        <p className="hint">The late fee is shown to buyers in their terms and wallet; it is not yet charged automatically.</p>
        {error ? <p className="auth-message" role="alert">{error}</p> : null}
        {message ? <p className="form-success" role="status">{message}</p> : null}
        <div className="record-actions">
          <button type="submit" className="button" disabled={busy}>{busy ? "Saving…" : "Save the standard terms"}</button>
        </div>
      </form>
    </div>
  );
}

/** Save in app: withdrawals customers asked for (free of charge), to pay out by mobile money. */
function Withdrawals({ tenantId }: { tenantId: Id<"tenants"> }) {
  const rows = useQuery(api.savings.adminWithdrawals, { tenantId });
  const settle = useMutation(api.savings.settleWithdrawal);
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  if (!rows) return null;
  const waiting = rows.filter((r) => r.status === "pending");
  async function run(id: Id<"paymentLedger"> | Id<"walletLedger">, outcome: "paid" | "not_paid") {
    setError("");
    try {
      if (outcome === "not_paid" && !window.confirm("Mark this withdrawal as not paid out? The money stays in the customer's savings.")) return;
      await settle({ tenantId, ledgerId: id, outcome, reference: refs[id] || undefined });
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <div>
      <h2 className="pay-tab-title">Save in app: withdrawals</h2>
      <p className="hint">
        Customers can withdraw their savings at any time, free of charge. Send the amount to the number shown by mobile money, then enter
        the transaction reference. &quot;Not paid&quot; puts the money back in their savings.
      </p>
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      {waiting.length === 0 ? <p className="muted">No withdrawals waiting.</p> : null}
      <ul className="record-list">
        {rows.map((r) => (
          <li key={r.id} className="record-card">
            <div>
              <span className="record-title">
                {money(r.amountMinor, r.currency, r.exponent)} to {r.payoutTo} · {r.customerName} <span className={r.status === "pending" ? "pill pill-warn" : r.status === "succeeded" ? "pill pill-ok" : "pill pill-muted"}>{r.status === "pending" ? "To pay out" : r.status === "succeeded" ? "Paid out" : "Not paid"}</span>{" "}
                {r.sandbox ? <span className="pill pill-warn">Sandbox</span> : null}
              </span>
              <span className="record-meta">
                {r.number ? `Order ${r.number}` : "Wallet"} · {r.reference} · asked {new Date(r.createdAt).toLocaleString()}
                {r.providerReference ? ` · ref ${r.providerReference}` : ""}
                {r.note && r.status !== "pending" ? ` · ${r.note}` : ""}
              </span>
            </div>
            {r.status === "pending" ? (
              <div className="record-actions">
                <input aria-label="Mobile money reference" placeholder="MoMo reference" maxLength={100} value={refs[r.id] ?? ""} onChange={(e) => setRefs({ ...refs, [r.id]: e.target.value })} />
                <button type="button" className="button button-small" onClick={() => run(r.id, "paid")}>Paid out</button>
                <button type="button" className="button button-small button-danger-outline" onClick={() => run(r.id, "not_paid")}>Not paid</button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
