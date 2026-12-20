"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";

type Catalogue = FunctionReturnType<typeof api.sourcing.catalogue>;
type Item = Catalogue["products"][number];
type Basket = Record<string, number>;

const BASKET_KEY = "solar-switch-source-basket";
const PAGE = 24;

const money = (minor: number, currency: string, exponent: number) =>
  `${currency} ${(minor / 10 ** exponent).toLocaleString("en-US", { maximumFractionDigits: exponent })}`;

function readBasket(): Basket {
  try {
    const raw = JSON.parse(localStorage.getItem(BASKET_KEY) ?? "{}");
    return raw && typeof raw === "object" ? (raw as Basket) : {};
  } catch {
    return {};
  }
}

/** Super admin: the source margin added to brand managers' distribution prices. */
function MarginSetting({ tenantId, percent }: { tenantId: Id<"tenants">; percent: number }) {
  const setMargin = useMutation(api.sourcing.setMargin);
  const [value, setValue] = useState(String(percent));
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setValue(String(percent)), [percent]);
  return (
    <form
      className="inline-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setNotice(null);
        try {
          const r = await setMargin({ tenantId, percent: Number(value) });
          setNotice({ ok: true, text: r.changed ? `Source margin is now ${Number(value)}%.` : "No change." });
        } catch (err) {
          setNotice({ ok: false, text: errorMessage(err) });
        }
      }}
    >
      <label htmlFor="source-margin">Source margin (%)</label>
      <input id="source-margin" type="number" min={0} max={100} step="0.01" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
      <button className="button button-small" type="submit">Save</button>
      {notice ? <p className={notice.ok ? "form-success" : "auth-message"} role="status">{notice.text}</p> : null}
    </form>
  );
}

