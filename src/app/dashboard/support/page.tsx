"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";

type Row = { name: string; number: string; userId: string };

/** A brand team's technician WhatsApp numbers: customers' product problems go to each in turn. */
function SupportNumbers({ tenantId, ownerUserId }: { tenantId: Id<"tenants">; ownerUserId?: Id<"userProfiles"> }) {
  const support = useQuery(api.support.getSupport, { tenantId, ownerUserId });
  const save = useMutation(api.support.setSupport);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (support && rows === null) {
      setRows(support.numbers.map((n) => ({ name: n.name, number: `+${n.number}`, userId: n.userId ?? "" })));
    }
  }, [support, rows]);

  if (!support || rows === null) return <p className="muted">Loading…</p>;
  const update = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function submit() {
    setBusy(true);
    setNotice(null);
    try {
      const { count } = await save({
        tenantId,
        ownerUserId,
        technicians: rows!.filter((r) => r.number.trim()).map((r) => ({
          name: r.name,
          number: r.number,
          userId: (r.userId || undefined) as Id<"userProfiles"> | undefined
        }))
      });
      setNotice({ ok: true, text: count ? `${count} number${count === 1 ? "" : "s"} saved. Customers' problems go to each in turn.` : "Saved. Customers' problems go to customer care until you add a number." });
    } catch (e) {
      setNotice({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel-form">
      <p className="hint">
        Brands: <strong>{support.brands.length ? support.brands.join(", ") : "none yet (ask the super admin to choose them)"}</strong>.
        When a customer reports a problem with one of these brands&apos; products from &quot;My orders&quot;, WhatsApp opens to
        the next technician below, with the product, order and warranty written in. With no numbers, it goes to customer care.
      </p>
      {rows.length === 0 ? <p className="muted">No technician numbers yet.</p> : null}
      {rows.map((r, i) => (
        <fieldset key={i} className="support-row">
          <legend>Technician {i + 1}</legend>
          <label htmlFor={`tech-${i}`}>Technician in your team (optional)</label>
          <select id={`tech-${i}`} value={r.userId} onChange={(e) => update(i, { userId: e.target.value })}>
            <option value="">Not linked</option>
            {support.team.map((t) => <option key={t.userId} value={t.userId}>{t.name}</option>)}
          </select>
          <label htmlFor={`name-${i}`}>Name customers see</label>
          <input id={`name-${i}`} type="text" maxLength={60} value={r.name} placeholder="e.g. Deye technical support" onChange={(e) => update(i, { name: e.target.value })} />
          <label htmlFor={`num-${i}`}>WhatsApp number</label>
          <input id={`num-${i}`} type="tel" maxLength={30} value={r.number} placeholder="+256 700 000000" onChange={(e) => update(i, { number: e.target.value })} />
          <button type="button" className="button button-small button-secondary" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button>
        </fieldset>
      ))}
      <div className="record-actions">
        <button type="button" className="button button-secondary" onClick={() => setRows([...rows, { name: "", number: "", userId: "" }])}>Add a number</button>
        <button type="button" className="button" disabled={busy} onClick={() => void submit()}>{busy ? "Saving…" : "Save"}</button>
      </div>
      {notice ? <p className={notice.ok ? "form-success" : "auth-message"} role="status">{notice.text}</p> : null}
    </div>
  );
}

/** The super admin picks which brand manager's numbers to look at. */
function AdminSupport({ tenantId }: { tenantId: Id<"tenants"> }) {
  const staff = useQuery(api.staff.listStaff, { tenantId });
  const [owner, setOwner] = useState("");
  if (!staff) return <p className="muted">Loading…</p>;
  const managers = staff.filter((s) => s.role === "brand_manager" && s.status === "active");
  if (managers.length === 0) {
    return <p className="hint">No brand managers yet. Give someone the brand manager role on the Staff page first. Other brands&apos; problems go to the customer care number in Settings.</p>;
  }
  return (
    <>
      <label htmlFor="owner">Brand manager</label>
      <select id="owner" value={owner} onChange={(e) => setOwner(e.target.value)}>
        <option value="">Choose…</option>
        {managers.map((m) => <option key={m.userId} value={m.userId}>{m.displayName} ({m.brands?.effective?.join(", ") || "no brands"})</option>)}
      </select>
      {owner ? <SupportNumbers key={owner} tenantId={tenantId} ownerUserId={owner as Id<"userProfiles">} /> : null}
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
