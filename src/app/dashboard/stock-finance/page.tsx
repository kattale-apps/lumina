"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { BuyPanel, UNIT_STATUS, dateOnly, money, toMinor } from "@/components/StockFinanceParts";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";

/**
 * Stock Finance for a shop owner: the friends who finance stock in the shop, their agreements
 * (50/50 by default, changeable per financier), limits, buying, and the shop's financed stock in
 * the order it will sell.
 */

type Home = FunctionReturnType<typeof api.stockFinance.shopHome>;
type Financier = Home["financiers"][number];

function AgreementEditor({ tenantId, f, home, onDone }: { tenantId: Id<"tenants">; f: Financier; home: Home; onDone: (text: string) => void }) {
  const save = useMutation(api.stockFinance.saveAgreement);
  const current = f.agreement?.split ?? { kind: "percent" as const, financierBps: 5000 };
  const [kind, setKind] = useState<"percent" | "fixed">(current.kind);
  const [percent, setPercent] = useState(current.kind === "percent" ? String(current.financierBps / 100) : "50");
  const [fixed, setFixed] = useState(current.kind === "fixed" ? String(current.financierMinor / 10 ** home.exponent) : "");
  const [terms, setTerms] = useState(f.agreement?.termsText ?? home.defaultTerms);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="panel-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await save({
            tenantId,
            financierUserId: f.userId,
            split: kind === "percent" ? { kind, financierBps: Math.round(Number(percent) * 100) } : { kind, financierMinor: toMinor(fixed, home.exponent) },
            allowedProductIds: f.agreement?.allowedProductIds ?? null,
            termsText: terms
          });
          onDone(`New agreement sent to ${f.name}. They must accept it before buying again.`);
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="hint">The standard split is 50/50 of the margin left after the Solar Switch fees. Change it here for {f.name} only.</p>
      <fieldset className="choice-row">
        <label><input type="radio" checked={kind === "percent"} onChange={() => setKind("percent")} /> Share of the margin</label>
        <label><input type="radio" checked={kind === "fixed"} onChange={() => setKind("fixed")} /> Fixed amount per unit</label>
      </fieldset>
      {kind === "percent" ? (
        <>
          <label htmlFor={`pct-${f.userId}`}>Financier's share (%)</label>
          <input id={`pct-${f.userId}`} inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} />
          <p className="hint">Shop keeps {Math.max(0, 100 - (Number(percent) || 0))}%.</p>
        </>
      ) : (
        <>
          <label htmlFor={`fix-${f.userId}`}>Financier gets per unit sold ({home.currency})</label>
          <input id={`fix-${f.userId}`} inputMode="decimal" value={fixed} onChange={(e) => setFixed(e.target.value)} />
          <p className="hint">Never more than the margin on that sale; the shop keeps the rest.</p>
        </>
      )}
      <label htmlFor={`terms-${f.userId}`}>Terms</label>
      <textarea id={`terms-${f.userId}`} rows={8} value={terms} onChange={(e) => setTerms(e.target.value)} />
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      <div className="record-actions">
        <button className="button button-small" type="submit" disabled={busy}>Send agreement</button>
        <button className="link-button" type="button" onClick={() => onDone("")}>Close</button>
      </div>
    </form>
  );
}

function FinancierCard({ tenantId, f, home, products, onNotice }: { tenantId: Id<"tenants">; f: Financier; home: Home; products: { productId: Id<"products">; label: string }[]; onNotice: (n: { ok: boolean; text: string }) => void }) {
  const pause = useMutation(api.stockFinance.setFinancierPaused);
  const setLimit = useMutation(api.stockFinance.setFinancierLimit);
  const [editing, setEditing] = useState(false);
  const [limitProduct, setLimitProduct] = useState("");
  const [limit, setLimitValue] = useState("");
  return (
    <li className="record-card">
      <div>
        <span className="record-title">
          {f.name} <span className="muted">{f.email}</span>{" "}
          <span className={f.status === "active" ? "pill pill-ok" : "pill pill-muted"}>{f.status === "active" ? "Active" : f.status === "paused" ? "Paused" : "Removed"}</span>
        </span>
        <span className="record-meta">
          {f.agreement ? <>Agreement v{f.agreement.version}: {f.agreement.splitText} · {f.agreement.accepted ? "accepted" : "waiting for them to accept"}</> : "No agreement yet"}
        </span>
        <span className="record-meta">{f.unitsUnsold} unsold · {f.unitsSold} sold{f.limits.length ? ` · limits: ${f.limits.map((l) => `${l.product} ${l.limit}`).join(", ")}` : ""}</span>
        {editing ? <AgreementEditor tenantId={tenantId} f={f} home={home} onDone={(text) => { setEditing(false); if (text) onNotice({ ok: true, text }); }} /> : null}
        {f.status !== "removed" && !editing ? (
          <form
            className="inline-form"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await setLimit({ tenantId, financierUserId: f.userId, productId: limitProduct as Id<"products">, limit: limit.trim() === "" ? null : Number(limit) });
                onNotice({ ok: true, text: limit.trim() === "" ? `Limit removed for ${f.name}.` : `${f.name} can now hold at most ${limit} unsold of that product.` });
                setLimitValue("");
              } catch (err) {
                onNotice({ ok: false, text: errorMessage(err) });
              }
            }}
          >
            <select aria-label="Product for a limit" required value={limitProduct} onChange={(e) => setLimitProduct(e.target.value)}>
              <option value="">Set a lower limit for a product…</option>
              {products.map((p) => <option key={p.productId} value={p.productId}>{p.label}</option>)}
            </select>
            <input aria-label="Limit (blank removes it)" inputMode="numeric" placeholder="Units (blank = no limit)" value={limit} onChange={(e) => setLimitValue(e.target.value)} />
            <button className="button button-small button-secondary" type="submit">Save limit</button>
          </form>
        ) : null}
      </div>
      {f.status !== "removed" && !editing ? (
        <div className="record-actions">
          <button className="button button-small" type="button" onClick={() => setEditing(true)}>Edit agreement</button>
          <button
            className="button button-small button-secondary"
            type="button"
            onClick={async () => {
              try {
                await pause({ tenantId, financierUserId: f.userId, paused: f.status === "active" });
                onNotice({ ok: true, text: f.status === "active" ? `${f.name} is paused: no new purchases. Their units still sell.` : `${f.name} can buy again.` });
              } catch (err) {
                onNotice({ ok: false, text: errorMessage(err) });
              }
            }}
          >
            {f.status === "active" ? "Pause" : "Resume"}
          </button>
        </div>
      ) : null}
    </li>
  );
}

