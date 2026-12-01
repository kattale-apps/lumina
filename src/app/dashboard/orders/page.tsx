"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";

const STATUS_LABEL = { new: "New", confirmed: "Confirmed", cancelled: "Cancelled" } as const;
type Filter = "open" | "mine" | "unclaimed" | "all";

const money = (minor: number, currency: string, exponent: number) =>
  `${currency} ${(minor / 10 ** exponent).toLocaleString("en-US", { maximumFractionDigits: exponent })}`;

function OrderList({ tenantId, role }: { tenantId: Id<"tenants">; role: string }) {
  const orders = useQuery(api.shop.listOrders, { tenantId });
  const setStatus = useMutation(api.shop.setOrderStatus);
  const claim = useMutation(api.shop.claimOrder);
  const release = useMutation(api.shop.releaseOrder);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("open");

  if (!orders) return <p className="muted">Loading orders…</p>;

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const shown = orders.filter((o) =>
    filter === "all" ? true
      : filter === "mine" ? o.claimedByMe
      : filter === "unclaimed" ? o.status === "new" && o.claims.length === 0
      : o.status === "new"
  );
  const unclaimed = orders.filter((o) => o.status === "new" && o.claims.length === 0).length;

  return (
    <section className="workspace-section">
      <h2>Shop orders</h2>
      <p className="hint">
        {role === "super_admin"
          ? "Every order placed in the shop."
          : "Orders that include your brands. You see only your brands' items; items of other brands in the same order are handled by their teams."}{" "}
        Tap <strong>I&apos;ll handle this</strong> so your team knows who is on it, and call the customer before you confirm.
      </p>
      <div className="quick-row" role="radiogroup" aria-label="Show orders">
        {([["open", "New"], ["unclaimed", `Nobody handling (${unclaimed})`], ["mine", "Mine"], ["all", "All"]] as const).map(([value, label]) => (
          <button key={value} type="button" role="radio" aria-checked={filter === value} className={`chip ${filter === value ? "chip-on" : ""}`} onClick={() => setFilter(value)}>
            {label}
          </button>
        ))}
      </div>
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      {shown.length === 0 ? <p className="muted">No orders here.</p> : null}
      <ul className="record-list">
        {shown.map((o) => (
          <li key={o.id}>
            <div className="record-card order-card">
              <div>
                <span className="record-title">
                  {o.originator.name} · <a href={`tel:${o.originator.phone}`}>{o.originator.phone}</a>{" "}
                  <span className={o.status === "new" ? "pill pill-warn" : "pill pill-info"}>{STATUS_LABEL[o.status]}</span>
                </span>
                <span className="record-meta">
                  {o.originator.kind === "customer"
                    ? `Customer account${o.originator.email ? ` · ${o.originator.email}` : ""}`
                    : o.originator.kind === "staff"
                      ? `Placed by ${o.originator.staffName} (staff) for the customer`
                      : "Guest order (no account)"}
                </span>
                <span className="record-meta">
                  Deliver to {o.deliveryLocation} · {new Date(o.createdAt).toLocaleString()}
                </span>
                <ul className="order-lines">
                  {o.items.map((i) => (
                    <li key={i.productId}>
                      {i.quantity} × {i.name} <span className="muted">({i.brand} · {i.sku})</span> · {money(i.unitPriceMinor * i.quantity, o.currency, o.exponent)}
                    </li>
                  ))}
                </ul>
                <span className="record-meta">
                  {o.otherItems > 0
                    ? `Your items: ${money(o.totalMinor, o.currency, o.exponent)} · plus ${o.otherItems} item${o.otherItems === 1 ? "" : "s"} of other brands (order total ${money(o.orderTotalMinor, o.currency, o.exponent)})`
                    : `Total ${money(o.totalMinor, o.currency, o.exponent)}`}
                </span>
                {o.note ? <span className="record-meta">Note: {o.note}</span> : null}
                <span className="record-meta">
                  {o.claims.length === 0
                    ? "Nobody is handling this yet."
                    : `Handled by ${o.claims.map((c) => `${c.isMe ? "you" : c.name} (${c.brands.join(", ")})`).join("; ")}`}
                </span>
              </div>
              <div className="record-actions">
                {o.claimedByMe ? (
                  <button className="button button-small button-secondary" type="button" onClick={() => run(() => release({ tenantId, orderId: o.id }))}>Hand back</button>
                ) : (
                  <button className="button button-small" type="button" onClick={() => run(() => claim({ tenantId, orderId: o.id }))}>I&apos;ll handle this</button>
                )}
                {o.status !== "confirmed" ? (
                  <button className="button button-small button-secondary" type="button" onClick={() => run(() => setStatus({ tenantId, orderId: o.id, status: "confirmed" }))}>Confirm</button>
                ) : null}
                {o.status !== "cancelled" ? (
                  <button className="button button-small button-secondary" type="button" onClick={() => run(() => setStatus({ tenantId, orderId: o.id, status: "cancelled" }))}>Cancel</button>
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function OrdersPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Shop orders" allowedRoles={["super_admin", "brand_manager", "sales_manager", "sales_agent"]}>
        {(company) => <OrderList tenantId={company.tenantId} role={company.role} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
