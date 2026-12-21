"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, ROLE_LABELS, errorMessage } from "../workspace";
import { ContactNumber } from "@/components/ContactReveal";
import { useStaffRole } from "@/components/StaffFrame";

type Listing = FunctionReturnType<typeof api.shop.listOrders>;
type AdminOrder = Extract<Listing, { admin: true }>["orders"][number];
type MyOrder = Listing["mine"][number];
type Staff = FunctionReturnType<typeof api.staff.listStaff>;

const STATUS_LABEL = { new: "New", confirmed: "Confirmed", cancelled: "Cancelled" } as const;
const PROGRESS_LABEL = { ready: "Ready", delivered: "Delivered" } as const;
type Filter = "open" | "unpaid" | "unassigned" | "all";

type Payment = NonNullable<AdminOrder["payment"]>;
const PAY_LABEL: Record<Payment["state"], string> = {
  paid: "Paid",
  not_paid: "Not paid yet",
  part_paid: "Part paid",
  fee_unpaid: "Application fee not paid",
  applying: "Waiting for the financier",
  on_plan: "Paying off a plan",
  saving: "Saving up",
  closed: "Payment closed"
};
const PAY_PILL: Record<Payment["state"], string> = {
  paid: "pill pill-ok",
  not_paid: "pill pill-warn",
  part_paid: "pill pill-warn",
  fee_unpaid: "pill pill-warn",
  applying: "pill pill-info",
  on_plan: "pill pill-info",
  saving: "pill pill-info",
  closed: "pill pill-muted"
};
/** Waiting for the customer to pay (the "Not paid yet" filter). */
const unpaid = (o: AdminOrder) => o.status !== "cancelled" && o.payment !== null && ["not_paid", "part_paid", "fee_unpaid"].includes(o.payment.state);

const money = (minor: number, currency: string, exponent: number) =>
  `${currency} ${(minor / 10 ** exponent).toLocaleString("en-US", { maximumFractionDigits: exponent })}`;

function useRun() {
  const [error, setError] = useState<string | null>(null);
  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return { error, run };
}

function ProgressPill({ progress }: { progress: "ready" | "delivered" | null }) {
  if (!progress) return <span className="pill pill-warn">Not ready</span>;
  return <span className={progress === "delivered" ? "pill pill-ok" : "pill pill-info"}>{PROGRESS_LABEL[progress]}</span>;
}