function ShopStockFinance({ tenantId }: { tenantId: Id<"tenants"> }) {
  const home = useQuery(api.stockFinance.shopHome, { tenantId });
  const offer = useQuery(api.stockFinance.buyable, { tenantId });
  const invite = useMutation(api.stockFinance.inviteFinancier);
  const cancelInvite = useMutation(api.stockFinance.cancelFinancierInvite);
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  if (home === undefined) return <p className="muted">Loading…</p>;
  const m = (x: number) => money(x, home.currency, home.exponent);
  const products = (offer?.products ?? []).map((p) => ({ productId: p.productId as Id<"products">, label: `${p.brand} ${p.name}` }));

  return (
    <>
      <p className="muted">
        Friends who trust your shop can pay for stock in it. Solar Switch keeps the units in its warehouse with photos; when a unit sells, its owner gets the price back plus their share of the margin.
        Fees on each sale: service {home.rates.serviceFeeBps / 100}%, warehousing {home.rates.warehousingFeeBps / 100}% (once, at sale).
      </p>
      {notice ? <p className={notice.ok ? "form-success" : "auth-message"} role="status">{notice.text}</p> : null}

      <section className="workspace-section">
        <h2>Your financiers ({home.invitesUsed} of {home.inviteLimit})</h2>
        <form
          className="inline-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setNotice(null);
            try {
              const r = await invite({ tenantId, email });
              setEmail("");
              setNotice({ ok: true, text: r.existing ? `${email} already had an account and is now one of your financiers, on the standard 50/50 agreement.` : `Invitation saved. When they sign up with ${email}, they join your shop on the standard 50/50 agreement.` });
            } catch (err) {
              setNotice({ ok: false, text: errorMessage(err) });
            }
          }}
        >
          <input type="email" aria-label="Financier's email" placeholder="friend@example.com" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className="button button-small" type="submit" disabled={home.invitesUsed >= home.inviteLimit}>Invite</button>
        </form>
        {home.invites.length ? (
          <ul className="record-list">
            {home.invites.map((i) => (
              <li key={i.id} className="record-card">
                <div><span className="record-title">{i.email}</span><span className="record-meta">Invited {dateOnly(i.createdAt)}, not signed up yet</span></div>
                <button className="link-button" type="button" onClick={() => void cancelInvite({ tenantId, inviteId: i.id })}>Cancel</button>
              </li>
            ))}
          </ul>
        ) : null}
        {home.financiers.length === 0 ? <p className="muted">No financiers yet.</p> : null}
        <ul className="record-list">
          {home.financiers.map((f) => <FinancierCard key={f.userId} tenantId={tenantId} f={f} home={home} products={products} onNotice={setNotice} />)}
        </ul>
      </section>

      <section className="workspace-section">
        <h2>Financed stock, in selling order</h2>
        {home.stock.length === 0 ? <p className="muted">No financed stock yet.</p> : null}
        {home.stock.map((s) => (
          <div key={s.productId}>
            <h3>{s.product}</h3>
            <ul className="record-list">
              {s.units.map((u) => (
                <li key={u.id} className="record-card">
                  <div>
                    <span className="record-title">{u.position ? `#${u.position} · ` : ""}{u.owner} <span className="muted">{u.serialNo}</span></span>
                    <span className="record-meta">{UNIT_STATUS[u.status]} · bought at {m(u.unitPriceMinor)}{u.floorPriceMinor ? ` · lowest price ${m(u.floorPriceMinor)}` : ""}{u.receivedAt ? ` · arrived ${dateOnly(u.receivedAt)}` : ""}</span>
                  </div>
                  {u.photo ? (
                    <a href={u.photo} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={u.photo} alt={`Photo of ${s.product} ${u.serialNo}`} width={64} height={64} className="sf-thumb" />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className="workspace-section">
        <h2>Buy stock for your shop</h2>
        <p className="muted">Units your shop owns sell first in line with everyone else's, by arrival date. All the margin on them is yours.</p>
        <BuyPanel tenantId={tenantId} />
      </section>
    </>
  );
}

export default function StockFinancePage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Stock Finance" allowedRoles={["reseller"]}>
        {(company) => <ShopStockFinance tenantId={company.tenantId} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
