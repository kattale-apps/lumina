"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";
import { takesApplicationFee } from "../../../../convex/lib/paymentConnectors";

type Admin = FunctionReturnType<typeof api.payments.adminOptions>;
type OptionRow = Admin["options"][number];
type Category = OptionRow["category"];
type QuestionType = OptionRow["questions"][number]["type"];
type PlanRow = FunctionReturnType<typeof api.payments.adminPlans>[number];

const QUESTION_TYPES: { key: QuestionType; label: string }[] = [
  { key: "text", label: "Text" },
  { key: "number", label: "Number" },
  { key: "date", label: "Date" },
  { key: "phone", label: "Phone number" },
  { key: "nationalId", label: "National ID number" },
  { key: "choice", label: "Choice from a list" },
  { key: "address", label: "Address" },
  { key: "consent", label: "Yes/no agreement" }
];

const STATUS_LABEL: Record<PlanRow["status"], string> = {
  awaiting_payment: "Awaiting payment",
  awaiting_decision: "Awaiting financier",
  approved: "Approved",
  declined: "Declined",
  paid: "Paid",
  failed: "Failed",
  cancelled: "Cancelled"
};

const REFUNDS = "Refunds take 3 to 5 working days to clear, and the refund fee shown at checkout is deducted.";

const APPLICATION_TERMS =
  "Application fee: this option is an application to the provider named above, who decides whether to approve it. At checkout you pay only the application fee shown (a % of your order total and/or a fixed amount), by mobile money or card on Pesapal's payment page; Pesapal adds its own service fee there. Once it is paid, Solar Switch sends your order details and answers to the provider for approval. The application fee is non-refundable, including when the application is not approved or is withdrawn.";

/** Starting terms for a new option, to edit before switching it on. */
function starterTerms(category: Category, application = false) {
  // Save up for it with an outside financier (e.g. a SACCO): the financier saves on its own terms.
  const base = application && category === "wallet" ? FINANCIER_SAVING_TERMS : starterTermsBody(category);
  return application ? `${APPLICATION_TERMS}\n\n${base}` : base;
}

function starterTermsBody(category: Category) {
  switch (category) {
    case "full":
      return `1. You pay the full price of your order, plus any fee shown, before it is delivered, in one payment by mobile money or card on the payment provider's page (for example Pesapal).\n2. The payment provider may add its own service fee on its page. It is not part of this bill and does not go to Solar Switch; checkout shows what it will most likely be.\n3. Your order is confirmed once the payment provider confirms your payment.\n4. ${REFUNDS}`;
    case "instalments":
      return `1. You pay a deposit and then instalments on the schedule you choose, over at most 6 months.\n2. Prices can change: your plan follows the item's latest shop price until the item is reserved, and you will be told of any change and asked to confirm.\n3. Your item is reserved only when 80% of its price is paid; the price is then held for 30 days.\n4. The item is handed over when 100% is paid.\n5. A missed instalment has a 72-hour grace period. After that you get a warning and an agent contacts you within 48 hours; with no response the plan is cancelled and what you paid becomes savings in your shopping wallet.\n6. ${REFUNDS}`;
    case "payg":
      return `1. This is an application to a financier, who decides whether to approve it on its own terms.\n2. Solar Switch shares your application and answers only with this financier.\n3. If approved, you pay the deposit and the financier's repayments on the financier's terms; Solar Switch delivers once the financier confirms.\n4. If declined, you can choose another way to pay.`;
    case "wallet":
      // Save in app (the Solar Switch App wallet).
      return `1. Save in app: you save toward the items you chose in your Solar Switch App wallet, in amounts you choose, whenever you like, by mobile money or card on Pesapal's payment page. There is no application fee. Pesapal adds its own service fee on its page.\n2. Prices can change with exchange rates and availability. Your goal always follows the items' current shop price; nothing is reserved and no price is held while you save.\n3. When your savings cover the current price, you can buy the items with your savings. Anything left over stays in your wallet.\n4. You can withdraw some or all of your savings at any time, free of charge, to your mobile money number. Withdrawals are usually paid within 3 working days.\n5. You can stop saving at any time. Nothing else changes: your savings stay yours to withdraw.`;
    case "kattale":
      return `1. Checkout with Kattale is part of our social enterprise. With your order you make a contribution to the Solar Switch App Academy, to help it keep growing and teach more people about solar.\n2. You choose the amount of your contribution. It is added to your bill, and the whole contribution goes to the Academy.\n3. Your contribution is non-refundable, including when an order is cancelled or refunded.\n4. You pay the whole bill (your order, any fee shown, and your contribution) in one payment on Pesapal's payment page, by mobile money or card. Your order is confirmed once Pesapal confirms your payment.\n5. Pesapal adds its own service fee on its payment page. It is not part of this bill and does not go to Solar Switch or the Academy; checkout shows what it will most likely be.\n6. ${REFUNDS} The refund never includes your Academy contribution.`;
  }
}

const FINANCIER_SAVING_TERMS = `1. This is an application to save with the provider named above (for example a SACCO), on the provider's own terms.\n2. Solar Switch shares your application and answers only with this provider.\n3. If approved, your savings plan appears in your wallet and your savings go into your Solar Switch App wallet.\n4. If declined, you can choose another way to pay, including Save in app.`;

