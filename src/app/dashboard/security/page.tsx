"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, errorMessage, ROLE_LABELS } from "../workspace";

const day = (at: number) => new Date(at).toLocaleDateString("en-GB", { dateStyle: "medium" });

function Check({ ok, title, children }: { ok: boolean; title: string; children: ReactNode }) {
  return (
    <section className="record-card security-check">
      <div>
        <span className="record-title">
          {title} <span className={ok ? "pill pill-ok" : "pill pill-warn"}>{ok ? "OK" : "Look at this"}</span>
        </span>
        {children}
      </div>
    </section>
  );
}

function Review({ tenantId }: { tenantId: Id<"tenants"> }) {
  const data = useQuery(api.securityReview.current, { tenantId });
  const complete = useMutation(api.securityReview.complete);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  if (!data) return <p className="muted">Gathering the figures…</p>;

  async function done() {
    setBusy(true);
    setNotice(null);
    try {
      await complete({ tenantId, notes: notes.trim() || undefined });
      setNotes("");
      setNotice({ ok: true, text: "Review recorded in the activity log. The next one is due in 90 days." });
    } catch (e) {
      setNotice({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="hint">
        Every 3 months, go through these checks, fix what needs fixing on{" "}
        <Link href="/dashboard/staff">Staff &amp; roles</Link>, then press <strong>Review done</strong>. The review is
        recorded with today&apos;s figures, as evidence for the data protection policy and the PDPO.
      </p>
      <p className={data.overdue ? "auth-message" : "form-success"} role="status">
        {data.last
          ? `Last review ${day(data.last.at)} by ${data.last.by}. ${data.overdue ? "The next one is overdue." : `Next due ${day(data.dueAt!)}.`}`
          : "No review has been recorded yet."}
      </p>

      <div className="record-list">
        <Check ok={data.inactive.length === 0} title={`Staff not active in ${data.inactiveDays} days (${data.inactive.length} of ${data.staffCount})`}>
          <span className="record-meta">Remove the role of anyone who has left or no longer needs access.</span>
          <ul>
            {data.inactive.map((s) => (
              <li key={s.userId}>{s.name} · {ROLE_LABELS[s.role] ?? s.role} · {s.lastActive ? `last active ${day(s.lastActive)}` : "no activity recorded"}</li>
            ))}
          </ul>
        </Check>

        <Check ok={data.superAdmins.length <= 2} title={`Super admins (${data.superAdmins.length})`}>
          <span className="record-meta">Super admins see everything. Keep this to the owners.</span>
          <ul>{data.superAdmins.map((s) => <li key={s.userId}>{s.name}</li>)}</ul>
        </Check>

        <Check ok={data.contacts.alerts === 0 && data.contacts.blocks === 0} title="Customer contacts opened in the last 90 days">
          <span className="record-meta">
            {data.contacts.opened} opening(s), {data.contacts.alerts} alert(s), {data.contacts.blocks} block(s).{" "}
            <Link href="/dashboard/activity">Details in the activity log</Link>
          </span>
          {data.contacts.topOpeners.length ? (
            <ul>{data.contacts.topOpeners.map((p) => <li key={p.name}>{p.name}: {p.count}</li>)}</ul>
          ) : null}
        </Check>

        <Check ok={data.untrained.length === 0} title={`Staff without data protection training (${data.untrained.length})`}>
          <span className="record-meta">Each must pass Academy module 5, Protecting customer data.</span>
          <ul>{data.untrained.map((s) => <li key={s.userId}>{s.name} · {ROLE_LABELS[s.role] ?? s.role}</li>)}</ul>
        </Check>

        <Check ok={data.retention.ok} title="Automatic deletions">
          <span className="record-meta">
            {data.retention.ok
              ? "Unconfirmed sign-ups and old visitor activity are being deleted on time."
              : `${data.retention.staleSignUps} unconfirmed sign-up(s) and ${data.retention.staleVisits} old visitor record(s) are past their deletion time. Tell the technical lead.`}
          </span>
        </Check>

        <Check ok={false} title="Also check by hand">
          <ul>
            <li>Convex backups are turned on and the latest one is recent.</li>
            <li>The latest quarterly technical check report has no open problems.</li>
            <li>Data requests and complaints received this quarter were answered within 30 days.</li>
            <li>Any breach this quarter was reported and its review done.</li>
          </ul>
        </Check>
      </div>

      <label htmlFor="review-notes">Notes (what you changed or found)</label>
      <textarea id="review-notes" rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Removed access for 2 agents who left; backups checked." />
      {notice ? <p className={notice.ok ? "form-success" : "auth-message"} role="status">{notice.text}</p> : null}
      <button type="button" className="button" disabled={busy} onClick={() => void done()}>{busy ? "Recording…" : "Review done"}</button>
    </>
  );
}

export default function SecurityReviewPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Security review" allowedRoles={["super_admin"]}>
        {(company) => <Review tenantId={company.tenantId} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
