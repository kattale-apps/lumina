"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../../workspace";
import { CATEGORY_LOOK, STATUS_LABEL, categoryStyle, money } from "../shared";

function PlanDetail({ tenantId, planId }: { tenantId: Id<"tenants">; planId: Id<"paymentPlans"> }) {
  const plan = useQuery(api.payments.adminPlan, { tenantId, planId });
  const decide = useMutation(api.payments.decideApplication);
  const cancel = useMutation(api.payments.cancelPlan);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  if (plan === undefined) return <p className="muted">Loading the plan…</p>;
  const m = (minor: number) => money(minor, plan.currency, plan.exponent);
  async function run(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  const look = CATEGORY_LOOK[plan.category];
  return (
    <div className="pay-editor" style={categoryStyle(plan.category)}>
      <div className="pay-editor-head">
        <span className="pay-cat-badge">{look.n}</span>
        <div>
          <p className="pay-editor-cat">{plan.categoryLabel}</p>
          <h2>Order {plan.order?.number}</h2>
        </div>
        <div className="pay-editor-state">
          <span className="pill pill-info">{STATUS_LABEL[plan.status]}</span> {plan.mode === "sandbox" ? <span className="pill pill-warn">Sandbox</span> : null}
        </div>
      </div>

      <fieldset className="pay-step-box">
        <legend>Order and buyer</legend>
        <p>{plan.optionName}{plan.providerName ? ` · ${plan.providerName}` : ""}{plan.providerContact ? ` · applications to ${plan.providerContact}` : ""}</p>
        {plan.order ? (
          <>
            <p>{plan.order.customerName} · {plan.order.customerPhone} · deliver to {plan.order.deliveryLocation}</p>
            <ul className="order-lines">
              {plan.order.items.map((i, n) => <li key={n}>{i.quantity} × {i.name} ({i.model}) · {m(i.unitPriceMinor * i.quantity)}</li>)}
            </ul>
          </>
        ) : null}
        <p>Order {m(plan.orderTotalMinor)} · fee {m(plan.feeMinor)}{plan.contributionMinor ? ` · Academy contribution ${m(plan.contributionMinor)} (non-refundable)` : ""}{plan.applicationFeeMinor !== undefined ? ` · application fee ${m(plan.applicationFeeMinor)} (non-refundable)` : ""} · to pay {m(plan.amountMinor)} · paid {m(plan.paidMinor)}</p>
      </fieldset>

      {plan.answers.length ? (
        <fieldset className="pay-step-box">
          <legend>Answers</legend>
          <dl className="pay-answers">
            {plan.answers.map((a) => (
              <div key={a.key}>
                <dt>{a.label}</dt>
                <dd>{a.value === "yes" ? "Yes" : a.value}</dd>
              </div>
            ))}
          </dl>
        </fieldset>
      ) : null}

      <fieldset className="pay-step-box">
        <legend>Money in and out</legend>
        {plan.ledger.length === 0 ? <p className="muted">No money in or out yet.</p> : null}
        <ul className="record-list">
          {plan.ledger.map((row) => (
            <li key={row._id} className="record-card">
              <span className="record-title">{row.kind} · {m(row.amountMinor)} · {row.status}</span>
              <span className="record-meta">{row.reference}{row.providerReference ? ` · provider ${row.providerReference}` : ""} · {new Date(row.settledAt ?? row.createdAt).toLocaleString()}{row.note ? ` · ${row.note}` : ""}</span>
            </li>
          ))}
        </ul>
        <details>
          <summary>Terms accepted (version {plan.termsVersion}, {new Date(plan.termsAcceptedAt).toLocaleString()})</summary>
          <div className="pay-terms">{plan.termsText}</div>
        </details>
      </fieldset>

      {plan.decision ? <p>Financier decision: {plan.decision.outcome}{plan.decision.note ? ` (${plan.decision.note})` : ""}, recorded by {plan.decision.by}, {new Date(plan.decision.at).toLocaleString()}</p> : null}
      {plan.applicationFeeMinor !== undefined && (plan.status === "awaiting_decision" || plan.status === "approved") ? (
        <p className="hint">
          This is an application: give it to a finance agent, approve it with its payment plan, or decline it on the{" "}
          <Link href="/dashboard/applications">Applications</Link> page.
        </p>
      ) : null}

      {plan.status !== "paid" && plan.status !== "cancelled" ? (
        <fieldset className="pay-step-box">
          <legend>Actions</legend>
          <label htmlFor="pd-note">Note (optional)</label>
          <input id="pd-note" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          {error ? <p className="auth-message" role="alert">{error}</p> : null}
          <div className="record-actions">
            {plan.status === "awaiting_decision" && plan.applicationFeeMinor === undefined ? (
              <>
                <button type="button" className="button button-small" onClick={() => run(() => decide({ tenantId, planId, outcome: "approved", note: note || undefined }))}>Financier approved</button>
                <button type="button" className="button button-small button-danger-outline" onClick={() => run(() => decide({ tenantId, planId, outcome: "declined", note: note || undefined }))}>Financier declined</button>
              </>
            ) : null}
            <button
              type="button"
              className="button button-small button-danger-outline"
              onClick={() => { if (window.confirm("Cancel this payment plan? Payments already received stay on its ledger.")) void run(() => cancel({ tenantId, planId, note: note || undefined })); }}
            >
              Cancel plan
            </button>
          </div>
        </fieldset>
      ) : null}
    </div>
  );
}

function PlanScreen({ tenantId }: { tenantId: Id<"tenants"> }) {
  const id = useSearchParams().get("id");
  useEffect(() => window.scrollTo(0, 0), [id]);
  return (
    <>
      <p className="pay-crumbs"><Link className="back-link" href="/dashboard/payments?tab=plans">← Payment plans</Link></p>
      {id ? <PlanDetail tenantId={tenantId} planId={id as Id<"paymentPlans">} /> : <p className="muted">No payment plan chosen.</p>}
    </>
  );
}

export default function PaymentPlanPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Payment plan" allowedRoles={["super_admin"]}>
        {(company) => (
          <Suspense fallback={<p className="muted">Loading…</p>}>
            <PlanScreen tenantId={company.tenantId} />
          </Suspense>
        )}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