/** The items the super admin gave the viewer: order number, cost, where to deliver. No shop price. */
function MyItems({ tenantId, orders }: { tenantId: Id<"tenants">; orders: MyOrder[] }) {
  const setProgress = useMutation(api.shop.setItemProgress);
  const { error, run } = useRun();
  return (
    <section className="workspace-section">
      <h2>My order items</h2>
      <p className="hint">Items of shop orders the super admin gave you to handle. Mark each one ready, then delivered.</p>
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      {orders.length === 0 ? <p className="muted">Nothing given to you yet.</p> : null}
      <ul className="record-list">
        {orders.map((o) => (
          <li key={o.id} className="record-card order-card">
            <div>
              <span className="record-title">
                Order {o.number} <span className={o.status === "cancelled" ? "pill pill-warn" : "pill pill-info"}>{STATUS_LABEL[o.status]}</span>
              </span>
              <span className="record-meta">Deliver to Solar Switch · {new Date(o.createdAt).toLocaleString()}</span>
              <ul className="order-lines">
                {o.items.map((i) => (
                  <li key={i.productId}>
                    <strong>{i.quantity} × {i.name}</strong> <span className="muted">({i.brand} · {i.sku})</span> <ProgressPill progress={i.progress} />
                    <br />
                    <span className="record-meta">
                      {i.costMinor !== null && i.currency
                        ? `Cost ${money(i.costMinor, i.currency, o.exponent)} each · ${money(i.costMinor * i.quantity, i.currency, o.exponent)} in all`
                        : "Cost not set yet"}
                    </span>
                    {o.status !== "cancelled" ? (
                      <span className="record-actions">
                        {i.progress !== "ready" && i.progress !== "delivered" ? (
                          <button type="button" className="button button-small" onClick={() => run(() => setProgress({ tenantId, orderId: o.id, productId: i.productId, progress: "ready" }))}>Ready</button>
                        ) : null}
                        {i.progress !== "delivered" ? (
                          <button type="button" className="button button-small" onClick={() => run(() => setProgress({ tenantId, orderId: o.id, productId: i.productId, progress: "delivered" }))}>Delivered</button>
                        ) : null}
                        {i.progress ? (
                          <button type="button" className="button button-small button-secondary" onClick={() => run(() => setProgress({ tenantId, orderId: o.id, productId: i.productId, progress: null }))}>Undo</button>
                        ) : null}
                      </span>
                    ) : null}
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

/** Where each item of an order could come from, cheapest first, with the margin each leaves. */
function CostOptions({ tenantId, order }: { tenantId: Id<"tenants">; order: AdminOrder }) {
  const options = useQuery(api.shop.orderOptions, { tenantId, orderId: order.id });
  const choose = useMutation(api.shop.chooseSource);
  const { error, run } = useRun();
  if (!options) return <p className="muted">Comparing costs…</p>;
  return (
    <div className="panel-form">
      <h4>Cost comparison</h4>
      {options.source ? (
        <p className="hint">
          Reseller order: suppliers in fulfilment order, brand manager first, then distributors, then other resellers (cheapest, then nearest, within each).
          The suggested one is the first with enough stock. Margin is per piece at the source price the reseller paid.
          {options.source.paid ? "" : " Mark the order paid before choosing anyone."}
        </p>
      ) : (
        <p className="hint">Cheapest first. Margin is per piece at the price the customer was given. Choosing a supplier also gives them the item to handle, unless someone has it.</p>
      )}
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      {order.items.map((item) => {
        const line = options.lines.find((l) => l.productId === item.productId);
        return (
          <div key={item.productId}>
            <p className="record-title">
              {item.quantity} × {item.name} <span className="muted">· shop price {money(item.unitPriceMinor, order.currency, order.exponent)} each</span>
            </p>
            {!line || line.options.length === 0 ? (
              <p className="muted">No supplier has given a cost or stock for this item yet.</p>
            ) : (
              <ul className="offer-list">
                    {line.options.map((o, index) => {
                      const chosen = (item.source?.supplierUserId ?? null) === o.supplierUserId && item.source !== null;
                      return (
                        <li key={o.supplierUserId ?? "company"} className={chosen ? "offer-card offer-chosen" : "offer-card"}>
                          <span className="offer-who">
                            {o.name}
                            <span className="muted"> · {o.tier ? `${o.tier} · ` : ""}{o.role ? ROLE_LABELS[o.role] ?? o.role : "Company"}</span>
                            {o.suggested ? <span className="pill pill-ok"> suggested</span> : null}
                            {!options.source && index === 0 && o.costMinor !== null ? <span className="pill pill-ok"> cheapest</span> : null}
                            {o.marginMinor !== null && o.marginMinor < 0 ? <span className="pill pill-warn"> loses money</span> : null}
                          </span>
                          <span className="offer-figures">
                            <span>Distribution price <strong>{o.costMinor !== null && o.currency ? money(o.costMinor, o.currency, options.exponent) : "not given"}</strong></span>
                            <span>Margin each <strong>{o.marginMinor !== null ? money(o.marginMinor, options.currency, options.exponent) : "—"}</strong></span>
                            <span>In stock <strong>{o.uncounted ? (o.onHand > 0 ? `${o.onHand} + not counted` : "yes, not counted") : o.onHand}</strong>{o.enough ? "" : <span className="pill pill-warn"> short</span>}</span>
                          </span>
                          {o.locations.length ? (
                            <ul className="offer-places">
                              {o.locations.map((l) => (
                                <li key={l.warehouseId}>📍 {l.name}{l.location ? `, ${l.location}` : ""}: {l.uncounted && l.onHand === 0 ? "in stock, not counted" : <><strong>{l.onHand}</strong> in stock</>}</li>
                              ))}
                            </ul>
                          ) : <span className="muted">No stock recorded.</span>}
                          <span className="offer-action">
                            {o.locations.length > 1 ? (
                              <select
                                aria-label={`Use ${o.name} from`}
                                value=""
                                onChange={(e) => run(() => choose({ tenantId, orderId: order.id, productId: item.productId, source: { supplierUserId: o.supplierUserId ?? undefined, warehouseId: e.target.value as Id<"warehouses"> } }))}
                              >
                                <option value="">{chosen ? "Chosen · change place" : "Use from…"}</option>
                                {o.locations.map((l) => <option key={l.warehouseId} value={l.warehouseId}>{l.name}</option>)}
                              </select>
                            ) : (
                              <button
                                type="button"
                                className={chosen ? "button button-small button-secondary" : "button button-small"}
                                disabled={chosen}
                                onClick={() => run(() => choose({ tenantId, orderId: order.id, productId: item.productId, source: { supplierUserId: o.supplierUserId ?? undefined } }))}
                              >{chosen ? "Chosen" : "Use"}</button>
                            )}
                          </span>
                        </li>
                      );
                    })}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

function StaffPicker({ staff, value, label, onPick }: { staff: Staff; value: string; label: string; onPick: (userId: Id<"userProfiles"> | null) => void }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onPick(e.target.value ? (e.target.value as Id<"userProfiles">) : null)}>
      <option value="">Nobody</option>
      {staff.map((p) => (
        <option key={p.userId} value={p.userId}>{p.displayName} · {ROLE_LABELS[p.role] ?? p.role}</option>
      ))}
    </select>
  );
}

/** The super admin: every order in full, with cost, margin, source and handler for each item. */
function AdminOrders({ tenantId, orders }: { tenantId: Id<"tenants">; orders: AdminOrder[] }) {
  const staffAll = useQuery(api.staff.listStaff, { tenantId });
  const assign = useMutation(api.shop.assignItems);
  const setStatus = useMutation(api.shop.setOrderStatus);
  const setPaid = useMutation(api.sourcing.setPaid);
  const { error, run } = useRun();
  const [filter, setFilter] = useState<Filter>("open");
  const [comparing, setComparing] = useState<string | null>(null);
  const staff = (staffAll ?? []).filter((p) => p.status === "active");

  const unassigned = (o: AdminOrder) => o.status !== "cancelled" && o.items.some((i) => !i.handler);
  const shown = orders.filter((o) => (filter === "all" ? true : filter === "unassigned" ? unassigned(o) : filter === "unpaid" ? unpaid(o) : o.status === "new"));

  return (
    <section className="workspace-section">
      <h2>App orders</h2>
      <p className="hint">
        Every order placed in the app, by anyone (your own are also under Menu → My orders). Compare suppliers&apos; costs for each item, choose where it comes from, and give each item to someone to
        handle. They see only their own items, with the order number and cost, never the shop price or the customer.
      </p>
      <div className="quick-row" role="radiogroup" aria-label="Show orders">
        {([["open", "New"], ["unpaid", `Not paid yet (${orders.filter(unpaid).length})`], ["unassigned", `Items not given out (${orders.filter(unassigned).length})`], ["all", "All"]] as const).map(([value, label]) => (
          <button key={value} type="button" role="radio" aria-checked={filter === value} className={`chip ${filter === value ? "chip-on" : ""}`} onClick={() => setFilter(value)}>
            {label}
          </button>
        ))}
      </div>
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      {shown.length === 0 ? <p className="muted">No orders here.</p> : null}
      <ul className="record-list">
        {shown.map((o) => {
          const costKnown = o.items.every((i) => i.source?.costMinor != null && i.source.currency === o.currency);
          const cost = o.items.reduce((s, i) => s + (i.source?.costMinor ?? 0) * i.quantity, 0);
          return (
            <li key={o.id}>
              <div className="record-card order-card">
                <div>
                  <span className="record-title">
                    {o.number} · {o.originator.name} · <ContactNumber contactRef={o.originator.contactRef} masked={o.originator.phone} />{" "}
                    <span className={o.status === "new" ? "pill pill-warn" : "pill pill-info"}>{STATUS_LABEL[o.status]}</span>
                    {o.source ? <span className="pill pill-info"> Reseller</span> : null}
                    {o.source ? <span className={o.source.paid ? "pill pill-ok" : "pill pill-warn"}> {o.source.paid ? "Paid" : "Awaiting payment"}</span> : null}
                    {!o.source ? (
                      o.payment ? <span className={PAY_PILL[o.payment.state]}> {PAY_LABEL[o.payment.state]}</span> : <span className="pill pill-muted"> No online payment</span>
                    ) : null}
                  </span>
                  {!o.source && o.payment?.planId ? (
                    <span className="record-meta order-pay-line">
                      {o.payment.categoryLabel} · {money(o.payment.paidMinor, o.currency, o.exponent)} of {money(o.payment.amountMinor, o.currency, o.exponent)} paid
                      {o.payment.dueMinor > 0 && o.payment.state !== "paid" ? ` · ${money(o.payment.dueMinor, o.currency, o.exponent)} due` : ""}
                      {" · "}<a href={`/dashboard/payments/plan?id=${o.payment.planId}`}>Open payment</a>
                    </span>
                  ) : null}
                  <span className="record-meta">
                    {o.source
                      ? `Reseller ${o.source.reseller} buying at the source price${o.source.reference ? ` · payment ref ${o.source.reference}` : ""}`
                      : o.originator.kind === "customer"
                      ? `Customer account${o.originator.email ? ` · ${o.originator.email}` : ""}`
                      : o.originator.kind === "staff_self"
                      ? `Bought by ${o.originator.staffName} (staff) for themselves`
                      : o.originator.kind === "staff"
                        ? `Placed by ${o.originator.staffName} (staff) for the customer`
                        : "Guest order (no account)"}
                    {" · "}Deliver to {o.deliveryLocation} · {new Date(o.createdAt).toLocaleString()}
                  </span>
                  {o.note ? <span className="record-meta">Note: {o.note}</span> : null}
                  <ul className="order-items">
                    {o.items.map((i) => {
                      const margin = i.source?.costMinor != null && i.source.currency === o.currency ? (i.unitPriceMinor - i.source.costMinor) * i.quantity : null;
                      return (
                        <li key={i.productId} className="order-item">
                          <span className="order-item-name"><strong>{i.quantity} × {i.name}</strong> <span className="muted">{i.brand} · {i.sku}</span></span>
                          <span className="offer-figures">
                            <span>{o.source ? "Source price" : "Shop price"} <strong>{money(i.unitPriceMinor * i.quantity, o.currency, o.exponent)}</strong></span>
                            <span>
                              Cost{" "}
                              <strong>
                                {i.source
                                  ? i.source.costMinor !== null && i.source.currency ? money(i.source.costMinor * i.quantity, i.source.currency, o.exponent) : "not given"
                                  : "—"}
                              </strong>
                            </span>
                            <span>Margin <strong>{margin !== null ? money(margin, o.currency, o.exponent) : "—"}</strong></span>
                          </span>
                          <span className="record-meta">
                            From: {i.source ? <>{i.source.name}{i.source.location ? ` · 📍 ${i.source.location}` : ""}</> : "not chosen yet: tap Compare costs"}
                          </span>
                          <span className="order-item-handler">
                            <StaffPicker
                              staff={staff}
                              label={`Who handles ${i.name}`}
                              value={i.handler?.userId ?? ""}
                              onPick={(userId) => run(() => assign({ tenantId, orderId: o.id, productIds: [i.productId], userId }))}
                            />
                            <ProgressPill progress={i.progress} />
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="order-totals">
                    Total <strong>{money(o.totalMinor, o.currency, o.exponent)}</strong>
                    {" · "}cost <strong>{costKnown ? money(cost, o.currency, o.exponent) : "—"}</strong>
                    {" · "}margin <strong>{costKnown ? money(o.totalMinor - cost, o.currency, o.exponent) : "—"}</strong>
                  </p>
                  {comparing === o.id ? <CostOptions tenantId={tenantId} order={o} /> : null}
                </div>
                <div className="record-actions">
                  <button type="button" className="button button-small" onClick={() => setComparing(comparing === o.id ? null : o.id)}>
                    {comparing === o.id ? "Close comparison" : "Compare costs"}
                  </button>
                  <label className="visually-hidden" htmlFor={`all-${o.id}`}>Give every item to</label>
                  <select
                    id={`all-${o.id}`}
                    value=""
                    onChange={(e) => e.target.value && run(() => assign({ tenantId, orderId: o.id, userId: e.target.value as Id<"userProfiles"> }))}
                  >
                    <option value="">Give every item to…</option>
                    {staff.map((p) => <option key={p.userId} value={p.userId}>{p.displayName} · {ROLE_LABELS[p.role] ?? p.role}</option>)}
                  </select>
                  {o.source && o.status !== "cancelled" ? (
                    <button
                      className={o.source.paid ? "button button-small button-secondary" : "button button-small"}
                      type="button"
                      onClick={() => {
                        if (o.source?.paid) {
                          if (window.confirm(`Set ${o.number} back to awaiting payment?`)) run(() => setPaid({ tenantId, orderId: o.id, paid: false }));
                          return;
                        }
                        const reference = window.prompt(`Payment received for ${o.number} (${money(o.totalMinor, o.currency, o.exponent)}). MicroPay reference, if any:`, "");
                        if (reference !== null) run(() => setPaid({ tenantId, orderId: o.id, paid: true, reference }));
                      }}
                    >{o.source.paid ? "Undo paid" : "Mark paid"}</button>
                  ) : null}
                  {o.status !== "confirmed" ? (
                    <button className="button button-small button-secondary" type="button" onClick={() => run(() => setStatus({ tenantId, orderId: o.id, status: "confirmed" }))}>Confirm</button>
                  ) : null}
                  {o.status !== "cancelled" ? (
                    <button className="button button-small button-secondary" type="button" onClick={() => run(() => setStatus({ tenantId, orderId: o.id, status: "cancelled" }))}>Cancel</button>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Orders({ tenantId }: { tenantId: Id<"tenants"> }) {
  const listing = useQuery(api.shop.listOrders, { tenantId });
  if (!listing) return <p className="muted">Loading orders…</p>;
  return (
    <>
      {listing.admin ? <AdminOrders tenantId={tenantId} orders={listing.orders} /> : null}
      {!listing.admin || listing.mine.length > 0 ? <MyItems tenantId={tenantId} orders={listing.mine} /> : null}
    </>
  );
}

export default function OrdersPage() {
  const role = useStaffRole();
  return (
    <ConfiguredOnly>
      <CompanyPage title={role === "super_admin" ? "App orders" : "My order items"}>
        {(company) => <Orders tenantId={company.tenantId} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
