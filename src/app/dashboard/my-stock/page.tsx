"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { BuyPanel, PhotoStrip, UNIT_STATUS, dateOnly, dateTime, money, toMinor } from "@/components/StockFinanceParts";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";

/**
 * A financier's dashboard: the agreement with the shop, each unit with its photos, the live app
 * price and the difference from what was paid, sales paid in, lowest price, recall, and buying more.
 */

type Mine = FunctionReturnType<typeof api.stockFinance.myStock>;
type Unit = Mine["units"][number];

function UnitCard({ tenantId, u, m, exponent }: { tenantId: Id<"tenants">; u: Unit; m: (x: number) => string; exponent: number }) {
  const setFloor = useMutation(api.stockFinance.setFloorPrice);
  const recall = useMutation(api.stockFinance.requestRecall);
  const cancelRecall = useMutation(api.stockFinance.cancelRecall);
  const [floor, setFloorValue] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const act = async (task: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await task();
      setMsg({ ok: true, text: ok });
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err) });
    }
  };
  const diffClass = u.differenceMinor === null ? "" : u.differenceMinor >= 0 ? "sf-up" : "sf-down";
  return (
    <li className="record-card">
      <div>
        <span className="record-title">{u.product} <span className="muted">{u.serialNo}</span></span>
        <span className="record-meta">{UNIT_STATUS[u.status]}{u.receivedAt ? ` · arrived ${dateOnly(u.receivedAt)}` : ""}{u.lastCountedAt ? ` · last counted ${dateOnly(u.lastCountedAt)}` : ""}</span>
        <span className="record-meta">
          You paid {m(u.unitPriceMinor)} · live app price {u.livePriceMinor !== null ? m(u.livePriceMinor) : "not set"}
          {u.differenceMinor !== null ? <> · difference <strong className={diffClass}>{u.differenceMinor >= 0 ? "+" : "−"}{m(Math.abs(u.differenceMinor))}</strong></> : null}
          {u.floorPriceMinor ? ` · your lowest price ${m(u.floorPriceMinor)}` : ""}
        </span>
        {u.settlement ? (
          <span className="record-meta">
            Sold for {m(u.settlement.saleMinor)} on {dateOnly(u.settlement.at)} · fees {m(u.settlement.feesMinor)} · back to you {m(u.settlement.cashbackMinor)} + earnings <strong>{m(u.settlement.earningsMinor)}</strong>
          </span>
        ) : null}
        {u.recallReadyAt ? <span className="record-meta">Ready to collect from {dateTime(u.recallReadyAt)}</span> : null}
        <PhotoStrip photos={u.photos} />
        {u.status === "in_stock" ? (
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              void act(() => setFloor({ tenantId, unitId: u.id, floorPriceMinor: floor.trim() ? toMinor(floor, exponent) : 0 }), floor.trim() ? "Lowest price saved." : "Lowest price removed.");
            }}
          >
            <input aria-label="Lowest sale price" inputMode="decimal" placeholder="Lowest sale price (blank = none)" value={floor} onChange={(e) => setFloorValue(e.target.value)} />
            <button className="button button-small button-secondary" type="submit">Save</button>
          </form>
        ) : null}
        {msg ? <p className={msg.ok ? "form-success" : "auth-message"} role="status">{msg.text}</p> : null}
      </div>
      {u.status === "in_stock" ? (
        <button className="button button-small button-secondary" type="button" onClick={() => void act(() => recall({ tenantId, unitId: u.id }), "Recall requested. Collect the unit at the warehouse after the notice period.")}>Recall</button>
      ) : u.status === "recall_requested" ? (
        <button className="link-button" type="button" onClick={() => void act(() => cancelRecall({ tenantId, unitId: u.id }), "Recall cancelled; the unit is back in line.")}>Cancel recall</button>
      ) : null}
    </li>
  );
}

