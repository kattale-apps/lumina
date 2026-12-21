"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { loadIntoBasket } from "@/lib/basket";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";

import { CustomerShell } from "@/components/CustomerShell";
import { useT, type MessageKey } from "@/lib/i18n";
import { LogoLoader } from "@/components/LogoLoader";

type Order = FunctionReturnType<typeof api.shop.myOrders>[number];
type Item = Order["items"][number];
type PayState = NonNullable<Order["payment"]>["state"];

const PAY_PILL: Record<PayState, string> = {
  paid: "pill pill-ok",
  not_paid: "pill pill-warn",
  part_paid: "pill pill-warn",
  fee_unpaid: "pill pill-warn",
  applying: "pill pill-info",
  on_plan: "pill pill-info",
  saving: "pill pill-info",
  closed: "pill pill-muted"
};

/** Still waiting for the buyer to pay, with somewhere to go to pay. */
const toFinish = (o: Order) => o.status !== "cancelled" && Boolean(o.payment?.link) && o.payment!.state !== "paid" && o.payment!.state !== "applying";

/** Not paid yet: one line each, how much is due, and the button to finish paying. */
function NotPaid({ orders, onChange }: { orders: Order[]; onChange: (order: Order) => void }) {
  const t = useT();
  if (!orders.length) return null;
  return (
    <section className="unpaid-box" aria-labelledby="unpaid-title">
      <h2 id="unpaid-title">{t("orders.unpaidTitle")}</h2>
      <p className="hint">{t("orders.unpaidHint")}</p>
      <ul className="unpaid-list">
        {orders.map((o) => {
          const pay = o.payment!;
          const due = pay.state === "saving" ? 0 : pay.dueMinor;
          return (
            <li key={o.id} className="unpaid-row">
              <span className="unpaid-what">
                <strong>{t("orders.number", { number: o.number })}</strong>
                <span className="record-meta">
                  {t(`orders.pay.${pay.state}` as MessageKey)}
                  {o.placedFor ? ` · ${t("orders.placedFor", { name: o.placedFor })}` : ""}
                </span>
              </span>
              <span className="unpaid-actions">
                <Link className="button button-small" href={pay.link!}>
                  {pay.state === "saving" ? t("orders.toWallet") : t("orders.continuePay", { amount: money(due, o.currency, o.exponent) })}
                </Link>
                {o.changeable ? <button type="button" className="button button-small button-secondary" onClick={() => onChange(o)}>✏️ {t("orders.change")}</button> : null}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Page({ children, signedIn }: { children: ReactNode; signedIn?: boolean }) {
  return <CustomerShell signedIn={signedIn}>{children}</CustomerShell>;
}

const money = (minor: number, currency: string, exponent: number) =>
  `${currency} ${(minor / 10 ** exponent).toLocaleString("en-US", { maximumFractionDigits: exponent })}`;

/** Describe the problem; it is recorded and WhatsApp opens to the brand's technician with the details. */
function ReportProblem({ order, item, onDone }: { order: Order; item: Item; onDone: () => void }) {
  const t = useT();
  const report = useMutation(api.support.reportIssue);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<FunctionReturnType<typeof api.support.reportIssue> | null>(null);

  if (sent) {
    return (
      <div className="report-box">
        <p className="form-success" role="status">{t("orders.reportSaved", { reference: sent.reference })}</p>
        {sent.whatsapp ? (
          <a className="button whatsapp-button" href={`https://wa.me/${sent.whatsapp}?text=${encodeURIComponent(sent.text)}`} target="_blank" rel="noreferrer">
            💬 {t("orders.sendWhatsapp", { name: sent.sentToName ?? "" })}
          </a>
        ) : (
          <p className="muted">{t("orders.noWhatsapp")}</p>
        )}
        <button type="button" className="link-button" onClick={onDone}>{t("common.close")}</button>
      </div>
    );
  }
  return (
    <div className="report-box">
      <label htmlFor={`problem-${order.id}-${item.productId}`}>{t("orders.whatIsWrong", { name: item.name })}</label>
      <textarea
        id={`problem-${order.id}-${item.productId}`}
        rows={3}
        maxLength={1000}
        value={text}
        placeholder={t("orders.problemPlaceholder")}
        onChange={(e) => setText(e.target.value)}
      />
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      <div className="record-actions">
        <button
          type="button"
          className="button button-small"
          disabled={busy || !text.trim()}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              setSent(await report({ orderId: order.id, productId: item.productId, description: text }));
            } catch (e) {
              const data = (e as { data?: unknown }).data;
              setError(typeof data === "string" ? data : t("common.genericError"));
            } finally {
              setBusy(false);
            }
          }}
        >{busy ? t("common.pleaseWait") : t("orders.sendReport")}</button>
        <button type="button" className="button button-small button-secondary" onClick={onDone}>{t("common.cancel")}</button>
      </div>
    </div>
  );
}

/**
 * Puts an order's items in the shop basket, which opens: to change an order not finished yet (the
 * changed order replaces it), or to order again (add, remove or change amounts first).
 */
function useToBasket() {
  const router = useRouter();
  return (order: Order, change: boolean) => {
    loadIntoBasket(
      order.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      change ? { orderId: order.id, number: order.number, deliveryLocation: order.deliveryLocation, note: "" } : null
    );
    router.push("/shop?basket=open");
  };
}

function OrderCard({ order }: { order: Order }) {
  const t = useT();
  const send = useToBasket();
  const [reporting, setReporting] = useState<string | null>(null);
  const toBasket = (change: boolean) => send(order, change);
  // Not finished (not paid, or paying): its items can change. Finished: order it again instead.
  const unfinished = order.changeable || toFinish(order);
  return (
    <li className="record-card order-card">
      <div className="order-card-body">
        <div className="order-card-head">
          <span className="record-title">{t("orders.number", { number: order.number })}</span>
          <span className={order.status === "confirmed" ? "pill pill-info" : order.status === "cancelled" ? "pill pill-muted" : "pill pill-warn"}>{t(`orders.status.${order.status}` as MessageKey)}</span>
        </div>
        <span className="record-meta">{new Date(order.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
        {order.placedFor ? <span className="record-meta">{t("orders.placedFor", { name: order.placedFor })}</span> : null}
        {order.payment && order.status !== "cancelled" ? (
          <span className="order-pay">
            <span className={PAY_PILL[order.payment.state]}>{t(`orders.pay.${order.payment.state}` as MessageKey)}</span>
            {order.payment.state === "part_paid" ? (
              <span className="record-meta">{t("orders.paidOf", { paid: money(order.payment.paidMinor, order.currency, order.exponent), total: money(order.payment.amountMinor, order.currency, order.exponent) })}</span>
            ) : null}
          </span>
        ) : null}
        <ul className="order-items">
          {order.items.map((item) => (
            <li key={item.productId}>
              <span className="order-item-line">
                <strong>{item.quantity}{item.perMetre ? " m" : ""} × {item.name}</strong>
                <span>{money(item.unitPriceMinor * item.quantity, order.currency, order.exponent)}</span>
              </span>
              <span className="muted">{item.brand} {item.model}</span>
              <span className="record-meta">
                {item.warrantyMonths ? t("orders.warranty", { months: item.warrantyMonths }) : t("orders.noWarranty")}
              </span>
              {item.support ? (
                <span className="record-meta">
                  💬 {item.support === "technician" ? t("orders.supportTechnician", { brand: item.brand }) : t("orders.supportCare")}
                </span>
              ) : null}
              {order.status !== "cancelled" ? (
                reporting === item.productId ? (
                  <ReportProblem order={order} item={item} onDone={() => setReporting(null)} />
                ) : (
                  <button type="button" className="button button-small button-secondary" onClick={() => setReporting(item.productId)}>
                    🛠️ {t("orders.report")}
                  </button>
                )
              ) : null}
            </li>
          ))}
        </ul>
        <p className="order-total">{t("orders.total", { amount: money(order.totalMinor, order.currency, order.exponent) })}</p>
        <span className="record-meta">{t("orders.deliverTo", { place: order.deliveryLocation })}</span>
        <div className="record-actions">
          {toFinish(order) ? (
            <Link className="button button-small" href={order.payment!.link!}>
              {order.payment!.state === "saving" ? t("orders.toWallet") : t("orders.continuePay", { amount: money(order.payment!.dueMinor, order.currency, order.exponent) })}
            </Link>
          ) : null}
          {order.changeable ? <button type="button" className="button button-small button-secondary" onClick={() => toBasket(true)}>✏️ {t("orders.change")}</button> : null}
          {!unfinished ? <button type="button" className="button button-small" onClick={() => toBasket(false)}>🔁 {t("orders.orderAgain")}</button> : null}
        </div>
        {order.changeable ? <p className="hint">{t("orders.changeHint")}</p> : null}
        {!unfinished ? <p className="hint">{t("orders.againHint")}</p> : null}
      </div>
    </li>
  );
}

function Problems() {
  const t = useT();
  const issues = useQuery(api.support.myIssues, {});
  if (!issues || issues.length === 0) return null;
  return (
    <section className="workspace-section">
      <h2>{t("orders.problemsTitle")}</h2>
      <ul className="record-list">
        {issues.map((i) => (
          <li key={i.id} className="record-card">
            <div>
              <span className="record-title">
                {i.brand} {i.productName}{" "}
                <span className={i.status === "resolved" ? "pill pill-info" : "pill pill-warn"}>{t(`orders.problem.${i.status}` as MessageKey)}</span>
              </span>
              <span className="record-meta">{t("orders.problemRef", { reference: i.reference, date: new Date(i.createdAt).toLocaleDateString("en-GB") })}{i.sentToName ? ` · ${i.sentToName}` : ""}</span>
              <span className="record-meta">{i.description}</span>
              {i.staffNote ? <span className="record-meta"><strong>{t("orders.reply")}</strong> {i.staffNote}</span> : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function MyOrders() {
  const t = useT();
  const me = useQuery(api.shop.myAccount, {});
  // Staff without a customer account still see the orders they placed.
  const ready = Boolean(me?.signedIn);
  const orders = useQuery(api.shop.myOrders, ready ? {} : "skip");
  const toBasket = useToBasket();

  if (me === undefined) return <Page><LogoLoader /></Page>;
  if (!me.signedIn) {
    return (
      <Page>
        <h1>{t("orders.title")}</h1>
        <p>{t("orders.signedOut")}</p>
        <Link className="button button-secondary" href="/sign-in">{t("common.signIn")}</Link>
      </Page>
    );
  }
  return (
    <Page signedIn>
      <h1>{t("orders.title")}</h1>
      <p className="muted">{t("orders.intro")}</p>
      {orders === undefined && ready ? <LogoLoader variant="inline" /> : null}
      {!ready || (orders && orders.length === 0) ? (
        <>
          <p className="muted">{t("orders.none")}</p>
          <Link className="button" href="/shop">{t("orders.toShop")}</Link>
        </>
      ) : null}
      {orders && orders.length > 0 ? (
        <>
          <NotPaid orders={orders.filter(toFinish)} onChange={(o) => toBasket(o, true)} />
          <ul className="record-list">{orders.map((o) => <OrderCard key={o.id} order={o} />)}</ul>
        </>
      ) : null}
      {ready ? <Problems /> : null}
    </Page>
  );
}

export default function MyOrdersPage() {
  const t = useT();
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <h1>{t("common.unavailable")}</h1>
          <p>{t("common.tryLater")}</p>
        </section>
      </main>
    );
  }
  return <MyOrders />;
}

