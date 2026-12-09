"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, ROLE_LABELS, errorMessage } from "../workspace";

type Overview = FunctionReturnType<typeof api.suppliers.supplyOverview>;
type Row = Overview["products"][number];
type Filter = "offered" | "noPrice" | "all";

const money = (minor: number | null, currency: string, exponent: number) =>
  minor === null ? "—" : `${currency} ${(minor / 10 ** exponent).toLocaleString("en-US", { maximumFractionDigits: exponent })}`;

const percent = (price: number | null, cost: number | null) =>
  price === null || cost === null || price <= 0 ? null : Math.round(((price - cost) / price) * 1000) / 10;

/** One product: every supplier's offer, and the shop price the super admin sets. */
/** "7 Dec 2026, 14:32" in the viewer's time. */
function whenText(at: number) {
  return new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function ProductOffers({ row, data }: { row: Row; data: Overview }) {
  const setPrice = useMutation(api.stock.setSellingPrice);
  const [price, setPriceText] = useState(row.shopPriceMinor !== null ? String(row.shopPriceMinor / 10 ** data.exponent) : "");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(clear: boolean) {
    setNotice(null);
    try {
      const value = clear ? null : Number(price.replace(/,/g, ""));
      if (value !== null && (!Number.isFinite(value) || value <= 0)) throw new Error("Enter a price above 0.");
      const result = await setPrice({ productId: row.id as Id<"products">, price: value });
      setNotice({ ok: true, text: !result.changed ? "Nothing changed." : clear ? "The price now comes from the company cost and margin." : "Shop price saved. The shop shows it now." });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error && !("data" in e) ? e.message : errorMessage(e) });
    }
  }

  return (
    <div className="brand-editor">
      {row.offers.length === 0 ? (
        <p className="muted">No supplier has given a cost or stock for this item, and the company has no cost or stock for it.</p>
      ) : (
        <div className="table-scroll">
          <table className="estimate-table">
            <thead>
              <tr><th>Supplier</th><th>Distribution price each</th><th>Margin at shop price</th><th>Pieces</th><th>Where</th></tr>
            </thead>
            <tbody>
              {row.offers.map((o, index) => {
                const pct = o.currency === data.currency ? percent(row.shopPriceMinor, o.costMinor) : null;
                return (
                  <tr key={o.supplierUserId ?? "company"}>
                    <td>
                      {o.name}
                      {o.role ? <span className="muted"> · {ROLE_LABELS[o.role] ?? o.role}</span> : null}
                      {index === 0 && o.costMinor !== null ? <span className="pill pill-ok"> cheapest</span> : null}
                    </td>
                    <td>
                      {o.costMinor !== null && o.currency ? money(o.costMinor, o.currency, data.exponent) : "not given"}
                      {o.costSetAt ? <span className="muted cost-when">Entered {whenText(o.costSetAt)}{o.costSource ? ` · ${o.costSource}` : ""}</span> : null}
                    </td>
                    <td>
                      {pct !== null && row.shopPriceMinor !== null && o.costMinor !== null
                        ? <>{money(row.shopPriceMinor - o.costMinor, data.currency, data.exponent)} <span className={pct < 0 ? "pill pill-warn" : "muted"}>({pct}%)</span></>
                        : "—"}
                    </td>
                    <td>{o.uncounted ? (o.onHand > 0 ? `${o.onHand} + not counted` : "In stock, not counted") : o.onHand}</td>
                    <td>{o.locations.map((l) => `${l.kind === "shop" ? "🏪" : "🏭"} ${l.name}${l.location ? `, ${l.location}` : ""}: ${l.uncounted && l.onHand === 0 ? "in stock, not counted" : l.onHand}`).join("; ") || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <h4>Shop price</h4>
      <div className="upload-row">
        <label className="visually-hidden" htmlFor={`sp-${row.id}`}>Shop price ({data.currency})</label>
        <input id={`sp-${row.id}`} inputMode="decimal" placeholder={`Price in ${data.currency}`} value={price} onChange={(e) => setPriceText(e.target.value)} />
        <button type="button" className="button button-small" onClick={() => void save(false)}>Save shop price</button>
        {row.fixedPrice ? <button type="button" className="button button-small button-secondary" onClick={() => void save(true)}>Use company cost and margin</button> : null}
      </div>
      {notice ? <p className={notice.ok ? "form-success" : "auth-message"} role="status">{notice.text}</p> : null}
    </div>
  );
}

function SupplierPrices({ tenantId }: { tenantId: Id<"tenants"> }) {
  const data = useQuery(api.suppliers.supplyOverview, { tenantId });
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("offered");
  const [openId, setOpenId] = useState<string | null>(null);
  if (!data) return <p className="muted">Loading supplier prices…</p>;

  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const offered = (r: Row) => r.suppliers > 0;
  const shown = data.products.filter((r) =>
    (filter === "all" || (filter === "offered" ? offered(r) : r.shopPriceMinor === null)) &&
    words.every((w) => `${r.name} ${r.brand} ${r.model} ${r.sku} ${r.category}`.toLowerCase().includes(w))
  );

  return (
    <section className="workspace-section">
      <h2>Supplier prices</h2>
      <p className="hint">
        What each brand manager and distributor charges the app, how many pieces they have and where, next to the company&apos;s own stock and
        cost. Set the shop price here. Suppliers see only their own cost; customers see only the shop price.
      </p>
      <div className="quick-row" role="radiogroup" aria-label="Show products">
        {([["offered", `Offered by suppliers (${data.products.filter(offered).length})`], ["noPrice", "No shop price yet"], ["all", "All products"]] as const).map(([value, label]) => (
          <button key={value} type="button" role="radio" aria-checked={filter === value} className={`chip ${filter === value ? "chip-on" : ""}`} onClick={() => setFilter(value)}>
            {label}
          </button>
        ))}
      </div>
      <div className="upload-row">
        <label className="visually-hidden" htmlFor="sp-search">Search</label>
        <input id="sp-search" className="catalogue-search" type="search" placeholder="Search name, brand, model or SKU" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <p className="muted">{shown.length} product{shown.length === 1 ? "" : "s"}</p>
      <ul className="record-list">
        {shown.map((r) => {
          const pct = percent(r.shopPriceMinor, r.lowestCostMinor);
          return (
            <li key={r.id}>
              <div className="record-card">
                <div>
                  <span className="record-title">{r.name}</span>
                  <span className="record-meta">{r.brand} · {r.model} · {r.sku} · {r.category}</span>
                  <span className="record-meta">
                    Shop price <strong>{money(r.shopPriceMinor, data.currency, data.exponent)}</strong>
                    {" · "}cheapest distribution price {money(r.lowestCostMinor, data.currency, data.exponent)}
                    {r.lowestFrom ? ` from ${r.lowestFrom.name}${r.lowestFrom.setAt ? `, entered ${whenText(r.lowestFrom.setAt)}` : ""}` : ""}
                    {pct !== null ? <> · margin <span className={pct < 0 ? "pill pill-warn" : ""}>{pct}%</span></> : null}
                  </span>
                  <span className="record-meta">
                    {r.suppliers} supplier{r.suppliers === 1 ? "" : "s"} · {r.uncounted && r.onHand === 0 ? "in stock, not counted" : `${r.onHand} piece${r.onHand === 1 ? "" : "s"} in stock${r.uncounted ? " + some not counted" : ""}`}
                  </span>
                </div>
                <div className="record-actions">
                  <button type="button" className="button button-small button-secondary" aria-expanded={openId === r.id} onClick={() => setOpenId(openId === r.id ? null : r.id)}>
                    {openId === r.id ? "Close" : "Compare & price"}
                  </button>
                </div>
              </div>
              {openId === r.id ? <ProductOffers row={r} data={data} /> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function SupplierPricesPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Supplier prices" allowedRoles={["super_admin", "inventory_admin"]}>
        {(company) => <SupplierPrices tenantId={company.tenantId} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
