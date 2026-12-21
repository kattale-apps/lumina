"use client";

import Link from "next/link";
import { Suspense, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../../workspace";
import { takesApplicationFee } from "../../../../../convex/lib/paymentConnectors";
import { starterTerms } from "../../../../../convex/lib/starterTerms";
import { CATEGORY_LOOK, OptionSwitch, categoryStyle, feeText, optionState, type Admin, type Category, type OptionRow } from "../shared";

type QuestionType = OptionRow["questions"][number]["type"];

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

/** The first provider for a category: one that can go live there, else any listed there. */
function firstConnector(admin: Admin, category: Category) {
  return admin.connectors.find((c) => c.categories.includes(category) && c.ready) ?? admin.connectors.find((c) => c.categories.includes(category));
}

function blankDraft(admin: Admin, category: Category): Draft {
  const first = firstConnector(admin, category);
  const connector = first?.key ?? "test";
  return {
    category,
    connector,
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
    accountsOnly: category !== "full" && category !== "kattale",
    comingSoon: false,
    terms: starterTerms(category, takesApplicationFee({ category, connector })),
    questions: first?.kind === "financier" ? FINANCIER_QUESTIONS : []
  };
}

function draftOf(o: OptionRow, exponent: number): Draft {
  const major = (minor?: number) => (minor === undefined ? "" : String(minor / 10 ** exponent));
  const text = (n?: number) => (n === undefined ? "" : String(n));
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
    feePercent: text(o.feePercent),
    feeFixed: major(o.feeFixedMinor),
    refundFee: major(o.refundFeeMinor),
    providerFeePercent: text(o.providerFeePercent),
    applicationFeePercent: text(o.applicationFeePercent),
    applicationFeeFixed: major(o.applicationFeeFixedMinor),
    minDepositPercent: text(o.minDepositPercent),
    maxMonths: o.maxMonths === undefined ? "6" : String(o.maxMonths),
    accountsOnly: o.accountsOnly,
    comingSoon: o.comingSoon ?? false,
    terms: o.terms,
    questions: o.questions
  };
}

/** One numbered step of the form, with a short line saying what it is for. */
function Step({ n, title, intro, children }: { n: number; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <fieldset className="pay-step-box">
      <legend><span className="pay-step-n">{n}</span>{title}</legend>
      {intro ? <p className="hint">{intro}</p> : null}
      {children}
    </fieldset>
  );
}

