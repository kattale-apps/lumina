"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";

type Status = "open" | "in_progress" | "resolved";
const STATUS_LABEL: Record<Status, string> = { open: "Open", in_progress: "Being handled", resolved: "Resolved" };

function IssueRow({ tenantId, issue }: {
  tenantId: Id<"tenants">;
  issue: NonNullable<ReturnType<typeof useQuery<typeof api.support.listIssues>>>[number];
}) {
  const setStatus = useMutation(api.support.setIssueStatus);
  const [note, setNote] = useState(issue.staffNote ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function change(status: Status) {
    setBusy(true);
    setMessage(null);
    try {
      await setStatus({ tenantId, issueId: issue.id, status, note });
      setMessage({ ok: true, text: `Marked ${STATUS_LABEL[status].toLowerCase()}. The customer sees this and your note.` });
    } catch (e) {
      setMessage({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <li>
      <div className="record-card">
        <div>
          <span className="record-title">
            {issue.brand} {issue.productName}{" "}
            <span className={issue.status === "resolved" ? "pill pill-info" : "pill pill-warn"}>{STATUS_LABEL[issue.status]}</span>
          </span>
          <span className="record-meta">
            Ref {issue.reference} · order {issue.orderReference} · {new Date(issue.createdAt).toLocaleString()}
          </span>
          <span className="record-meta">
            {issue.customer.name}
            {issue.customer.phone ? <> · <a href={`tel:${issue.customer.phone}`}>{issue.customer.phone}</a></> : null}
            {issue.sentTo ? ` · sent on WhatsApp to ${issue.sentTo.name}` : ""}
          </span>
          <p className="issue-text">{issue.description}</p>
          <label className="field-label" htmlFor={`note-${issue.id}`}>Note for the customer (optional)</label>
          <input id={`note-${issue.id}`} type="text" maxLength={500} value={note} placeholder="e.g. A technician visits on Tuesday" onChange={(e) => setNote(e.target.value)} />
          {message ? <p className={message.ok ? "form-success" : "auth-message"} role="status">{message.text}</p> : null}
        </div>
        <div className="record-actions">
          {(["in_progress", "resolved", "open"] as Status[]).filter((s) => s !== issue.status).map((s) => (
            <button key={s} type="button" className={`button button-small${s === "resolved" ? "" : " button-secondary"}`} disabled={busy} onClick={() => change(s)}>
              {s === "in_progress" ? "Handling it" : s === "resolved" ? "Resolved" : "Reopen"}
            </button>
          ))}
          {issue.customer.phone ? (
            <a className="button button-small button-secondary" href={`https://wa.me/${issue.customer.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">WhatsApp customer</a>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function Issues({ tenantId }: { tenantId: Id<"tenants"> }) {
  const issues = useQuery(api.support.listIssues, { tenantId });
  const [showResolved, setShowResolved] = useState(false);
  if (!issues) return <p className="muted">Loading…</p>;
  const shown = issues.filter((i) => showResolved || i.status !== "resolved");
  return (
    <section className="workspace-section">
      <h2>Customers&apos; product problems</h2>
      <p className="hint">
        Problems customers reported from &quot;My orders&quot; for your brands. Each one was also sent on WhatsApp to the
        brand&apos;s technician (or customer care). Update it here so the customer can see where it stands.
      </p>
      <label>
        <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> Show resolved too
      </label>
      {shown.length === 0 ? <p className="muted">No problems to look at.</p> : null}
      <ul className="record-list">
        {shown.map((issue) => <IssueRow key={issue.id} tenantId={tenantId} issue={issue} />)}
      </ul>
    </section>
  );
}

export default function IssuesPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Product problems" allowedRoles={["super_admin", "brand_manager", "sales_manager", "sales_agent", "technician"]}>
        {(company) => <Issues tenantId={company.tenantId} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