const FINANCIER_QUESTIONS: OptionRow["questions"] = [
  { key: "national_id", label: "National ID number (NIN)", type: "nationalId", required: true },
  { key: "date_of_birth", label: "Date of birth", type: "date", required: true },
  { key: "occupation", label: "Occupation or business", type: "text", required: true },
  { key: "monthly_income", label: "Monthly income (UGX)", type: "number", required: true },
  { key: "home_address", label: "Home address (district, village)", type: "address", required: true }
];

function keyFromLabel(label: string, taken: string[]) {
  let key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 36) || "question";
  if (!/^[a-z]/.test(key)) key = `q_${key}`.slice(0, 36);
  let out = key;
  for (let n = 2; taken.includes(out); n++) out = `${key}_${n}`;
  return out;
}

type Draft = {
  optionId?: Id<"paymentOptions">;
  category: Category;
  connector: string;
  mode: "sandbox" | "live";
  name: string;
  description: string;
  providerName: string;
  providerContact: string;
  sortOrder: string;
  minTotal: string;
  maxTotal: string;
  feePercent: string;
  feeFixed: string;
  refundFee: string;
  providerFeePercent: string;
  applicationFeePercent: string;
  applicationFeeFixed: string;
  minDepositPercent: string;
  maxMonths: string;
  accountsOnly: boolean;
  comingSoon: boolean;
  terms: string;
  questions: OptionRow["questions"];
};

