"use client";

import Link from "next/link";
import { useState } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { CustomerShell } from "@/components/CustomerShell";
import { LoadingScreen } from "@/components/LogoLoader";
import { dateOnly, dateTime, money, toMinor } from "@/components/StockFinanceParts";
import { errorMessage } from "../dashboard/workspace";

/**
 * Wallet, for every account. Saved (top-ups), cash back and earnings; top up; withdraw (a finance
 * agent reviews it, then a code goes to the email or phone you sign in with; type it here).
 */

const KIND: Record<string, string> = {
  topup: "Top-up",
  settlement: "Stock sold",
  damage_credit: "Damaged unit credited",
  withdrawal: "Withdrawal",
  withdrawal_returned: "Withdrawal returned",
  source_order: "Paid a Sourcing order",
  stock_purchase: "Bought stock"
};

const WD_STATUS: Record<string, string> = {
  requested: "Waiting for a finance agent",
  awaiting_confirmation: "Type your code to confirm",
  confirmed: "Confirmed, being paid",
  paid: "Paid",
  rejected: "Rejected, money returned",
  expired: "Not confirmed in time, money returned",
  cancelled: "Cancelled, money returned"
};

function ConfirmCode({ id }: { id: Id<"walletWithdrawals"> }) {
  const confirm = useMutation(api.wallets.confirmWithdrawal);
  const resend = useMutation(api.wallets.resendWithdrawalCode);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <form
      className="panel-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setMsg(null);
        try {
          const r = await confirm({ withdrawalId: id, code });
          setMsg(r.confirmed ? { ok: true, text: "Confirmed. A finance agent will now pay it." } : { ok: false, text: "That code is not right. Check it and try again." });
        } catch (err) {
          setMsg({ ok: false, text: errorMessage(err) });
        }
      }}
    >
      <label htmlFor={`code-${id}`}>Confirmation code</label>
      <input id={`code-${id}`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
      <div className="record-actions">
        <button type="submit" className="button button-small" disabled={code.length !== 6}>Confirm withdrawal</button>
        <button
          type="button"
          className="link-button"
          onClick={async () => {
            setMsg(null);
            try {
              await resend({ withdrawalId: id });
              setMsg({ ok: true, text: "A new code is on its way." });
            } catch (err) {
              setMsg({ ok: false, text: errorMessage(err) });
            }
          }}
        >
          Send a new code
        </button>
      </div>
      {msg ? <p className={msg.ok ? "form-success" : "auth-message"} role="status">{msg.text}</p> : null}
    </form>
  );
}