function OptionEditor({ tenantId, admin, start, current }: { tenantId: Id<"tenants">; admin: Admin; start: Draft; current?: OptionRow }) {
  const router = useRouter();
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
  const look = CATEGORY_LOOK[d.category];
  const categoryLabel = admin.categories.find((c) => c.key === d.category)?.label ?? d.category;
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const minor = (text: string) => (text.trim() === "" ? undefined : Math.round(Number(text.replace(/,/g, "")) * scale));
  const num = (text: string) => (text.trim() === "" ? undefined : Number(text));
  const back = (savedId?: string) => `/dashboard/payments?tab=options${savedId ? `&saved=${savedId}` : ""}#cat-${d.category}`;

  function changeCategory(category: Category) {
    const first = firstConnector(admin, category);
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
      const saved = await save({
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
      router.push(back(saved.optionId));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const state = current ? optionState(current) : null;

  return (
    <form className="pay-editor" onSubmit={submit} style={categoryStyle(d.category)}>
      <div className="pay-editor-head">
        <span className="pay-cat-badge">{look.n}</span>
        <div>
          <p className="pay-editor-cat">{categoryLabel}</p>
          <h2>{d.optionId ? start.name : "New payment option"}</h2>
        </div>
        {current && state ? (
          <div className="pay-editor-state">
            <span className={`pay-state pay-state-${state.key}`}>{state.label}</span>
            <OptionSwitch tenantId={tenantId} option={current} onError={setError} />
          </div>
        ) : null}
      </div>
      {!d.optionId ? <p className="hint">New options start switched off. Switch one on from the list (or here, once saved) when its terms and questions are ready.</p> : null}

      <Step n={1} title="Checkout button and provider" intro="Which of the five checkout buttons this option sits under, and who handles the money.">
        <div className="pay-cat-picker" role="radiogroup" aria-label="Checkout button">
          {admin.categories.map((c) => {
            const l = CATEGORY_LOOK[c.key];
            return (
              <label key={c.key} className={d.category === c.key ? "pay-cat-pick pay-cat-pick-on" : "pay-cat-pick"} style={categoryStyle(c.key)}>
                <input type="radio" name="po-cat" value={c.key} checked={d.category === c.key} onChange={() => changeCategory(c.key)} />
                <span className="pay-cat-badge">{l.n}</span>
                <span>{c.label}</span>
              </label>
            );
          })}
        </div>
        <p className="hint">{look.about}</p>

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

        <label htmlFor="po-mode">Mode</label>
        <select id="po-mode" value={connector?.sandboxOnly ? "sandbox" : d.mode} disabled={connector?.sandboxOnly} onChange={(e) => set({ mode: e.target.value as Draft["mode"] })}>
          <option value="sandbox">Sandbox (test money)</option>
          <option value="live">Live (real money)</option>
        </select>
      </Step>

      <Step n={2} title="What customers see" intro="Shown on the option's box under its button at checkout.">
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
        <label htmlFor="po-sort">Order under its button (0 first)</label>
        <input id="po-sort" inputMode="numeric" value={d.sortOrder} onChange={(e) => set({ sortOrder: e.target.value })} />
      </Step>

      <Step
        n={3}
        title={application ? "Application fee and limits" : "Fees and limits"}
        intro={application ? "An application: the buyer pays only the application fee at checkout, through Pesapal. The plan itself is agreed later." : "Amounts added to the buyer's bill, and the order sizes this option accepts."}
      >
        <div className="form-grid-2">
          {application ? (
            <>
              <div>
                <label htmlFor="po-appfee">Application fee (% of the order total)</label>
                <input id="po-appfee" inputMode="decimal" value={d.applicationFeePercent} placeholder="e.g. 2" onChange={(e) => set({ applicationFeePercent: e.target.value })} />
              </div>
              <div>
                <label htmlFor="po-appfix">Application fee (fixed amount, {admin.currency})</label>
                <input id="po-appfix" inputMode="decimal" value={d.applicationFeeFixed} placeholder="e.g. 20,000" onChange={(e) => set({ applicationFeeFixed: e.target.value })} />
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
        </div>
        {application ? (
          <p className="hint">
            Now: {feeText({ applicationFeePercent: num(d.applicationFeePercent), applicationFeeFixedMinor: minor(d.applicationFeeFixed) }, admin.currency, admin.exponent)}. Non-refundable. Use a %, a fixed amount, or both (added together). It is needed before this option can be switched on.
          </p>
        ) : null}
        <div className="form-grid-2">
          {connector?.kind === "gateway" || application ? (
            <div>
              <label htmlFor="po-pfee">{payThrough}&apos;s service fee (%, from its rate card)</label>
              <input id="po-pfee" inputMode="decimal" value={d.providerFeePercent} onChange={(e) => set({ providerFeePercent: e.target.value })} />
              <span className="hint">Not added to the bill: {payThrough} adds it on its payment page. Customers see an estimate before paying.</span>
            </div>
          ) : null}
          <div>
            <label htmlFor="po-ref">Refund fee ({admin.currency})</label>
            <input id="po-ref" inputMode="decimal" value={d.refundFee} onChange={(e) => set({ refundFee: e.target.value })} />
          </div>
          <div>
            <label htmlFor="po-min">Smallest order ({admin.currency}, optional)</label>
            <input id="po-min" inputMode="decimal" value={d.minTotal} onChange={(e) => set({ minTotal: e.target.value })} />
          </div>
          <div>
            <label htmlFor="po-max">Largest order ({admin.currency}, optional)</label>
            <input id="po-max" inputMode="decimal" value={d.maxTotal} onChange={(e) => set({ maxTotal: e.target.value })} />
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
      </Step>

      <Step n={4} title="Who can use it">
        {d.category === "full" || d.category === "kattale" ? (
          <label className="checkbox-row">
            <input type="checkbox" checked={d.accountsOnly} onChange={(e) => set({ accountsOnly: e.target.checked })} />
            <span>Signed-in customers only (otherwise guests can use it too)</span>
          </label>
        ) : (
          <p className="hint">This button is for signed-in customers only: the plan or savings live in their wallet.</p>
        )}
        <label className="checkbox-row">
          <input type="checkbox" checked={d.comingSoon} onChange={(e) => set({ comingSoon: e.target.checked })} />
          <span>While switched off, show it at checkout as &quot;Coming soon&quot; (greyed out under its button; customers cannot choose it)</span>
        </label>
      </Step>

      <Step n={5} title="Terms and conditions" intro="Customers must accept these at checkout. Saving a change makes a new version; earlier buyers keep the version they accepted.">
        <div className="record-actions">
          <button type="button" className="link-button" onClick={() => { if (window.confirm("Replace the text below with the starting terms for this button?")) set({ terms: starterTerms(d.category, application) }); }}>
            Use the starting terms for {categoryLabel}
          </button>
        </div>
        <label htmlFor="po-terms" className="visually-hidden">Terms and conditions</label>
        <textarea id="po-terms" required rows={14} maxLength={20000} value={d.terms} onChange={(e) => set({ terms: e.target.value })} />
      </Step>

      <Step
        n={6}
        title="Information collected at checkout"
        intro={connector?.kind === "financier" ? "The customer's agreement to share the application with the financier is added automatically." : "Optional questions the buyer answers before paying."}
      >
        {d.questions.length === 0 ? <p className="muted">No questions.</p> : null}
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
      </Step>

      <div className="pay-editor-bar">
        {error ? <p className="auth-message" role="alert">{error}</p> : null}
        <div className="record-actions">
          <button className="button" type="submit" disabled={busy}>{busy ? "Saving…" : d.optionId ? "Save changes" : "Save option"}</button>
          <Link className="button button-secondary" href={back()}>Cancel</Link>
        </div>
      </div>
    </form>
  );
}

function OptionScreen({ tenantId }: { tenantId: Id<"tenants"> }) {
  const params = useSearchParams();
  const admin = useQuery(api.payments.adminOptions, { tenantId });
  const id = params.get("id");
  const asked = params.get("category") as Category | null;
  // A fresh page: start at the top, not wherever the list was scrolled to.
  useEffect(() => window.scrollTo(0, 0), [id]);
  if (!admin) return <p className="muted">Loading the payment option…</p>;
  const current = id ? admin.options.find((o) => o._id === id) : undefined;
  if (id && !current) {
    return (
      <>
        <BackToOptions />
        <p className="muted">That payment option no longer exists.</p>
      </>
    );
  }
  const category: Category = current?.category ?? (asked && asked in CATEGORY_LOOK ? asked : "full");
  return (
    <>
      <BackToOptions category={category} />
      <OptionEditor
        key={current?._id ?? `new-${category}`}
        tenantId={tenantId}
        admin={admin}
        current={current}
        start={current ? draftOf(current, admin.exponent) : blankDraft(admin, category)}
      />
    </>
  );
}

function BackToOptions({ category }: { category?: Category }) {
  return (
    <p className="pay-crumbs">
      <Link className="back-link" href={`/dashboard/payments?tab=options${category ? `#cat-${category}` : ""}`}>← Payment options</Link>
    </p>
  );
}

export default function PaymentOptionPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Payment option" allowedRoles={["super_admin"]}>
        {(company) => (
          <Suspense fallback={<p className="muted">Loading…</p>}>
            <OptionScreen tenantId={company.tenantId} />
          </Suspense>
        )}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