function OptionEditor({ tenantId, admin, start, onDone }: { tenantId: Id<"tenants">; admin: Admin; start: Draft; onDone: () => void }) {
  const save = useMutation(api.payments.saveOption);
  const [d, setD] = useState<Draft>(start);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const scale = 10 ** admin.exponent;
  // Providers that can go live in this category, and those that may only be listed as Coming soon.
  const connectors = admin.connectors.filter((c) => c.categories.includes(d.category) || c.soonCategories?.includes(d.category));
  const connector = admin.connectors.find((c) => c.key === d.connector);
  const longTerm = d.category === "instalments" || d.category === "wallet";
  // Instalments, pay as you use, save up for it with an outside provider: an application, which
  // takes only its application fee at checkout, through Pesapal.
  const application = takesApplicationFee({ category: d.category, connector: d.connector });
  const payThrough = application ? "Pesapal" : (connector?.name ?? "");
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const minor = (text: string) => (text.trim() === "" ? undefined : Math.round(Number(text.replace(/,/g, "")) * scale));
  const num = (text: string) => (text.trim() === "" ? undefined : Number(text));

  function changeCategory(category: Category) {
    const first = admin.connectors.find((c) => c.categories.includes(category) && c.ready) ?? admin.connectors.find((c) => c.categories.includes(category));
    set({
      category,
      connector: first?.key ?? "",
      terms: d.optionId ? d.terms : starterTerms(category, takesApplicationFee({ category, connector: first?.key ?? "" })),
      questions: d.optionId ? d.questions : first?.kind === "financier" ? FINANCIER_QUESTIONS : [],
      accountsOnly: category === "full" || category === "kattale" ? d.accountsOnly : true,
      mode: first?.sandboxOnly ? "sandbox" : d.mode
    });
  }

  function setQuestion(i: number, patch: Partial<OptionRow["questions"][number]>) {
    set({ questions: d.questions.map((q, n) => (n === i ? { ...q, ...patch } : q)) });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await save({
        tenantId,
        optionId: d.optionId,
        category: d.category,
        connector: d.connector,
        mode: connector?.sandboxOnly ? "sandbox" : d.mode,
        name: d.name,
        description: d.description || undefined,
        providerName: d.providerName || undefined,
        providerContact: d.providerContact || undefined,
        sortOrder: num(d.sortOrder),
        minTotalMinor: minor(d.minTotal),
        maxTotalMinor: minor(d.maxTotal),
        feePercent: num(d.feePercent),
        feeFixedMinor: minor(d.feeFixed),
        refundFeeMinor: minor(d.refundFee),
        providerFeePercent: connector?.kind === "gateway" || application ? num(d.providerFeePercent) : undefined,
        applicationFeePercent: application ? num(d.applicationFeePercent) : undefined,
        applicationFeeFixedMinor: application ? minor(d.applicationFeeFixed) : undefined,
        minDepositPercent: longTerm ? num(d.minDepositPercent) : undefined,
        maxMonths: longTerm ? num(d.maxMonths) : undefined,
        accountsOnly: d.accountsOnly,
        comingSoon: d.comingSoon,
        terms: d.terms,
        questions: d.questions.map((q) => ({
          key: q.key,
          label: q.label,
          type: q.type,
          required: q.required,
          options: q.type === "choice" ? q.options : undefined,
          help: q.help || undefined
        }))
      });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel-form pay-editor" onSubmit={submit}>
      <h3>{d.optionId ? `Change "${start.name}"` : "New payment option"}</h3>
      <label htmlFor="po-cat">Payment category (button at checkout)</label>
      <select id="po-cat" value={d.category} onChange={(e) => changeCategory(e.target.value as Category)}>
        {admin.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
      </select>
      <label htmlFor="po-con">Provider connection</label>
      <select id="po-con" value={d.connector} onChange={(e) => {
        const next = admin.connectors.find((c) => c.key === e.target.value);
        set({ connector: e.target.value, mode: next?.sandboxOnly ? "sandbox" : d.mode, questions: !d.optionId && next?.kind === "financier" && d.questions.length === 0 ? FINANCIER_QUESTIONS : d.questions });
      }}>
        {connectors.map((c) => (
          <option key={c.key} value={c.key}>
            {c.name}{!c.ready ? " (coming later, cannot be switched on yet)" : !c.categories.includes(d.category) ? " (Coming soon only, cannot be switched on here yet)" : ""}
          </option>
        ))}
      </select>
      {connector ? <p className="hint">{connector.description}</p> : null}
      {connector?.key === "pesapal" ? (
        <p className={admin.pesapalKeys[d.mode] ? "hint" : "auth-message"}>
          {admin.pesapalKeys[d.mode]
            ? `Pesapal ${d.mode} keys are set.`
            : `Pesapal ${d.mode} keys are not set yet, so this option stays hidden at checkout. Set PESAPAL_ENV=${d.mode} with PESAPAL_CONSUMER_KEY, PESAPAL_CONSUMER_SECRET and PESAPAL_IPN_ID in Convex (or PESAPAL_${d.mode.toUpperCase()}_CONSUMER_KEY, _CONSUMER_SECRET and _IPN_ID).`}
        </p>
      ) : null}
      {d.category === "kattale" ? (
        <p className="hint">
          Checkout with Kattale asks every buyer for a contribution to the Solar Switch App Academy (any amount they choose, non-refundable), adds it to the bill, and credits it in full to the Academy fund once the payment is confirmed.
        </p>
      ) : null}

      <label htmlFor="po-name">Name customers see</label>
      <input id="po-name" required maxLength={80} value={d.name} placeholder={d.category === "payg" ? "e.g. Solar on credit with ABC Finance" : "e.g. Mobile money or card"} onChange={(e) => set({ name: e.target.value })} />
      <label htmlFor="po-desc">Short description (optional)</label>
      <input id="po-desc" maxLength={200} value={d.description} onChange={(e) => set({ description: e.target.value })} />
      <label htmlFor="po-prov">Provider or financier name (optional)</label>
      <input id="po-prov" maxLength={80} value={d.providerName} onChange={(e) => set({ providerName: e.target.value })} />
      {connector?.kind === "financier" ? (
        <>
          <label htmlFor="po-contact">Financier contact for applications (email or phone, staff only)</label>
          <input id="po-contact" maxLength={120} value={d.providerContact} onChange={(e) => set({ providerContact: e.target.value })} />
        </>
      ) : null}

      <label htmlFor="po-mode">Mode</label>
      <select id="po-mode" value={connector?.sandboxOnly ? "sandbox" : d.mode} disabled={connector?.sandboxOnly} onChange={(e) => set({ mode: e.target.value as Draft["mode"] })}>
        <option value="sandbox">Sandbox (test money)</option>
        <option value="live">Live (real money)</option>
      </select>

      <div className="form-grid-2">
        <div>
          <label htmlFor="po-min">Smallest order ({admin.currency}, optional)</label>
          <input id="po-min" inputMode="decimal" value={d.minTotal} onChange={(e) => set({ minTotal: e.target.value })} />
        </div>
        <div>
          <label htmlFor="po-max">Largest order ({admin.currency}, optional)</label>
          <input id="po-max" inputMode="decimal" value={d.maxTotal} onChange={(e) => set({ maxTotal: e.target.value })} />
        </div>
        {application ? (
          <>
            <div>
              <label htmlFor="po-appfee">Application fee (% of the order total)</label>
              <input id="po-appfee" inputMode="decimal" value={d.applicationFeePercent} placeholder="e.g. 2" onChange={(e) => set({ applicationFeePercent: e.target.value })} />
            </div>
            <div>
              <label htmlFor="po-appfix">Application fee (fixed amount, {admin.currency})</label>
              <input id="po-appfix" inputMode="decimal" value={d.applicationFeeFixed} placeholder="e.g. 20,000" onChange={(e) => set({ applicationFeeFixed: e.target.value })} />
              <span className="hint">
                Non-refundable. Use a %, a fixed amount, or both (added together). It is the only amount the buyer pays at checkout, through Pesapal, and is needed before this option can be switched on.
              </span>
            </div>
          </>
        ) : (
          <>
            <div>
              <label htmlFor="po-feep">Fee added for the customer (%)</label>
              <input id="po-feep" inputMode="decimal" value={d.feePercent} onChange={(e) => set({ feePercent: e.target.value })} />
            </div>
            <div>
              <label htmlFor="po-feef">Fixed fee added ({admin.currency})</label>
              <input id="po-feef" inputMode="decimal" value={d.feeFixed} onChange={(e) => set({ feeFixed: e.target.value })} />
            </div>
          </>
        )}
        <div>
          <label htmlFor="po-ref">Refund fee ({admin.currency})</label>
          <input id="po-ref" inputMode="decimal" value={d.refundFee} onChange={(e) => set({ refundFee: e.target.value })} />
        </div>
        {connector?.kind === "gateway" || application ? (
          <div>
            <label htmlFor="po-pfee">{payThrough}&apos;s service fee (%, from its rate card)</label>
            <input id="po-pfee" inputMode="decimal" value={d.providerFeePercent} onChange={(e) => set({ providerFeePercent: e.target.value })} />
            <span className="hint">Not added to the bill: {payThrough} adds it on its payment page. Customers see an estimate from this rate before paying.</span>
          </div>
        ) : null}
        <div>
          <label htmlFor="po-sort">Order on the page (0 first)</label>
          <input id="po-sort" inputMode="numeric" value={d.sortOrder} onChange={(e) => set({ sortOrder: e.target.value })} />
        </div>
        {longTerm ? (
          <>
            <div>
              <label htmlFor="po-dep">Minimum deposit (%, empty = the customer chooses)</label>
              <input id="po-dep" inputMode="decimal" value={d.minDepositPercent} onChange={(e) => set({ minDepositPercent: e.target.value })} />
            </div>
            <div>
              <label htmlFor="po-months">Longest plan (months)</label>
              <input id="po-months" inputMode="numeric" value={d.maxMonths} onChange={(e) => set({ maxMonths: e.target.value })} />
            </div>
          </>
        ) : null}
      </div>
      {d.category === "full" || d.category === "kattale" ? (
        <label className="checkbox-row">
          <input type="checkbox" checked={d.accountsOnly} onChange={(e) => set({ accountsOnly: e.target.checked })} />
          <span>Signed-in customers only (otherwise guests can use it too)</span>
        </label>
      ) : (
        <p className="hint">This category is for signed-in customers only. Items are reserved at 80% and the price is held for 30 days.</p>
      )}

      <label className="checkbox-row">
        <input type="checkbox" checked={d.comingSoon} onChange={(e) => set({ comingSoon: e.target.checked })} />
        <span>Show at checkout as &quot;Coming soon&quot; while switched off (greyed out under its button, in its provider&apos;s colour; customers cannot choose it)</span>
      </label>

      <label htmlFor="po-terms">Terms and conditions (customers must accept them; a change makes a new version)</label>
      <textarea id="po-terms" required rows={10} maxLength={20000} value={d.terms} onChange={(e) => set({ terms: e.target.value })} />

      <h4>Information collected at checkout</h4>
      {connector?.kind === "financier" ? <p className="hint">The customer's agreement to share the application with the financier is added automatically.</p> : null}
      {d.questions.map((q, i) => (
        <div key={i} className="pay-question-edit">
          <input aria-label="Question" required maxLength={200} value={q.label} placeholder="Question" onChange={(e) => setQuestion(i, { label: e.target.value })} />
          <select aria-label="Answer type" value={q.type} onChange={(e) => setQuestion(i, { type: e.target.value as QuestionType })}>
            {QUESTION_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
          <label className="checkbox-row">
            <input type="checkbox" checked={q.required} onChange={(e) => setQuestion(i, { required: e.target.checked })} />
            <span>Required</span>
          </label>
          {q.type === "choice" ? (
            <input aria-label="Choices" placeholder="Choices, separated by commas" value={(q.options ?? []).join(", ")} onChange={(e) => setQuestion(i, { options: e.target.value.split(",").map((o) => o.trim()) })} />
          ) : null}
          <input aria-label="Help text" placeholder="Help text (optional)" maxLength={200} value={q.help ?? ""} onChange={(e) => setQuestion(i, { help: e.target.value })} />
          <button type="button" className="link-button" onClick={() => set({ questions: d.questions.filter((_, n) => n !== i) })}>Remove question</button>
        </div>
      ))}
      <button
        type="button"
        className="button button-small button-secondary"
        onClick={() => set({ questions: [...d.questions, { key: keyFromLabel(`question ${d.questions.length + 1}`, d.questions.map((q) => q.key)), label: "", type: "text", required: true }] })}
      >
        Add a question
      </button>

      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      <div className="record-actions">
        <button className="button" type="submit" disabled={busy}>{busy ? "Saving…" : "Save option"}</button>
        <button type="button" className="button button-secondary" onClick={onDone}>Cancel</button>
      </div>
      {!d.optionId ? <p className="hint">New options start switched off; switch one on when its terms and questions are ready.</p> : null}
    </form>
  );
}

function blankDraft(admin: Admin): Draft {
  return {
    category: "full",
    connector: admin.connectors.find((c) => c.categories.includes("full") && c.ready)?.key ?? "test",
    mode: "sandbox",
    name: "",
    description: "",
    providerName: "",
    providerContact: "",
    sortOrder: "0",
    minTotal: "",
    maxTotal: "",
    feePercent: "",
    feeFixed: "",
    refundFee: "",
    providerFeePercent: "",
    applicationFeePercent: "",
    applicationFeeFixed: "",
    minDepositPercent: "",
    maxMonths: "6",
    accountsOnly: false,
    comingSoon: false,
    terms: starterTerms("full"),
    questions: []
  };
}

function draftOf(o: OptionRow, exponent: number): Draft {
  const major = (minor?: number) => (minor === undefined ? "" : String(minor / 10 ** exponent));
  return {
    optionId: o._id,
    category: o.category,
    connector: o.connector,
    mode: o.mode,
    name: o.name,
    description: o.description ?? "",
    providerName: o.providerName ?? "",
    providerContact: o.providerContact ?? "",
    sortOrder: String(o.sortOrder),
    minTotal: major(o.minTotalMinor),
    maxTotal: major(o.maxTotalMinor),
    feePercent: o.feePercent === undefined ? "" : String(o.feePercent),
    feeFixed: major(o.feeFixedMinor),
    refundFee: major(o.refundFeeMinor),
    providerFeePercent: o.providerFeePercent === undefined ? "" : String(o.providerFeePercent),
    applicationFeePercent: o.applicationFeePercent === undefined ? "" : String(o.applicationFeePercent),
    applicationFeeFixed: major(o.applicationFeeFixedMinor),
    minDepositPercent: o.minDepositPercent === undefined ? "" : String(o.minDepositPercent),
    maxMonths: o.maxMonths === undefined ? "6" : String(o.maxMonths),
    accountsOnly: o.accountsOnly,
    comingSoon: o.comingSoon ?? false,
    terms: o.terms,
    questions: o.questions
  };
}

function Options({ tenantId }: { tenantId: Id<"tenants"> }) {
  const admin = useQuery(api.payments.adminOptions, { tenantId });
  const setEnabled = useMutation(api.payments.setOptionEnabled);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  if (!admin) return <p className="muted">Loading payment options…</p>;
  const connectorName = (key: string) => admin.connectors.find((c) => c.key === key)?.name ?? key;

  return (
    <section className="workspace-section">
      <h2>Payment options</h2>
      <p className="hint">
        Checkout shows all five payment buttons. Options switched on can be chosen; options marked &quot;Coming soon&quot; show greyed out under their button. With no option switched on at all, there is no payment step and the shop works as before: the order is placed and staff confirm it.
      </p>
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      {editing ? (
        <OptionEditor key={editing.optionId ?? "new"} tenantId={tenantId} admin={admin} start={editing} onDone={() => setEditing(null)} />
      ) : (
        <button type="button" className="button" onClick={() => setEditing(blankDraft(admin))}>Add a payment option</button>
      )}
      {admin.categories.map((c) => {
        const rows = admin.options.filter((o) => o.category === c.key);
        return (
          <div key={c.key} className="pay-admin-category">
            <h3>{c.label}</h3>
            {rows.length === 0 ? <p className="muted">No options yet.</p> : null}
            <ul className="record-list">
              {rows.map((o) => (
                <li key={o._id} className="record-card">
                  <div>
                    <span className="record-title">
                      {o.name}{" "}
                      <span className={o.live ? "pill pill-ok" : "pill pill-warn"}>{o.live ? "On at checkout" : "Off"}</span>{" "}
                      {!o.live && o.comingSoon ? <><span className="pill pill-info">Coming soon at checkout</span>{" "}</> : null}
                      {o.mode === "sandbox" ? <span className="pill pill-info">Sandbox</span> : <span className="pill pill-warn">Live money</span>}
                    </span>
                    <span className="record-meta">
                      {connectorName(o.connector)}{o.providerName ? ` · ${o.providerName}` : ""}{takesApplicationFee(o) ? ` · application fee ${feeText(o, admin.currency, admin.exponent)}` : ""} · terms version {o.termsVersion} · {o.questions.length} question{o.questions.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="record-actions">
                    <button type="button" className="button button-small button-secondary" onClick={() => setEditing(draftOf(o, admin.exponent))}>Change</button>
                    <button
                      type="button"
                      className="button button-small"
                      onClick={async () => {
                        setError("");
                        try {
                          await setEnabled({ tenantId, optionId: o._id, enabled: !o.enabled });
                        } catch (e) {
                          setError(errorMessage(e));
                        }
                      }}
                    >
                      {o.enabled ? "Switch off" : "Switch on"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

const money = (minor: number, currency: string, exponent: number) =>
  `${currency} ${(minor / 10 ** exponent).toLocaleString("en-US", { maximumFractionDigits: exponent })}`;

function PlanDetail({ tenantId, planId, onClose }: { tenantId: Id<"tenants">; planId: Id<"paymentPlans">; onClose: () => void }) {
  const plan = useQuery(api.payments.adminPlan, { tenantId, planId });
  const decide = useMutation(api.payments.decideApplication);
  const cancel = useMutation(api.payments.cancelPlan);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  if (!plan) return <p className="muted">Loading the plan…</p>;
  const m = (minor: number) => money(minor, plan.currency, plan.exponent);
  async function run(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <div className="panel-form pay-plan-detail">
      <div className="shop-cart-head">
        <h3>Order {plan.order?.number} · {plan.categoryLabel}</h3>
        <button type="button" className="shop-cart-close" aria-label="Close" onClick={onClose}>×</button>
      </div>
      <p>
        <span className="pill pill-info">{STATUS_LABEL[plan.status]}</span> {plan.mode === "sandbox" ? <span className="pill pill-warn">Sandbox</span> : null}
      </p>
      <p>{plan.optionName}{plan.providerName ? ` · ${plan.providerName}` : ""}{plan.providerContact ? ` · applications to ${plan.providerContact}` : ""}</p>
      {plan.order ? (
        <>
          <p>{plan.order.customerName} · {plan.order.customerPhone} · deliver to {plan.order.deliveryLocation}</p>
          <ul className="order-lines">
            {plan.order.items.map((i, n) => <li key={n}>{i.quantity} × {i.name} ({i.model}) · {m(i.unitPriceMinor * i.quantity)}</li>)}
          </ul>
        </>
      ) : null}
      <p>Order {m(plan.orderTotalMinor)} · fee {m(plan.feeMinor)}{plan.contributionMinor ? ` · Academy contribution ${m(plan.contributionMinor)} (non-refundable)` : ""}{plan.applicationFeeMinor !== undefined ? ` · application fee ${m(plan.applicationFeeMinor)} (non-refundable)` : ""} · to pay {m(plan.amountMinor)} · paid {m(plan.paidMinor)}</p>
      {plan.answers.length ? (
        <>
          <h4>Answers</h4>
          <dl className="pay-answers">
            {plan.answers.map((a) => (
              <div key={a.key}>
                <dt>{a.label}</dt>
                <dd>{a.value === "yes" ? "Yes" : a.value}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : null}
      <details>
        <summary>Terms accepted (version {plan.termsVersion}, {new Date(plan.termsAcceptedAt).toLocaleString()})</summary>
        <div className="pay-terms">{plan.termsText}</div>
      </details>
      <h4>Ledger</h4>
      {plan.ledger.length === 0 ? <p className="muted">No money in or out yet.</p> : null}
      <ul className="record-list">
        {plan.ledger.map((row) => (
          <li key={row._id} className="record-card">
            <span className="record-title">{row.kind} · {m(row.amountMinor)} · {row.status}</span>
            <span className="record-meta">{row.reference}{row.providerReference ? ` · provider ${row.providerReference}` : ""} · {new Date(row.settledAt ?? row.createdAt).toLocaleString()}{row.note ? ` · ${row.note}` : ""}</span>
          </li>
        ))}
      </ul>
      {plan.decision ? <p>Financier decision: {plan.decision.outcome}{plan.decision.note ? ` (${plan.decision.note})` : ""}, recorded by {plan.decision.by}, {new Date(plan.decision.at).toLocaleString()}</p> : null}
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      {plan.status === "awaiting_decision" || (plan.status !== "paid" && plan.status !== "cancelled") ? (
        <>
          <label htmlFor="pd-note">Note (optional)</label>
          <input id="pd-note" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </>
      ) : null}
      {plan.applicationFeeMinor !== undefined && (plan.status === "awaiting_decision" || plan.status === "approved") ? (
        <p className="hint">
          This is an application: give it to a finance agent, approve it with its payment plan, or decline it on the{" "}
          <Link href="/dashboard/applications">Applications</Link> page.
        </p>
      ) : null}
      <div className="record-actions">
        {plan.status === "awaiting_decision" && plan.applicationFeeMinor === undefined ? (
          <>
            <button type="button" className="button button-small" onClick={() => run(() => decide({ tenantId, planId, outcome: "approved", note: note || undefined }))}>Financier approved</button>
            <button type="button" className="button button-small button-danger-outline" onClick={() => run(() => decide({ tenantId, planId, outcome: "declined", note: note || undefined }))}>Financier declined</button>
          </>
        ) : null}
        {plan.status !== "paid" && plan.status !== "cancelled" ? (
          <button
            type="button"
            className="button button-small button-danger-outline"
            onClick={() => { if (window.confirm("Cancel this payment plan? Payments already received stay on its ledger.")) void run(() => cancel({ tenantId, planId, note: note || undefined })); }}
          >
            Cancel plan
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Plans({ tenantId }: { tenantId: Id<"tenants"> }) {
  const [show, setShow] = useState<"open" | "all">("open");
  const plans = useQuery(api.payments.adminPlans, { tenantId, show });
  const [open, setOpen] = useState<Id<"paymentPlans"> | null>(null);
  return (
    <section className="workspace-section">
      <h2>Payment plans</h2>
      <div className="record-actions">
        <button type="button" className={show === "open" ? "chip chip-on" : "chip"} onClick={() => setShow("open")}>Open</button>
        <button type="button" className={show === "all" ? "chip chip-on" : "chip"} onClick={() => setShow("all")}>All</button>
      </div>
      {open ? <PlanDetail tenantId={tenantId} planId={open} onClose={() => setOpen(null)} /> : null}
      {!plans ? <p className="muted">Loading plans…</p> : plans.length === 0 ? <p className="muted">No payment plans {show === "open" ? "open" : "yet"}.</p> : null}
      <ul className="record-list">
        {(plans ?? []).map((p) => (
          <li key={p.id} className="record-card">
            <div>
              <span className="record-title">
                Order {p.number} · {p.customerName} <span className="pill pill-info">{STATUS_LABEL[p.status]}</span> {p.sandbox ? <span className="pill pill-warn">Sandbox</span> : null}
              </span>
              <span className="record-meta">
                {p.categoryLabel} · {p.optionName} · {money(p.paidMinor, p.currency, p.exponent)} of {money(p.amountMinor, p.currency, p.exponent)} paid{p.contributionMinor ? ` (incl. Academy contribution ${money(p.contributionMinor, p.currency, p.exponent)})` : ""}{p.applicationFeeMinor !== null ? ` (application fee, non-refundable)` : ""} · {new Date(p.createdAt).toLocaleString()}
              </span>
            </div>
            <button type="button" className="button button-small button-secondary" onClick={() => setOpen(p.id)}>Open</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The Solar Switch App Academy fund: contributions from Checkout with Kattale, never refunded. */
function AcademyFund({ tenantId }: { tenantId: Id<"tenants"> }) {
  const fund = useQuery(api.payments.academyFund, { tenantId });
  if (!fund) return null;
  const m = (minor: number) => money(minor, fund.currency, fund.exponent);
  return (
    <section className="workspace-section">
      <h2>Solar Switch App Academy fund</h2>
      <p className="hint">
        Contributions made with Checkout with Kattale, credited in full once the payment is confirmed. They are non-refundable; only a
        payment the provider reverses (a chargeback) takes one out, as its own line.
      </p>
      <p className="stat-value">{m(fund.balanceMinor)}</p>
      <p className="muted">{fund.contributions} contribution{fund.contributions === 1 ? "" : "s"}</p>
      {fund.entries.length === 0 ? <p className="muted">No contributions yet.</p> : null}
      <ul className="record-list">
        {fund.entries.map((e) => (
          <li key={e.id} className="record-card">
            <span className="record-title">
              {e.kind === "contribution" ? "Contribution" : "Reversed by the provider"} · {money(e.amountMinor, e.currency, fund.exponent)}
            </span>
            <span className="record-meta">Order {e.orderNumber} · {e.contributorName} · {e.reference} · {new Date(e.at).toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function PaymentsPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Payments" allowedRoles={["super_admin"]}>
        {(company) => (
          <>
            <Options tenantId={company.tenantId} />
            <StandardTermsEditor tenantId={company.tenantId} />
            <Withdrawals tenantId={company.tenantId} />
            <Plans tenantId={company.tenantId} />
            <AcademyFund tenantId={company.tenantId} />
          </>
        )}
      </CompanyPage>
    </ConfiguredOnly>
  );
}

/** An application option's fee in words: "2% + UGX 20,000", or "not set". */
function feeText(o: OptionRow, currency: string, exponent: number) {
  const parts = [];
  if (o.applicationFeePercent) parts.push(`${o.applicationFeePercent}%`);
  if (o.applicationFeeFixedMinor) parts.push(money(o.applicationFeeFixedMinor, currency, exponent));
  return parts.length ? parts.join(" + ") : "not set";
}

type TermsDraft = { text: string; graceDays: string; lateFee: string; cancelPercent: string; cancelFixed: string; instalmentsCharge: string; paygCharge: string };

/**
 * The standard terms every application (instalments, pay as you use, save up for it with an
 * outside financier) is made under, on top of each option's own terms: the plan charge %,
 * reminders, missed payments and cancelling. Buyers accept them at checkout; each save is a new
 * version, and plans keep the version accepted.
 */
function StandardTermsEditor({ tenantId }: { tenantId: Id<"tenants"> }) {
  const current = useQuery(api.applications.standardTerms, { tenantId });
  const save = useMutation(api.applications.saveStandardTerms);
  const [draft, setDraft] = useState<TermsDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (current && draft === null) {
      setDraft({
        text: current.text,
        graceDays: String(current.graceDays),
        lateFee: String(current.lateFeeMinor),
        cancelPercent: String(current.cancellationFeePercent),
        cancelFixed: String(current.cancellationFeeFixedMinor),
        instalmentsCharge: String(current.instalmentsChargePercent),
        paygCharge: String(current.paygChargePercent)
      });
    }
  }, [current, draft]);

  if (!current || !draft) return null;
  const set = (key: keyof TermsDraft) => (e: { target: { value: string } }) => setDraft({ ...draft, [key]: e.target.value });
  const num = (text: string) => Number(text.replace(/,/g, "").trim() || "0");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const saved = await save({
        tenantId,
        text: draft.text,
        graceDays: num(draft.graceDays),
        lateFeeMinor: num(draft.lateFee),
        cancellationFeePercent: num(draft.cancelPercent),
        cancellationFeeFixedMinor: num(draft.cancelFixed),
        instalmentsChargePercent: num(draft.instalmentsCharge),
        paygChargePercent: num(draft.paygCharge)
      });
      setMessage(saved.version === current!.version ? "No changes to save." : `Saved as version ${saved.version}. New applications accept this version.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="workspace-section">
      <h2>Standard terms for payment plans</h2>
      <p className="hint">
        Every application (Pay in instalments, Pay as you use, and Save up for it with an outside financier) is made under these terms as well
        as the option&apos;s own. Buyers accept them at checkout and choose how they may be reminded (calls, SMS, email; in the app always).
        Now: version {current.version}. Saving a change makes a new version; plans already made keep the version their buyer accepted.
      </p>
      <form className="panel-form" onSubmit={submit}>
        <p className="pay-subhead">Plan charge (added to the plan&apos;s total)</p>
        <p className="hint">
          A % of the balance paid over time (the order total less the deposit). It is the starting point: the finance agent (or you) can set
          the final % on each application when approving it. Save up for it has none.
        </p>
        <div className="form-grid-2">
          <div>
            <label htmlFor="st-ic">Pay in instalments: plan charge %</label>
            <input id="st-ic" inputMode="decimal" value={draft.instalmentsCharge} onChange={set("instalmentsCharge")} />
          </div>
          <div>
            <label htmlFor="st-pc">Pay as you use: plan charge %</label>
            <input id="st-pc" inputMode="decimal" value={draft.paygCharge} onChange={set("paygCharge")} />
          </div>
        </div>
        <p className="pay-subhead">Missed payments and cancelling</p>
        <div className="form-grid-2">
          <div>
            <label htmlFor="st-grace">Grace period (days after a due date)</label>
            <input id="st-grace" inputMode="numeric" value={draft.graceDays} onChange={set("graceDays")} />
          </div>
          <div>
            <label htmlFor="st-late">Late fee per missed payment ({current.currency})</label>
            <input id="st-late" inputMode="numeric" value={draft.lateFee} onChange={set("lateFee")} />
          </div>
          <div>
            <label htmlFor="st-cp">Cancellation fee (% of what is still owed)</label>
            <input id="st-cp" inputMode="decimal" value={draft.cancelPercent} onChange={set("cancelPercent")} />
          </div>
          <div>
            <label htmlFor="st-cf">Cancellation fee (fixed, {current.currency})</label>
            <input id="st-cf" inputMode="numeric" value={draft.cancelFixed} onChange={set("cancelFixed")} />
          </div>
        </div>
        <label htmlFor="st-text">The terms (shown in full at checkout and in the buyer&apos;s wallet)</label>
        <textarea id="st-text" rows={12} maxLength={20000} value={draft.text} onChange={set("text")} />
        <p className="hint">The late fee is shown to buyers in their terms and wallet; it is not yet charged automatically.</p>
        {error ? <p className="auth-message" role="alert">{error}</p> : null}
        {message ? <p className="form-success" role="status">{message}</p> : null}
        <div className="record-actions">
          <button type="submit" className="button" disabled={busy}>{busy ? "Saving…" : "Save the standard terms"}</button>
        </div>
      </form>
    </section>
  );
}

/** Save in app: withdrawals customers asked for (free of charge), to pay out by mobile money. */
function Withdrawals({ tenantId }: { tenantId: Id<"tenants"> }) {
  const rows = useQuery(api.savings.adminWithdrawals, { tenantId });
  const settle = useMutation(api.savings.settleWithdrawal);
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  if (!rows) return null;
  const waiting = rows.filter((r) => r.status === "pending");
  async function run(id: Id<"paymentLedger">, outcome: "paid" | "not_paid") {
    setError("");
    try {
      if (outcome === "not_paid" && !window.confirm("Mark this withdrawal as not paid out? The money stays in the customer's savings.")) return;
      await settle({ tenantId, ledgerId: id, outcome, reference: refs[id] || undefined });
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <section className="workspace-section">
      <h2>Save in app: withdrawals</h2>
      <p className="hint">
        Customers can withdraw their savings at any time, free of charge. Send the amount to the number shown by mobile money, then enter
        the transaction reference. &quot;Not paid&quot; puts the money back in their savings.
      </p>
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      {waiting.length === 0 ? <p className="muted">No withdrawals waiting.</p> : null}
      <ul className="record-list">
        {rows.map((r) => (
          <li key={r.id} className="record-card">
            <div>
              <span className="record-title">
                {money(r.amountMinor, r.currency, r.exponent)} to {r.payoutTo} · {r.customerName} <span className={r.status === "pending" ? "pill pill-warn" : r.status === "succeeded" ? "pill pill-ok" : "pill pill-muted"}>{r.status === "pending" ? "To pay out" : r.status === "succeeded" ? "Paid out" : "Not paid"}</span>{" "}
                {r.sandbox ? <span className="pill pill-warn">Sandbox</span> : null}
              </span>
              <span className="record-meta">
                Order {r.number} · {r.reference} · asked {new Date(r.createdAt).toLocaleString()}
                {r.providerReference ? ` · ref ${r.providerReference}` : ""}
                {r.note && r.status !== "pending" ? ` · ${r.note}` : ""}
              </span>
            </div>
            {r.status === "pending" ? (
              <div className="record-actions">
                <input aria-label="Mobile money reference" placeholder="MoMo reference" maxLength={100} value={refs[r.id] ?? ""} onChange={(e) => setRefs({ ...refs, [r.id]: e.target.value })} />
                <button type="button" className="button button-small" onClick={() => run(r.id, "paid")}>Paid out</button>
                <button type="button" className="button button-small button-danger-outline" onClick={() => run(r.id, "not_paid")}>Not paid</button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
