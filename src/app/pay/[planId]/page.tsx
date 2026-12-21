"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { loadIntoBasket } from "@/lib/basket";
import { Component, useEffect, useState, type ReactNode } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CustomerShell } from "@/components/CustomerShell";
import { LogoLoader } from "@/components/LogoLoader";
import { useT, type MessageKey } from "@/lib/i18n";

const money = (minor: number, currency: string, exponent: number) =>
  `${currency} ${(minor / 10 ** exponent).toLocaleString("en-US", { maximumFractionDigits: exponent })}`;

/** The plan's secret key, from the link (?k=…). Read after the page loads. */
function useKey() {
  const [key, setKey] = useState<string | null>(null);
  useEffect(() => {
    setKey(new URLSearchParams(window.location.search).get("k") ?? "");
  }, []);
  return key;
}

function Status({ planId, accessKey }: { planId: Id<"paymentPlans">; accessKey: string }) {
  const t = useT();
  const plan = useQuery(api.payments.planStatus, { planId, key: accessKey });
  const settle = useMutation(api.payments.sandboxSettle);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (plan === undefined) return <LogoLoader message={t("pay.loading")} />;
  const m = (minor: number) => money(minor, plan.currency, plan.exponent);
  const last = plan.payments.at(-1);

  async function test(outcome: "succeeded" | "failed") {
    setBusy(true);
    setError("");
    try {
      await settle({ planId, key: accessKey, outcome });
    } catch (e) {
      setError(e instanceof ConvexError && typeof e.data === "string" ? e.data : t("common.genericError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="workspace-section pay-page">
      <h1>{t("pay.title", { number: plan.number ?? "" })}</h1>
      {plan.sandbox ? <p className="pill pill-warn">{t("pay.sandbox")}</p> : null}
      <p className={plan.status === "paid" || plan.status === "approved" ? "form-success" : plan.status === "declined" || plan.status === "cancelled" ? "auth-message" : "stat-value"} role="status">
        {t((plan.savings ? `save.status.${plan.status}` : plan.applicationFeeMinor !== null && plan.status === "awaiting_payment" ? "pay.status.awaiting_fee" : `pay.status.${plan.status}`) as MessageKey)}
      </p>
      {plan.status === "awaiting_payment" && last?.status === "failed" ? <p className="auth-message">{t("pay.lastFailed")}</p> : null}
      <ul className="pay-summary">
        <li>{t("pay.option", { name: `${t(`pay.cat.${plan.category}` as MessageKey)} · ${plan.optionName}` })}</li>
        <li>{t("pay.orderTotal", { amount: m(plan.orderTotalMinor) })}</li>
        {plan.feeMinor > 0 ? <li>{t("pay.feeLine", { amount: m(plan.feeMinor) })}</li> : null}
        {plan.contributionMinor > 0 ? <li>{t("pay.contributionLine", { amount: m(plan.contributionMinor) })}</li> : null}
        {plan.applicationFeeMinor !== null ? <li>{t("pay.applicationFeeLine", { amount: m(plan.applicationFeeMinor) })}</li> : null}
        <li><strong>{t("pay.totalLine", { amount: m(plan.amountMinor) })}</strong></li>
        {plan.kind !== "financier" ? <li>{t("pay.paidLine", { amount: m(plan.paidMinor) })}</li> : null}
      </ul>
      {plan.status === "paid" && plan.contributionMinor > 0 ? <p className="form-success">{t("kattale.thanks", { amount: m(plan.contributionMinor) })}</p> : null}
      {plan.savings ? (
        <>
          <p className="form-success">{t("save.savedSoFar", { amount: m(Math.max(0, plan.savings.availableMinor)) })}</p>
          <Link className="button" href="/wallet">{t("pay.toWallet")}</Link>
        </>
      ) : null}
      {plan.onPlan ? (
        <>
          <p>{t("pay.planProgress", { paid: m(plan.onPlan.paidMinor), total: m(plan.onPlan.totalMinor) })}</p>
          {plan.onPlan.next ? <p>{t("pay.planNext", { amount: m(plan.onPlan.next.amountMinor), date: plan.onPlan.next.dueDate })}</p> : null}
          {plan.onPlan.missedCount > 0 ? <p className="auth-message">{t("pay.planMissed", { count: plan.onPlan.missedCount })}</p> : null}
          <Link className="button button-secondary" href="/wallet">{t("pay.toWallet")}</Link>
        </>
      ) : null}

      <ChangeItems planId={planId} accessKey={accessKey} />
      {plan.payOnline ? <FromWallet planId={planId} accessKey={accessKey} m={m} provider={plan.providerName} /> : null}
      {plan.payOnline && plan.momo && plan.momo.inParts === null ? (
        <MomoChoice planId={planId} accessKey={accessKey} momo={plan.momo} m={m} />
      ) : null}
      {plan.payOnline && plan.momo && plan.momo.inParts !== null ? (
        <p className="momo-chosen">
          <span>{plan.momo.inParts ? t("pay.momoChosenParts", { amount: m(plan.payNowMinor), due: m(plan.momo.dueMinor) }) : t("pay.momoChosenCard")}</span>
          <ChangeHow planId={planId} accessKey={accessKey} />
        </p>
      ) : null}
      {plan.payOnline && !(plan.momo && plan.momo.inParts === null) ? (
        <PayOnline
          planId={planId}
          accessKey={accessKey}
          provider={plan.providerName}
          owed={m(plan.payNowMinor)}
          feeEstimate={plan.providerFeeEstimateMinor !== null ? m(plan.providerFeeEstimateMinor) : null}
          feePercent={plan.providerFeePercent}
        />
      ) : null}

      {plan.canTest ? (
        <div className="pay-test">
          <h2>{t("pay.testTitle")}</h2>
          <p className="hint">{t("pay.testHint")}</p>
          {error ? <p className="auth-message" role="alert">{error}</p> : null}
          <div className="record-actions">
            <button type="button" className="button" disabled={busy} onClick={() => test("succeeded")}>{t("pay.testSucceed")}</button>
            <button type="button" className="button button-danger-outline" disabled={busy} onClick={() => test("failed")}>{t("pay.testFail")}</button>
          </div>
        </div>
      ) : null}

      {plan.payments.length ? (
        <>
          <h2>{t("pay.payments")}</h2>
          <ul className="record-list">
            {plan.payments.map((p) => (
              <li key={p.reference} className="record-card">
                <span className="record-title">{m(p.amountMinor)} · {t(`pay.payment.${p.status}` as MessageKey)}</span>
                <span className="record-meta">{p.reference} · {new Date(p.at).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <p className="hint">{t("pay.keepLink")}</p>
      <div className="record-actions">
        {plan.whatsappNumber ? (
          <a className="button whatsapp-button" href={`https://wa.me/${plan.whatsappNumber}?text=${encodeURIComponent(`${t("pay.title", { number: plan.number ?? "" })}`)}`} target="_blank" rel="noreferrer">
            💬 {t("pay.help")}
          </a>
        ) : null}
        <Link className="button button-secondary" href="/shop">{t("pay.backToShop")}</Link>
      </div>
    </section>
  );
}

export default function PayPage() {
  const t = useT();
  const params = useParams<{ planId: string }>();
  const key = useKey();
  return (
    <CustomerShell>
      {key === null ? (
        <LogoLoader message={t("pay.loading")} />
      ) : !key || !params.planId ? (
        <p className="auth-message">{t("pay.invalid")}</p>
      ) : (
        <PayErrorBoundary message={t("pay.invalid")}>
          <Status planId={params.planId as Id<"paymentPlans">} accessKey={key} />
        </PayErrorBoundary>
      )}
    </CustomerShell>
  );
}


/**
 * "Pay now" for a gateway with its own payment page (Pesapal): the page opens in a sheet over this
 * one, so the customer stays on the site (and inside the Android app). When the payment is
 * confirmed this page updates by itself and the sheet closes; Pesapal may also send the whole
 * window to /pay/return, which comes back here.
 */
function PayOnline({ planId, accessKey, provider, owed, feeEstimate, feePercent }: {
  planId: Id<"paymentPlans">;
  accessKey: string;
  provider: string;
  owed: string;
  feeEstimate: string | null;
  feePercent: number | null;
}) {
  const t = useT();
  const open = useAction(api.pesapalCheckout.openPage);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pay() {
    setBusy(true);
    setError("");
    try {
      setUrl((await open({ planId, key: accessKey })).url);
    } catch (e) {
      setError(e instanceof ConvexError && typeof e.data === "string" ? e.data : t("common.genericError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pay-online">
      <p className="hint">
        {t("kattale.providerFee", { provider })}{" "}
        {feeEstimate ? t("kattale.providerFeeEstimate", { amount: feeEstimate, percent: String(feePercent) }) : null}
      </p>
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      <button type="button" className="button" disabled={busy} onClick={pay}>
        {busy ? t("pay.opening") : t("pay.payNow", { amount: owed, provider })}
      </button>
      {url ? (
        <div className="pay-sheet-backdrop" role="dialog" aria-modal="true" aria-label={provider}>
          <div className="pay-sheet">
            <button type="button" className="product-sheet-close" aria-label={t("pay.closePage")} onClick={() => setUrl(null)}>×</button>
            <iframe className="pay-sheet-frame" src={url} title={provider} allow="payment" />
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Not paid yet and the buyer's own order: change its items (the basket opens with them). */
function ChangeItems({ planId, accessKey }: { planId: Id<"paymentPlans">; accessKey: string }) {
  const t = useT();
  const router = useRouter();
  const info = useQuery(api.payments.changeInfo, { planId, key: accessKey });
  if (!info) return null;
  return (
    <p className="pay-change-items">
      <button
        type="button"
        className="button button-small button-secondary"
        onClick={() => {
          loadIntoBasket(info.items, { orderId: info.orderId, number: info.number, deliveryLocation: info.deliveryLocation, note: info.note });
          router.push("/shop?basket=open");
        }}
      >
        ✏️ {t("orders.change")}
      </button>
      <span className="hint">{t("orders.changeHint")}</span>
    </p>
  );
}

/**
 * The buyer's own wallet balance, used on this payment: all of it when it covers the payment,
 * else part, with the rest on Pesapal below. Shown only to the buyer, and only with a balance.
 */
function FromWallet({ planId, accessKey, m, provider }: { planId: Id<"paymentPlans">; accessKey: string; m: (minor: number) => string; provider: string }) {
  const t = useT();
  const wallet = useQuery(api.generalWallet.forPlan, { planId, key: accessKey });
  const pay = useMutation(api.generalWallet.payFromWallet);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  if (done) return <p className="form-success" role="status">{done}</p>;
  if (!wallet) return null;
  const rest = wallet.dueMinor - wallet.useMinor;
  return (
    <div className="pay-from-wallet">
      <p className="pay-subhead">👛 {t("pay.fromWalletTitle", { amount: m(wallet.availableMinor) })}</p>
      <span className="hint">{rest > 0 ? t("pay.fromWalletRest", { amount: m(wallet.useMinor), rest: m(rest), provider }) : t("pay.fromWalletAll")}</span>
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      <button
        type="button"
        className="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            const paid = await pay({ planId, key: accessKey });
            setDone(t("pay.fromWalletDone", { amount: m(paid.paidMinor) }));
          } catch (e) {
            setError(e instanceof ConvexError && typeof e.data === "string" ? e.data : t("common.genericError"));
          } finally {
            setBusy(false);
          }
        }}
      >
        {t("pay.fromWallet", { amount: m(wallet.useMinor) })}
      </button>
    </div>
  );
}

type Momo = { limitMinor: number; dueMinor: number; parts: number; inParts: boolean | null };

/**
 * Above the mobile money limit (UGX 5,000,000 in one payment): card in one payment, or mobile
 * money in parts, which the buyer accepts may cost more (Pesapal's fee on each part).
 */
function MomoChoice({ planId, accessKey, momo, m }: { planId: Id<"paymentPlans">; accessKey: string; momo: Momo; m: (minor: number) => string }) {
  const t = useT();
  const choose = useMutation(api.payments.choosePayInParts);
  const [pick, setPick] = useState<"card" | "parts" | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = pick === "card" || (pick === "parts" && accepted);

  async function go() {
    setBusy(true);
    setError("");
    try {
      await choose({ planId, key: accessKey, inParts: pick === "parts" });
    } catch (e) {
      setError(e instanceof ConvexError && typeof e.data === "string" ? e.data : t("common.genericError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="momo-choice" role="group" aria-labelledby="momo-title">
      <h2 id="momo-title">📱 {t("pay.momoTitle", { limit: m(momo.limitMinor) })}</h2>
      <p>{t("pay.momoWhy", { amount: m(momo.dueMinor) })}</p>
      <label className={pick === "card" ? "momo-option momo-option-on" : "momo-option"}>
        <input type="radio" name="momo" checked={pick === "card"} onChange={() => setPick("card")} />
        <strong>💳 {t("pay.momoCard")}</strong>
        <span className="hint">{t("pay.momoCardHint", { amount: m(momo.dueMinor) })}</span>
      </label>
      <label className={pick === "parts" ? "momo-option momo-option-on" : "momo-option"}>
        <input type="radio" name="momo" checked={pick === "parts"} onChange={() => setPick("parts")} />
        <strong>📱 {t("pay.momoParts", { parts: String(momo.parts) })}</strong>
        <span className="hint">{t("pay.momoPartsHint", { limit: m(momo.limitMinor) })}</span>
      </label>
      {pick === "parts" ? (
        <label className="checkbox-row">
          <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
          <span>{t("pay.momoAccept")}</span>
        </label>
      ) : null}
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      <button type="button" className="button" disabled={!ready || busy} onClick={go}>{t("pay.momoContinue")}</button>
    </div>
  );
}

/** Back to the card or mobile money choice. */
function ChangeHow({ planId, accessKey }: { planId: Id<"paymentPlans">; accessKey: string }) {
  const t = useT();
  const choose = useMutation(api.payments.choosePayInParts);
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="link-button" disabled={busy} onClick={async () => {
      setBusy(true);
      try {
        await choose({ planId, key: accessKey, inParts: null });
      } catch {
        // The page shows the plan as it stands.
      } finally {
        setBusy(false);
      }
    }}>
      {t("pay.momoChange")}
    </button>
  );
}

/** A wrong or old link makes the status query throw: show a plain message instead of a crash. */
class PayErrorBoundary extends Component<{ message: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <p className="auth-message">{this.props.message}</p> : this.props.children;
  }
}
