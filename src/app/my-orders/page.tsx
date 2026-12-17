"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";

import { CustomerShell } from "@/components/CustomerShell";
import { useT, type MessageKey } from "@/lib/i18n";
import { LogoLoader } from "@/components/LogoLoader";

type Order = FunctionReturnType<typeof api.shop.myOrders>[number];
type Item = Order["items"][number];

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

function OrderCard({ order }: { order: Order }) {
  const t = useT();
  const [reporting, setReporting] = useState<string | null>(null);
  return (
    <li className="record-card order-card">
      <div>
        <span className="record-title">
          {new Date(order.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} ·{" "}
          {money(order.totalMinor, order.currency, order.exponent)}{" "}
          <span className={order.status === "confirmed" ? "pill pill-info" : "pill pill-warn"}>{t(`orders.status.${order.status}` as MessageKey)}</span>
        </span>
        <span className="record-meta">{t("orders.deliverTo", { place: order.deliveryLocation })}</span>
        <ul className="order-lines">
          {order.items.map((item) => (
            <li key={item.productId}>
              <strong>{item.quantity} × {item.name}</strong> <span className="muted">({item.brand} {item.model})</span>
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
  const ready = Boolean(me?.signedIn && me.account);
  const orders = useQuery(api.shop.myOrders, ready ? {} : "skip");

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
        <ul className="record-list">{orders.map((o) => <OrderCard key={o.id} order={o} />)}</ul>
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