function Wallet() {
  const w = useQuery(api.wallets.myWallet, {});
  const topUp = useMutation(api.wallets.requestTopUp);
  const cancelTopUp = useMutation(api.wallets.cancelTopUp);
  const withdraw = useMutation(api.wallets.requestWithdrawal);
  const cancelWithdrawal = useMutation(api.wallets.cancelWithdrawal);
  const [topUpAmount, setTopUpAmount] = useState("");
  const [amount, setAmount] = useState("");
  const [destination, setDestination] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (w === undefined) return <LoadingScreen message="Opening your wallet…" />;
  const m = (x: number) => money(x, w.currency, w.exponent);

  async function run(task: () => Promise<string>) {
    setBusy(true);
    setNotice(null);
    try {
      setNotice({ ok: true, text: await task() });
    } catch (err) {
      setNotice({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="workspace">
      <h1>My wallet</h1>
      <div className="stat-grid">
        <div className="stat"><span className="stat-value">{m(w.available)}</span><span className="stat-label">Available</span></div>
        <div className="stat"><span className="stat-value">{m(w.parts.saved)}</span><span className="stat-label">Saved (top-ups)</span></div>
        <div className="stat"><span className="stat-value">{m(w.parts.cashback)}</span><span className="stat-label">Cash back</span></div>
        <div className="stat"><span className="stat-value">{m(w.parts.earnings)}</span><span className="stat-label">Earnings</span></div>
      </div>
      {w.pendingUnits > 0 ? <p className="muted">{w.pendingUnits} financed unit{w.pendingUnits === 1 ? "" : "s"} sold and in the return window: paid in once it ends.</p> : null}
      {notice ? <p className={notice.ok ? "form-success" : "auth-message"} role="status">{notice.text}</p> : null}

      <section className="workspace-section">
        <h2>Top up</h2>
        <p className="muted">
          Save a little at a time. The smallest top-up is {m(w.minTopUpMinor)}{w.topUpCapMinor !== null ? `; your wallet can hold up to ${m(w.topUpCapMinor)} in top-ups` : ""}.
          Pay Solar Switch with the reference you get; it shows here once a finance agent confirms it.
        </p>
        <form
          className="panel-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await topUp({ amountMinor: toMinor(topUpAmount, w.exponent) });
              setTopUpAmount("");
              return `Top-up requested. Pay ${m(toMinor(topUpAmount, w.exponent))} with reference ${r.reference}.`;
            });
          }}
        >
          <label htmlFor="topup">Amount ({w.currency})</label>
          <input id="topup" inputMode="decimal" required value={topUpAmount} onChange={(e) => setTopUpAmount(e.target.value)} />
          <button type="submit" className="button" disabled={busy}>Request top-up</button>
        </form>
        <ul className="record-list">
          {w.topUps.map((t) => (
            <li key={t.id} className="record-card">
              <div>
                <span className="record-title">{m(t.amountMinor)} <span className={t.status === "received" ? "pill pill-ok" : t.status === "failed" ? "pill pill-muted" : "pill pill-warn"}>{t.status === "awaiting" ? "Awaiting payment" : t.status === "received" ? "Received" : "Not received"}</span></span>
                <span className="record-meta">Reference {t.reference} · {dateTime(t.createdAt)}{t.note ? ` · ${t.note}` : ""}</span>
              </div>
              {t.status === "awaiting" ? <button type="button" className="link-button" onClick={() => void run(async () => { await cancelTopUp({ topUpId: t.id }); return "Top-up cancelled."; })}>Cancel</button> : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="workspace-section">
        <h2>Withdraw</h2>
        <p className="muted">
          The amount leaves your wallet now. A finance agent checks it, then a code goes to {w.codesGoTo ?? "the email or phone you sign in with"}: type it below to confirm. Payment arrives within {w.withdrawalWorkingDays} working days. If it is rejected or not confirmed in time, the money comes back.
        </p>
        <form
          className="panel-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await withdraw({ amountMinor: toMinor(amount, w.exponent), destination: destination || w.phone || "" });
              setAmount("");
              return `Withdrawal ${r.reference} requested. Expected by ${dateOnly(r.expectedBy)}.`;
            });
          }}
        >
          <div className="form-grid-2">
            <div>
              <label htmlFor="wd-amount">Amount ({w.currency})</label>
              <input id="wd-amount" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div>
              <label htmlFor="wd-dest">Pay to (mobile money number or bank account in your name)</label>
              <input id="wd-dest" value={destination} placeholder={w.phone ?? "MTN 0772 123456"} onChange={(e) => setDestination(e.target.value)} />
            </div>
          </div>
          <button type="submit" className="button" disabled={busy || w.available <= 0}>Request withdrawal</button>
        </form>
        <ul className="record-list">
          {w.withdrawals.map((d) => (
            <li key={d.id} className="record-card">
              <div>
                <span className="record-title">{m(d.amountMinor)} <span className={d.status === "paid" ? "pill pill-ok" : ["rejected", "expired", "cancelled"].includes(d.status) ? "pill pill-muted" : "pill pill-warn"}>{WD_STATUS[d.status]}</span></span>
                <span className="record-meta">
                  {d.reference} · to {d.destination} · {d.status === "paid" ? `paid, reference ${d.paymentReference}` : `expected by ${dateOnly(d.expectedBy)}`}
                  {d.rejectReason ? ` · ${d.rejectReason}` : ""}
                </span>
                {d.status === "awaiting_confirmation" ? (
                  <>
                    <span className="record-meta">Code sent to {d.codeSentTo}{d.codeExpiresAt ? `, valid until ${dateTime(d.codeExpiresAt)}` : ""}.{d.sendError ? ` ${d.sendError}` : ""}</span>
                    <ConfirmCode id={d.id} />
                  </>
                ) : null}
              </div>
              {d.status === "requested" || d.status === "awaiting_confirmation" ? (
                <button type="button" className="link-button" onClick={() => void run(async () => { await cancelWithdrawal({ withdrawalId: d.id }); return "Withdrawal cancelled; the money is back in your wallet."; })}>Cancel</button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="workspace-section">
        <h2>History</h2>
        {w.history.length === 0 ? <p className="muted">Nothing yet.</p> : null}
        <ul className="record-list">
          {w.history.map((h) => (
            <li key={h.txnId} className="record-card">
              <div>
                <span className="record-title">{h.amountMinor >= 0 ? "+" : "−"}{m(Math.abs(h.amountMinor))} · {KIND[h.kind] ?? h.kind}</span>
                <span className="record-meta">{dateTime(h.at)}{h.note ? ` · ${h.note}` : ""}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

export default function WalletPage() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  if (isLoading) return <LoadingScreen message="Opening your wallet…" />;
  if (!isAuthenticated) {
    return (
      <CustomerShell>
        <main className="workspace">
          <h1>My wallet</h1>
          <p>Sign in to see your wallet. <Link href="/sign-in">Sign in</Link></p>
        </main>
      </CustomerShell>
    );
  }
  return (
    <CustomerShell signedIn>
      <Wallet />
    </CustomerShell>
  );
}
