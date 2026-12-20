"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { dateOnly, dateTime, money } from "@/components/StockFinanceParts";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";

/**
 * Finance desk, for finance agents the super admin assigns: wallet top-ups to confirm, Sourcing
 * orders waiting for payment, and withdrawals (send the code, pay, or reject).
 */

const WD: Record<string, string> = {
  requested: "New",
  awaiting_confirmation: "Code sent, waiting for the owner",
  confirmed: "Confirmed: pay it"
};

function Desk({ tenantId }: { tenantId: Id<"tenants"> }) {
  const desk = useQuery(api.wallets.financeDesk, { tenantId });
  const received = useMutation(api.wallets.markTopUpReceived);
  const rejectTopUp = useMutation(api.wallets.rejectTopUp);
  const setPaid = useMutation(api.sourcing.setPaid);
  const sendCode = useMutation(api.wallets.sendWithdrawalConfirmation);
  const paid = useMutation(api.wallets.markWithdrawalPaid);
  const reject = useMutation(api.wallets.rejectWithdrawal);
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  if (desk === undefined) return <p className="muted">Loading…</p>;
  const m = (x: number) => money(x, desk.currency, desk.exponent);
  const ref = (id: string) => refs[id] ?? "";
  const refInput = (id: string, label: string) => (
    <input aria-label={label} placeholder={label} value={ref(id)} onChange={(e) => setRefs({ ...refs, [id]: e.target.value })} />
  );
  const act = async (task: () => Promise<unknown>, ok: string) => {
    setNotice(null);
    try {
      await task();
      setNotice({ ok: true, text: ok });
    } catch (err) {
      setNotice({ ok: false, text: errorMessage(err) });
    }
  };
  const askReason = (what: string) => (typeof window === "undefined" ? null : window.prompt(`Why is this ${what} rejected? The owner sees this.`));

  return (
    <>
      <p className="muted">Check every payment in the mobile money or bank statement before you confirm it. Each action is recorded with your name.</p>
      {notice ? <p className={notice.ok ? "form-success" : "auth-message"} role="status">{notice.text}</p> : null}

      <section className="workspace-section">
        <h2>Top-ups to confirm ({desk.topUps.length})</h2>
        {desk.topUps.length === 0 ? <p className="muted">None waiting.</p> : null}
        <ul className="record-list">
          {desk.topUps.map((t) => (
            <li key={t.id} className="record-card">
              <div>
                <span className="record-title">{m(t.amountMinor)} · {t.owner}</span>
                <span className="record-meta">Reference {t.reference} · {dateTime(t.createdAt)}</span>
                <div className="inline-form">
                  {refInput(t.id, "Statement reference")}
                  <button className="button button-small" type="button" disabled={!ref(t.id).trim()} onClick={() => void act(() => received({ topUpId: t.id, providerReference: ref(t.id) }), `Top-up ${t.reference} credited.`)}>Received</button>
                  <button className="link-button" type="button" onClick={() => { const r = askReason("top-up"); if (r) void act(() => rejectTopUp({ topUpId: t.id, reason: r }), "Top-up marked not received."); }}>Not received</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="workspace-section">
        <h2>Sourcing orders waiting for payment ({desk.sourceOrders.length})</h2>
        {desk.sourceOrders.length === 0 ? <p className="muted">None waiting.</p> : null}
        <ul className="record-list">
          {desk.sourceOrders.map((o) => (
            <li key={o.id} className="record-card">
              <div>
                <span className="record-title">{o.number} · {m(o.totalMinor)} {o.stockFinance ? <span className="pill pill-warn">Stock Finance</span> : null}</span>
                <span className="record-meta">{o.buyer}{o.shop && o.shop !== o.buyer ? ` for ${o.shop}` : ""} · {dateOnly(o.createdAt)}{o.checkout ? " · checkout link sent" : ""}</span>
                <div className="inline-form">
                  {refInput(o.id, "Payment reference")}
                  <button className="button button-small" type="button" disabled={!ref(o.id).trim()} onClick={() => void act(() => setPaid({ tenantId, orderId: o.id, paid: true, reference: ref(o.id) }), `Order ${o.number} marked paid.`)}>Mark paid 100%</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="workspace-section">
        <h2>Withdrawals ({desk.withdrawals.length})</h2>
        <p className="hint">Check the destination is in the owner's name, then send the code. It goes to the email or phone they sign in with. Pay only once they have confirmed.</p>
        {desk.withdrawals.length === 0 ? <p className="muted">None open.</p> : null}
        <ul className="record-list">
          {desk.withdrawals.map((w) => (
            <li key={w.id} className="record-card">
              <div>
                <span className="record-title">{m(w.amountMinor)} · {w.owner} <span className={w.status === "confirmed" ? "pill pill-ok" : "pill pill-warn"}>{WD[w.status] ?? w.status}</span></span>
                <span className="record-meta">
                  {w.reference} · to {w.destination} · due by <span className={w.dueSoon ? "sf-down" : ""}>{dateOnly(w.expectedBy)}</span>
                  {w.codeSentAt ? ` · code sent to ${w.codeSentTo} ${dateTime(w.codeSentAt)}` : ""}{w.agent ? ` · ${w.agent}` : ""}
                </span>
                {w.sendError ? <span className="auth-message">{w.sendError}</span> : null}
                <div className="inline-form">
                  {w.status !== "confirmed" ? (
                    <button className="button button-small" type="button" onClick={() => void act(() => sendCode({ withdrawalId: w.id }), `Code sent for ${w.reference}.`)}>{w.codeSentAt ? "Send a new code" : "Send code"}</button>
                  ) : (
                    <>
                      {refInput(w.id, "Payment reference")}
                      <button className="button button-small" type="button" disabled={!ref(w.id).trim()} onClick={() => void act(() => paid({ withdrawalId: w.id, paymentReference: ref(w.id) }), `${w.reference} marked paid.`)}>Mark paid</button>
                    </>
                  )}
                  <button className="link-button" type="button" onClick={() => { const r = askReason("withdrawal"); if (r) void act(() => reject({ withdrawalId: w.id, reason: r }), "Withdrawal rejected; the money is back in the wallet."); }}>Reject</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export default function FinanceDeskPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Finance desk">
        {(company) => <Desk tenantId={company.tenantId} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
