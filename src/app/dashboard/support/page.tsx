"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";
import { LogoLoader } from "@/components/LogoLoader";

type Row = { name: string; number: string; userId: string; active: boolean };

/**
 * A brand team's technician WhatsApp numbers. Customers' problems with the team's brands go to each
 * active number in turn. A brand manager's new or changed numbers wait for the super admin to
 * activate them; the super admin can tick Active while editing.
 */
function SupportNumbers({ tenantId, ownerUserId }: { tenantId: Id<"tenants">; ownerUserId?: Id<"userProfiles"> }) {
  const support = useQuery(api.support.getSupport, { tenantId, ownerUserId });
  const save = useMutation(api.support.setSupport);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (support && rows === null) {
      setRows(support.numbers.map((n) => ({ name: n.name, number: `+${n.number}`, userId: n.userId ?? "", active: n.active })));
    }
  }, [support, rows]);

  if (!support || rows === null) return <LogoLoader variant="inline" />;
  const admin = support.canActivate;
  const update = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  // What the saved list says about a number, so its status can be shown before saving again.
  const savedActive = (number: string) => support.numbers.find((n) => `+${n.number}` === number.replace(/\s/g, "") || n.number === number.replace(/\D/g, ""))?.active ?? false;

  async function submit() {
    setBusy(true);
    setNotice(null);
    try {
      const { count, waiting } = await save({
        tenantId,
        ownerUserId,
        technicians: rows!.filter((r) => r.number.trim()).map((r) => ({
          name: r.name,
          number: r.number,
          userId: (r.userId || undefined) as Id<"userProfiles"> | undefined,
          active: admin ? r.active : undefined
        }))
      });
      setRows(null);
      setNotice({
        ok: true,
        text: count === 0
          ? "Saved. Customers' problems go to customer care until a number is added and activated."
          : waiting > 0
            ? `${count} number${count === 1 ? "" : "s"} saved. ${waiting} wait${waiting === 1 ? "s" : ""} for the super admin to activate before customers' problems reach ${waiting === 1 ? "it" : "them"}.`
            : `${count} number${count === 1 ? "" : "s"} saved and active. Customers' problems go to each in turn.`
      });
    } catch (e) {
      setNotice({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel-form">
      <p className="hint">
        Brands: <strong>{support.brands.length ? support.brands.join(", ") : "none yet (the super admin chooses them)"}</strong>.
        When a customer reports a problem with one of these brands&apos; products from their purchase in &quot;My orders&quot;,
        WhatsApp opens to the next <strong>active</strong> number below, with the product, order and warranty written in.
        {admin ? " Numbers you enter are active unless you untick them." : " New or changed numbers become active once the super admin activates them."}
        {" "}Until then, problems go to customer care.
      </p>
      {rows.length === 0 ? <p className="muted">No technician numbers yet.</p> : null}
      {rows.map((r, i) => (
        <fieldset key={i} className="support-row">
          <legend>
            Technician {i + 1}{" "}
            {admin ? null : savedActive(r.number) ? <span className="pill pill-info">Active</span> : <span className="pill pill-warn">Waiting for the super admin</span>}
          </legend>
          <label htmlFor={`tech-${i}`}>Technician in this team (optional)</label>
          <select id={`tech-${i}`} value={r.userId} onChange={(e) => update(i, { userId: e.target.value })}>
            <option value="">Not linked</option>
            {support.team.map((t) => <option key={t.userId} value={t.userId}>{t.name}</option>)}
          </select>
          <label htmlFor={`name-${i}`}>Name customers see</label>
          <input id={`name-${i}`} type="text" maxLength={60} value={r.name} placeholder="e.g. Deye technical support" onChange={(e) => update(i, { name: e.target.value })} />
          <label htmlFor={`num-${i}`}>WhatsApp number</label>
          <input id={`num-${i}`} type="tel" maxLength={30} value={r.number} placeholder="+256 700 000000" onChange={(e) => update(i, { number: e.target.value })} />
          {admin ? (
            <label className="check-row">
              <input type="checkbox" checked={r.active} onChange={(e) => update(i, { active: e.target.checked })} /> Active: customers&apos; problems go to this number
            </label>
          ) : null}
          <button type="button" className="button button-small button-secondary" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button>
        </fieldset>
      ))}
      <div className="record-actions">
        <button type="button" className="button button-secondary" onClick={() => setRows([...rows, { name: "", number: "", userId: "", active: admin }])}>Add a number</button>
        <button type="button" className="button" disabled={busy} onClick={() => void submit()}>{busy ? "Saving…" : "Save"}</button>
      </div>
      {notice ? <p className={notice.ok ? "form-success" : "auth-message"} role="status">{notice.text}</p> : null}
    </div>
  );
}

/** The super admin: every brand manager's numbers, activating the ones that wait, or editing a list. */
function AdminSupport({ tenantId }: { tenantId: Id<"tenants"> }) {
  const overview = useQuery(api.support.supportOverview, { tenantId });
  const setActive = useMutation(api.support.setNumberActive);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  if (!overview) return <LogoLoader message="Loading customer care…" />;
  if (overview.length === 0) {
    return <p className="hint">No brand managers yet. Give someone the brand manager role on the Staff page first. Until then, customers&apos; problems go to the customer care number in Settings.</p>;
  }
  const waiting = overview.reduce((sum, m) => sum + m.waiting, 0);

  async function toggle(ownerUserId: Id<"userProfiles">, number: string, active: boolean) {
    setError("");
    try {
      await setActive({ tenantId, ownerUserId, number, active });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <>
      <p className="hint">
        Customers&apos; problems with a brand&apos;s products go only to numbers you have activated. {waiting > 0 ? <strong>{waiting} number{waiting === 1 ? " waits" : "s wait"} for you.</strong> : "Nothing waits for you."}
      </p>
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      <ul className="record-list">
        {overview.map((m) => (
          <li key={m.userId} className="record-card support-team">
            <div>
              <span className="record-title">
                {m.name} {m.waiting > 0 ? <span className="pill pill-warn">{m.waiting} waiting</span> : null}
              </span>
              <span className="record-meta">Brands: {m.brands.join(", ") || "none yet"}</span>
              {m.numbers.length === 0 ? <span className="record-meta">No numbers yet: customer care answers.</span> : null}
              <ul className="order-lines">
                {m.numbers.map((n) => (
                  <li key={n.number}>
                    {n.name} · +{n.number}{" "}
                    {n.active ? <span className="pill pill-info">Active</span> : <span className="pill pill-warn">Waiting</span>}{" "}
                    <button
                      type="button"
                      className={`button button-small${n.active ? " button-secondary" : ""}`}
                      onClick={() => void toggle(m.userId, n.number, !n.active)}
                    >{n.active ? "Deactivate" : "Activate"}</button>
                  </li>
                ))}
              </ul>
              {editing === m.userId ? <SupportNumbers key={m.userId} tenantId={tenantId} ownerUserId={m.userId} /> : null}
            </div>
            <div className="record-actions">
              <button type="button" className="button button-small button-secondary" onClick={() => setEditing(editing === m.userId ? null : m.userId)}>
                {editing === m.userId ? "Close" : "Add or edit numbers"}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function SupportPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Support numbers" allowedRoles={["super_admin", "brand_manager"]}>
        {(company) => (
          <section className="workspace-section">
            <h2>Technician WhatsApp numbers</h2>
            {company.role === "super_admin" ? <AdminSupport tenantId={company.tenantId} /> : <SupportNumbers tenantId={company.tenantId} />}
          </section>
        )}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