function MyStock({ tenantId }: { tenantId: Id<"tenants"> }) {
  const mine = useQuery(api.stockFinance.myStock, { tenantId });
  const wallet = useQuery(api.wallets.myWallet, {});
  const accept = useMutation(api.stockFinance.acceptAgreement);
  const [error, setError] = useState("");
  const [show, setShow] = useState<"unsold" | "all">("unsold");
  if (mine === undefined) return <p className="muted">Loading…</p>;
  const m = (x: number) => money(x, mine.currency, mine.exponent);
  const unsold = mine.units.filter((u) => ["ordered", "in_stock", "dispatched", "delivered", "recall_requested"].includes(u.status));
  const diffTotal = unsold.reduce((sum, u) => sum + (u.differenceMinor ?? 0), 0);
  const list = show === "unsold" ? unsold : mine.units;

  return (
    <>
      <p className="muted">You finance stock in <strong>{mine.shopName}</strong>. Solar Switch keeps your units in its warehouse. No return is promised: you are paid when your units sell.</p>
      {!mine.shopOn ? <p className="auth-message">Stock Finance is switched off for this shop. Your units stay yours and still sell.</p> : null}
      {mine.paused ? <p className="auth-message">The shop has paused new purchases for you. Your units still sell.</p> : null}

      <div className="stat-grid">
        <div className="stat"><span className="stat-value">{unsold.length}</span><span className="stat-label">Units not yet sold</span></div>
        <div className="stat"><span className="stat-value">{m(unsold.reduce((s, u) => s + u.unitPriceMinor, 0))}</span><span className="stat-label">You paid for them</span></div>
        <div className="stat"><span className="stat-value">{diffTotal >= 0 ? "+" : "−"}{m(Math.abs(diffTotal))}</span><span className="stat-label">Difference at today's app prices</span></div>
        <div className="stat"><span className="stat-value">{wallet ? m(wallet.available) : "…"}</span><span className="stat-label"><Link href="/wallet">Wallet</Link></span></div>
      </div>
      <p className="hint">The difference is the live app price minus what you paid, before fees and the shop's share. It moves when app prices change.</p>

      <section className="workspace-section">
        <h2>Your agreement</h2>
        {mine.agreement ? (
          <>
            <p><strong>Version {mine.agreement.version}:</strong> {mine.agreement.splitText}{mine.agreement.products ? ` · products: ${mine.agreement.products.join(", ")}` : ""}</p>
            <pre className="sf-terms">{mine.agreement.termsText}</pre>
            {mine.agreement.acceptedAt ? (
              <p className="muted">Accepted {dateTime(mine.agreement.acceptedAt)}.</p>
            ) : (
              <button
                className="button"
                type="button"
                onClick={async () => {
                  setError("");
                  try {
                    await accept({ tenantId, agreementId: mine.agreement!.id });
                  } catch (err) {
                    setError(errorMessage(err));
                  }
                }}
              >
                Accept this agreement
              </button>
            )}
            {error ? <p className="auth-message" role="alert">{error}</p> : null}
          </>
        ) : (
          <p className="muted">The shop has not sent an agreement yet.</p>
        )}
      </section>

      <section className="workspace-section">
        <h2>Your units</h2>
        <fieldset className="choice-row">
          <label><input type="radio" checked={show === "unsold"} onChange={() => setShow("unsold")} /> Not yet sold</label>
          <label><input type="radio" checked={show === "all"} onChange={() => setShow("all")} /> All</label>
        </fieldset>
        {list.length === 0 ? <p className="muted">No units here yet.</p> : null}
        <ul className="record-list">
          {list.map((u) => <UnitCard key={u.id} tenantId={tenantId} u={u} m={m} exponent={mine.exponent} />)}
        </ul>
      </section>

      <section className="workspace-section">
        <h2>Your purchases</h2>
        {mine.purchases.length === 0 ? <p className="muted">None yet.</p> : null}
        <ul className="record-list">
          {mine.purchases.map((p) => (
            <li key={p.id} className="record-card">
              <div>
                <span className="record-title">{p.units} × {p.product} · {m(p.totalMinor)}</span>
                <span className="record-meta">
                  {p.reference} · order {p.orderNumber} · {dateOnly(p.createdAt)} ·{" "}
                  {p.cancelled ? "cancelled" : p.paid ? (p.paidFrom === "wallet" ? "paid from wallet" : "paid") : "waiting for payment"}
                </span>
              </div>
              {p.payLink && !p.paid && !p.cancelled ? <Link className="button button-small" href={p.payLink}>Pay now</Link> : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="workspace-section">
        <h2>Buy more</h2>
        <BuyPanel tenantId={tenantId} />
      </section>
    </>
  );
}

export default function MyStockPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="My stock" allowedRoles={["stock_financier"]}>
        {(company) => <MyStock tenantId={company.tenantId} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
