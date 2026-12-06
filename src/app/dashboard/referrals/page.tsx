"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";
import { money } from "../quotes";
import { referralUrl } from "@/lib/referral";
import { ShareLinkButtons } from "@/components/ShareLinkButtons";

const LABELS: Record<string, string> = {
  accrued: "Earned — awaiting approval",
  approved: "Approved — unpaid",
  paid: "Paid",
  cancelled: "Cancelled"
};

const date = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Totals per currency for the given statuses. */
function totals(rows: { currency: string; amountMinor: number; status: string }[], statuses: string[]) {
  const out = new Map<string, number>();
  for (const r of rows) if (statuses.includes(r.status)) out.set(r.currency, (out.get(r.currency) ?? 0) + r.amountMinor);
  return [...out].map(([currency, minor]) => money(minor, currency)).join(" + ") || "—";
}

// ------------------------------------------------------------------ everyone: my link

function MyReferrals({ tenantId }: { tenantId: Id<"tenants"> }) {
  const data = useQuery(api.referrals.staffOverview, { tenantId });
  const make = useMutation(api.referrals.staffLink);
  // A certificate numbered the old way gets its referral code the first time it is needed.
  const certified = data?.certified ?? false;
  const hasCode = Boolean(data?.code);
  useEffect(() => {
    if (certified && !hasCode) make({ tenantId }).catch(() => undefined);
  }, [certified, hasCode, make, tenantId]);
  if (!data) return <p className="muted">Loading referrals…</p>;

  return (
    <section aria-labelledby="mine-h">
      <h2 id="mine-h">My sign-up link</h2>
      {!data.certified && !data.code ? (
        <p className="muted">
          Your sign-up link comes with your Sales Academy certificate. <Link href="/dashboard/academy"><u>Finish the Academy</u></Link> to get it.
        </p>
      ) : (
        <>
          <p className="muted">
            Your certificate number is your referral code. Everyone who creates a customer account through your link, or types
            your code when signing up, is yours for life. You earn{" "}
            {data.rateBps > 0 ? <strong>{data.rateBps / 100}%</strong> : "the referral rate"} of each of their confirmed orders at shop prices.
            Customers can send your link on by WhatsApp or email; people who join through it are still yours.
          </p>
          {data.code ? (
            <>
              <p className="referral-url">Code <strong>{data.code}</strong> · <code>{referralUrl(data.code)}</code></p>
              <ShareLinkButtons code={data.code} message="Sign up to Solar Switch with my link for solar products and advice:" allowCopy />
            </>
          ) : null}
        </>
      )}

      <div className="stat-row">
        <p><strong>{data.people.length}</strong> people joined</p>
        <p>Owed: <strong>{totals(data.commissions, ["accrued", "approved"])}</strong></p>
        <p>Paid: <strong>{totals(data.commissions, ["paid"])}</strong></p>
      </div>

      {data.people.length > 0 ? (
        <>
          <h3>People who joined</h3>
          <ul className="record-list">
            {data.people.map((p, i) => (
              <li key={i} className="record-card">
                <div>
                  <span className="record-title">{p.name}</span>
                  <span className="record-meta">
                    Joined {date(p.joinedAt)}
                    {p.sharedByName ? ` · link passed on by ${p.sharedByName}` : ""} · {p.orders} confirmed order{p.orders === 1 ? "" : "s"}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {data.commissions.length > 0 ? (
        <>
          <h3>What I have earned</h3>
          <ul className="record-list">
            {data.commissions.map((c) => (
              <li key={c.id} className="record-card">
                <div>
                  <span className="record-title">{money(c.amountMinor, c.currency)} · {c.customerName}</span>
                  <span className="record-meta">{c.orderNumber} · {c.rateBps / 100}% of {money(c.baseMinor, c.currency)} · {date(c.createdAt)}</span>
                  <span className={c.status === "paid" ? "pill" : "pill pill-warn"}>{LABELS[c.status]}</span>
                  {c.paymentReference ? <span className="record-meta">Payment reference {c.paymentReference}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

// ------------------------------------------------------------------ super admin

type AdminData = NonNullable<ReturnType<typeof useQuery<typeof api.referrals.adminOverview>>>;

function RateForm({ tenantId, rateBps }: { tenantId: Id<"tenants">; rateBps: number }) {
  const setRate = useMutation(api.referrals.setRate);
  const [percent, setPercent] = useState(String(rateBps / 100));
  const [message, setMessage] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage("");
    const value = Number(percent);
    if (!Number.isFinite(value)) {
      setMessage("Enter a percentage.");
      return;
    }
    try {
      await setRate({ tenantId, referralBps: Math.round(value * 100) });
      setMessage("Saved. It applies to orders confirmed from now on.");
    } catch (err) {
      setMessage(errorMessage(err));
    }
  }
  return (
    <form className="inline-form" onSubmit={submit}>
      <label htmlFor="ref-rate">Referral commission (% of order total at shop prices)</label>
      <input id="ref-rate" type="number" inputMode="decimal" min={0} max={50} step={0.01} value={percent} onChange={(e) => setPercent(e.target.value)} />
      <button className="button button-small" type="submit">Save rate</button>
      {message ? <p className="hint" role="status">{message}</p> : null}
    </form>
  );
}

function CommissionRow({ row }: { row: AdminData["commissions"][number] }) {
  const decide = useMutation(api.referrals.decide);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const run = async (action: "approve" | "pay" | "cancel") => {
    setError("");
    try {
      await decide({
        commissionId: row.id,
        action,
        paymentReference: action === "pay" ? text : undefined,
        reason: action === "cancel" ? text : undefined
      });
      setText("");
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const open = row.status === "accrued" || row.status === "approved";
  return (
    <li className="record-card">
      <div>
        <span className="record-title">{money(row.amountMinor, row.currency)} · {row.referrerName}</span>
        <span className="record-meta">
          {row.orderNumber} · customer {row.customerName} · {row.rateBps / 100}% of {money(row.baseMinor, row.currency)} · {date(row.createdAt)}
        </span>
        <span className={row.status === "paid" ? "pill" : "pill pill-warn"}>{LABELS[row.status]}</span>
        {row.paidOnCancelledOrder ? <span className="pill pill-warn">Paid, but the order was later cancelled: recover it</span> : null}
        {row.paymentReference ? <span className="record-meta">Payment reference {row.paymentReference}</span> : null}
        {row.cancelReason ? <span className="record-meta">Cancelled: {row.cancelReason}</span> : null}
        {error ? <span className="auth-message" role="alert">{error}</span> : null}
        {row.canDecide && open ? (
          <div className="inline-form">
            <input
              aria-label="Payment reference or cancellation reason"
              placeholder="Payment reference / reason to cancel"
              maxLength={300}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {row.status === "accrued" ? (
              <button className="button button-small" type="button" onClick={() => void run("approve")}>Approve</button>
            ) : (
              <button className="button button-small" type="button" onClick={() => void run("pay")}>Mark paid</button>
            )}
            <button className="button button-secondary button-small" type="button" onClick={() => void run("cancel")}>Cancel</button>
          </div>
        ) : null}
        {!row.canDecide && open ? <span className="record-meta">Your own commission: another super admin approves and pays it.</span> : null}
      </div>
    </li>
  );
}

function AllReferrals({ tenantId }: { tenantId: Id<"tenants"> }) {
  const data = useQuery(api.referrals.adminOverview, { tenantId });
  if (!data) return <p className="muted">Loading…</p>;
  return (
    <section aria-labelledby="all-h">
      <h2 id="all-h">All referrals</h2>
      <p className="muted">
        Certified staff get a sign-up link. Each confirmed shop order of a customer who joined through it earns the referrer this rate,
        for life. The rate is recorded on each commission, so changing it never changes earlier ones.
      </p>
      <RateForm key={data.rateBps} tenantId={tenantId} rateBps={data.rateBps} />
      <div className="stat-row">
        <p><strong>{data.referrals.length}</strong> referred customers</p>
        <p>Owed: <strong>{totals(data.commissions, ["accrued", "approved"])}</strong></p>
        <p>Paid: <strong>{totals(data.commissions, ["paid"])}</strong></p>
      </div>

      <h3>Commissions</h3>
      {data.commissions.length === 0 ? (
        <p className="muted">No referral commissions yet.</p>
      ) : (
        <ul className="record-list">{data.commissions.map((row) => <CommissionRow key={row.id} row={row} />)}</ul>
      )}

      <h3>Who joined through whom</h3>
      {data.referrals.length === 0 ? (
        <p className="muted">Nobody has joined through a link yet.</p>
      ) : (
        <ul className="record-list">
          {data.referrals.map((r) => (
            <li key={r.id} className="record-card">
              <div>
                <span className="record-title">{r.name}</span>
                <span className="record-meta">
                  Referred by {r.referrerName}{r.sharedByName ? `, through ${r.sharedByName}'s copy of the link` : ""} · {date(r.joinedAt)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function ReferralsPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Referrals">
        {(company) => (
          <>
            <MyReferrals tenantId={company.tenantId} />
            {company.role === "super_admin" ? <AllReferrals tenantId={company.tenantId} /> : null}
          </>
        )}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