function MyOrders({ tenantId }: { tenantId: Id<"tenants"> }) {
  const orders = useQuery(api.sourcing.myOrders, { tenantId });
  if (!orders || orders.length === 0) return null;
  return (
    <section className="workspace-section">
      <h2>My source orders</h2>
      <ul className="record-list">
        {orders.map((o) => (
          <li key={o.id} className="record-card">
            <div>
              <span className="record-title">
                {o.number} · {money(o.totalMinor, o.currency, o.exponent)}{" "}
                {o.status === "cancelled" ? (
                  <span className="pill pill-warn">Cancelled</span>
                ) : (
                  <span className={o.paid ? "pill pill-ok" : "pill pill-warn"}>{o.paid ? "Paid" : "Awaiting payment"}</span>
                )}
              </span>
              <span className="record-meta">Deliver to {o.deliveryLocation} · {new Date(o.createdAt).toLocaleString()}</span>
              <ul className="order-items">
                {o.items.map((i) => (
                  <li key={i.productId} className="order-item">
                    <span className="order-item-name"><strong>{i.quantity} × {i.name}</strong> <span className="muted">{i.brand} · {i.sku}</span></span>
                    <span className="record-meta">
                      {money(i.unitPriceMinor, o.currency, o.exponent)} each
                      {i.progress ? ` · ${i.progress === "delivered" ? "Delivered" : "Ready"}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SourcingShop({ tenantId }: { tenantId: Id<"tenants"> }) {
  const data = useQuery(api.sourcing.catalogue, { tenantId });
  const place = useMutation(api.sourcing.placeOrder);
  const wallet = useQuery(api.wallets.myWallet, {});
  const router = useRouter();
  const [pay, setPay] = useState<"checkout" | "wallet">("checkout");
  const [search, setSearch] = useState("");
  const [brand, setBrand] = useState("");
  const [onlyPriced, setOnlyPriced] = useState(true);
  const [shown, setShown] = useState(PAGE);
  const [basket, setBasket] = useState<Basket>({});
  const [location, setLocation] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => setBasket(readBasket()), []);
  useEffect(() => {
    try {
      localStorage.setItem(BASKET_KEY, JSON.stringify(basket));
    } catch {
      // Storage unavailable: the basket lasts for this visit only.
    }
  }, [basket]);

  const brands = useMemo(() => [...new Set((data?.products ?? []).map((p) => p.brand))].sort(), [data]);
  if (!data) return <p className="muted">Loading the Sourcing shop…</p>;

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const list = data.products.filter(
    (p) =>
      (!onlyPriced || p.sourcePriceMinor !== null) &&
      (!brand || p.brand === brand) &&
      words.every((w) => `${p.name} ${p.brand} ${p.model} ${p.sku} ${p.category}`.toLowerCase().includes(w))
  );
  const byId = new Map(data.products.map((p) => [p.id as string, p]));
  const lines = Object.entries(basket)
    .map(([id, quantity]) => ({ item: byId.get(id), quantity }))
    .filter((l): l is { item: Item; quantity: number } => Boolean(l.item && l.item.sourcePriceMinor !== null && l.quantity > 0));
  const total = lines.reduce((s, l) => s + (l.item.sourcePriceMinor ?? 0) * l.quantity, 0);
  const setQty = (id: string, quantity: number) =>
    setBasket((b) => {
      const next = { ...b };
      if (quantity > 0) next[id] = Math.min(quantity, 10_000);
      else delete next[id];
      return next;
    });

  return (
    <>
      <section className="workspace-section">
        <h2>Sourcing shop</h2>
        <p className="hint">
          Buy stock at the source price: the brand manager&apos;s distribution price plus our {data.marginPercent}% source margin. The public
          shop price is shown beside it. Orders are paid up front (MicroPay) before delivery; we confirm the payment, then the nearest
          supplier with stock delivers.
        </p>
        {data.admin ? <MarginSetting tenantId={tenantId} percent={data.marginPercent} /> : null}
        <div className="filter-row">
          <label className="visually-hidden" htmlFor="source-search">Search products</label>
          <input id="source-search" className="shop-search" type="search" placeholder="Search: e.g. Deye 5kW, lithium 200Ah" value={search} onChange={(e) => { setSearch(e.target.value); setShown(PAGE); }} />
          <label htmlFor="source-brand">Brand</label>
          <select id="source-brand" value={brand} onChange={(e) => { setBrand(e.target.value); setShown(PAGE); }}>
            <option value="">All brands</option>
            {brands.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          <label className="check-label">
            <input type="checkbox" checked={onlyPriced} onChange={(e) => { setOnlyPriced(e.target.checked); setShown(PAGE); }} /> Only items with a source price
          </label>
        </div>
        {list.length === 0 ? <p className="muted">No products match.</p> : null}
        <ul className="shop-grid source-grid">
          {list.slice(0, shown).map((p) => {
            const inBasket = basket[p.id] ?? 0;
            return (
              <li key={p.id} className="record-card source-card">
                {p.imageUrl ? <img className="source-photo" src={p.imageUrl} alt={p.name} loading="lazy" /> : null}
                <div>
                  <span className="record-title">{p.name}</span>
                  <span className="record-meta">{p.brand} · {p.model} · {p.sku}</span>
                  <span className="pill-row">
                    {p.inStock ? <span className="pill pill-ok">In stock</span> : <span className="pill pill-warn">Not in stock</span>}
                  </span>
                  <dl className="spec-list source-prices">
                    <div><dt>Source price</dt><dd><strong>{p.sourcePriceMinor !== null ? money(p.sourcePriceMinor, data.currency, data.exponent) : "No source price yet"}</strong></dd></div>
                    <div><dt>Public shop price</dt><dd>{p.shopPriceMinor !== null ? money(p.shopPriceMinor, data.currency, data.exponent) : "—"}</dd></div>
                    {p.warrantyMonths !== null ? <div><dt>Warranty</dt><dd>{p.warrantyMonths} months</dd></div> : null}
                  </dl>
                  {p.sourcePriceMinor !== null && !data.admin ? (
                    inBasket ? (
                      <div className="record-actions">
                        <button type="button" className="button button-small button-secondary" aria-label={`One fewer ${p.name}`} onClick={() => setQty(p.id, inBasket - 1)}>−</button>
                        <input aria-label={`How many ${p.name}`} type="number" min={1} max={10000} value={inBasket} onChange={(e) => setQty(p.id, Math.floor(Number(e.target.value) || 0))} style={{ width: 80 }} />
                        <button type="button" className="button button-small button-secondary" aria-label={`One more ${p.name}`} onClick={() => setQty(p.id, inBasket + 1)}>+</button>
                      </div>
                    ) : (
                      <button type="button" className="button button-small" onClick={() => setQty(p.id, 1)}>Add to source order</button>
                    )
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
        {list.length > shown ? (
          <button type="button" className="button button-secondary" onClick={() => setShown(shown + PAGE)}>Show more ({list.length - shown} left)</button>
        ) : null}
      </section>

      {!data.admin ? (
        <section className="workspace-section">
          <h2>Source order</h2>
          {lines.length === 0 ? (
            <p className="muted">Nothing added yet. Tap Add to source order on the items you want to stock.</p>
          ) : (
            <form
              className="panel-form"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setNotice(null);
                try {
                  const r = await place({
                    tenantId,
                    items: lines.map((l) => ({ productId: l.item.id, quantity: l.quantity })),
                    deliveryLocation: location,
                    note: note || undefined,
                    pay
                  });
                  setBasket({});
                  setNote("");
                  if (r.plan) {
                    router.push(`/pay/${r.plan.planId}?k=${r.plan.accessKey}`);
                    return;
                  }
                  setNotice({
                    ok: true,
                    text: r.paidFromWallet
                      ? `Order ${r.number} placed and paid from your wallet (${money(r.totalMinor, data.currency, data.exponent)}). We deliver it now.`
                      : `Order ${r.number} placed for ${money(r.totalMinor, data.currency, data.exponent)}. Pay 100% to Solar Switch with reference ${r.number}; we deliver once a finance agent confirms it.`
                  });
                } catch (err) {
                  setNotice({ ok: false, text: errorMessage(err) });
                } finally {
                  setBusy(false);
                }
              }}
            >
              <ul className="order-items">
                {lines.map((l) => (
                  <li key={l.item.id} className="order-item">
                    <span className="order-item-name"><strong>{l.quantity} × {l.item.name}</strong> <span className="muted">{l.item.brand}</span></span>
                    <span className="record-meta">
                      {money((l.item.sourcePriceMinor ?? 0) * l.quantity, data.currency, data.exponent)}
                      {" "}<button type="button" className="link-button" onClick={() => setQty(l.item.id, 0)}>Remove</button>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="order-totals">Total <strong>{money(total, data.currency, data.exponent)}</strong></p>
              <label htmlFor="source-location">Deliver to (town and place)</label>
              <input id="source-location" required maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Gulu, Main Street shop" />
              <label htmlFor="source-note">Note (optional)</label>
              <input id="source-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              <fieldset className="choice-row">
                <legend>How to pay</legend>
                <label><input type="radio" name="source-pay" checked={pay === "checkout"} onChange={() => setPay("checkout")} /> Pay 100% at checkout</label>
                <label>
                  <input type="radio" name="source-pay" checked={pay === "wallet"} disabled={!wallet || wallet.available < total} onChange={() => setPay("wallet")} /> Pay from my wallet
                  {wallet ? <span className="muted"> ({money(wallet.available, data.currency, data.exponent)} available{wallet.available < total ? ", not enough" : ""})</span> : null}
                </label>
              </fieldset>
              <button className="button" type="submit" disabled={busy}>{busy ? "Placing…" : pay === "wallet" ? "Pay from wallet and order" : "Order and pay 100%"}</button>
            </form>
          )}
          {notice ? <p className={notice.ok ? "form-success" : "auth-message"} role="status">{notice.text}</p> : null}
        </section>
      ) : null}
      {!data.admin ? <MyOrders tenantId={tenantId} /> : null}
    </>
  );
}

export default function SourcingPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Sourcing shop" allowedRoles={["reseller", "super_admin"]}>
        {(company) => <SourcingShop tenantId={company.tenantId} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
