"use client";

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { parseContribution, providerFeeEstimate } from "../../convex/lib/kattale";
import { PAYMENT_CATEGORIES, applicationFeeFor, type ApplicationFeeRule } from "../../convex/lib/paymentConnectors";
import { CATEGORY_COLORS, categoryStyle, distinctTones } from "@/lib/paymentCategoryColors";
import { MAX_FIRST_PAYMENT_DAYS, addDays, buildSchedule, checkPlanShape, maxInstalments, minDeposit, planTotal, ugandaToday, type Frequency, type PlanShape } from "../../convex/lib/planSchedule";
import { planChargePercent } from "../../convex/lib/planTerms";
import { MOMO_LIMIT_UGX, momoParts } from "../../convex/lib/momoLimit";

type Checkout = FunctionReturnType<typeof api.payments.checkoutOptions>;
type Category = Checkout["categories"][number];
type Option = Category["options"][number];

/** What the customer chose at checkout, ready to send with the order. */
export type PaymentChoice = {
  optionId: Option["id"];
  termsVersion: number;
  accepted: boolean;
  answers: { key: string; value: string }[];
  kind: Option["kind"];
  payMinor: number;
  // Checkout with Kattale: the Academy contribution, and why it cannot be sent yet (null: fine).
  contributionMinor?: number;
  problem: string | null;
  // An application (instalments, pay as you use, save up for it): payMinor is only its fee.
  applicationFee: boolean;
  // Save in app: nothing is paid at checkout; the buyer saves from their wallet.
  saveInApp: boolean;
  // An application: the plan the buyer proposes, the standard terms version they accepted, and
  // the reminders they allow.
  proposal?: PlanShape;
  standardTermsVersion?: number;
  reminderConsent?: { call: boolean; sms: boolean; email: boolean };
};

/** The fee on an order: a % (rounded up) plus a fixed amount, as the server works it out. */
export function feeOn(totalMinor: number, option: Pick<Option, "feePercent" | "feeFixedMinor">) {
  return Math.ceil((totalMinor * option.feePercent) / 100) + option.feeFixedMinor;
}

const LONG_TERM = new Set(["instalments", "wallet"]);

/**
 * "How would you like to pay?": every payment category as a large button (those with nothing
 * switched on yet show as "Coming soon" and cannot be chosen), then, once the buyer taps one, the
 * options of that category, then the chosen option's terms (to accept) and questions. Nothing is
 * chosen up front. Reports the choice to the basket through onChange (null until an option is
 * chosen).
 */
export function CheckoutPayment({
  checkout,
  totalMinor,
  money,
  signedIn,
  onChange
}: {
  checkout: Checkout;
  totalMinor: number;
  money: (minor: number) => string;
  signedIn: boolean;
  onChange: (choice: PaymentChoice | null) => void;
}) {
  const t = useT();
  // Nothing chosen up front: the options of a category show once the buyer taps it.
  const [category, setCategory] = useState<Category["category"] | "">("");
  const [optionId, setOptionId] = useState<string>("");
  const [accepted, setAccepted] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [contributionText, setContributionText] = useState("");
  // An application: the buyer's proposed plan, the standard terms, the reminders allowed.
  const [plan, setPlan] = useState<PlanDraft>(EMPTY_PLAN);
  const [standardAccepted, setStandardAccepted] = useState(false);
  const [consent, setConsent] = useState({ call: true, sms: true, email: true });

  const options = useMemo(() => checkout.categories.find((c) => c.category === category)?.options ?? [], [checkout, category]);
  const option = options.find((o) => o.id === optionId) ?? null;
  // Checkout with Kattale: the contribution typed, checked as the server will check it.
  const rules = option?.contribution ?? null;
  const contribution = rules ? parseContribution(contributionText) : undefined;
  const contributionProblem = !rules
    ? null
    : contribution === undefined || contribution < rules.min
      ? t("kattale.tooSmall")
      : contribution > rules.max
        ? t("kattale.tooLarge", { max: money(rules.max) })
        : null;
  // What is paid now, without an application or saving: above the mobile money limit the buyer is told.
  const billNow = option ? totalMinor + feeOn(totalMinor, option) + (rules && !contributionProblem ? (contribution ?? 0) : 0) : 0;
  // An application: the proposal, checked as the server will check it.
  const standard = checkout.standardTerms;
  const applying = Boolean(option?.application && standard);
  const today = ugandaToday(Date.now());
  const shape = { depositMinor: parseWhole(plan.deposit), instalments: parseWhole(plan.count), frequency: plan.frequency, firstDueDate: plan.first };
  const planCheck = option && applying
    ? checkPlanShape(
        shape,
        { totalMinor, minDepositMinor: minDeposit(totalMinor, option.minDepositPercent), maxInstalments: maxInstalments(plan.frequency, option.maxMonths), maxAheadDays: MAX_FIRST_PAYMENT_DAYS },
        today
      )
    : null;
  const planProblem = planCheck && !planCheck.ok ? planCheck.message : null;
  const blockedReason = (o: Option): MessageKey | null => {
    if (o.comingSoon) return "pay.comingSoon";
    if (o.accountsOnly && !signedIn) return "pay.signInFirst";
    if ((o.minTotalMinor !== null && totalMinor < o.minTotalMinor) || (o.maxTotalMinor !== null && totalMinor > o.maxTotalMinor)) return "pay.notThisAmount";
    return null;
  };

  // A category with a single usable option picks it straight away.
  useEffect(() => {
    const usable = options.filter((o) => !blockedReason(o));
    if (usable.length === 1 && optionId !== usable[0].id) choose(usable[0].id);
    if (option && blockedReason(option)) choose("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, signedIn, totalMinor]);

  useEffect(() => {
    if (!option) {
      onChange(null);
      return;
    }
    onChange({
      optionId: option.id,
      termsVersion: option.termsVersion,
      accepted: accepted && (!applying || standardAccepted),
      answers: option.questions.map((q) => ({ key: q.key, value: answers[q.key] ?? "" })),
      kind: option.kind,
      payMinor: option.saveInApp
        ? 0
        : option.application && option.applicationFee
        ? applicationFeeFor(totalMinor, option.applicationFee)
        : totalMinor + feeOn(totalMinor, option) + (option.contribution && !contributionProblem ? (contribution ?? 0) : 0),
      contributionMinor: option.contribution ? contribution : undefined,
      problem: contributionProblem ?? planProblem,
      applicationFee: option.application,
      saveInApp: option.saveInApp,
      proposal: applying && planCheck?.ok ? planCheck.plan : undefined,
      standardTermsVersion: applying ? standard!.version : undefined,
      reminderConsent: applying ? consent : undefined
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [option, accepted, answers, totalMinor, onChange, contribution, contributionProblem, planProblem, standardAccepted, consent, plan, applying]);

  function choose(id: string) {
    setOptionId(id);
    setAccepted(false);
    setAnswers({});
    setContributionText("");
    setPlan(EMPTY_PLAN);
    setStandardAccepted(false);
  }

  // Everything for the chosen button (its options, then the details of the option chosen), shown
  // directly under that button.
  // No two boxes under the open button share a colour, nor take the button's own colour.
  const tones = category ? distinctTones(category, options.map((o) => o.color)) : [];
  const chosen = (
    <>
      {category ? (
        <div className="pay-options" role="radiogroup" aria-label={t("pay.chooseOption")}>
          {options.map((o, i) => {
            const blocked = blockedReason(o);
            const fee = feeOn(totalMinor, o);
            const provider = o.providerName || o.connectorName;
            const look = o.comingSoon ? "pay-option pay-option-off pay-option-soon" : o.id === optionId ? "pay-option pay-option-on" : blocked ? "pay-option pay-option-off" : "pay-option";
            return (
              // The provider's colour marks the box (colour coding), e.g. Pesapal blue, MicroPay orange.
              <label key={o.id} className={`${look} pay-option-tone`} style={{ "--pay-tone": tones[i] } as CSSProperties}>
                <input type="radio" name="pay-option" value={o.id} checked={o.id === optionId} disabled={Boolean(blocked)} onChange={() => choose(o.id)} />
                <span className="pay-option-body">
                  <strong>{o.name}</strong>
                  {/* An application is made to the financier named here: "Offered by 7Hills SACCO". */}
                  {provider ? <span className="pay-provider">{t("pay.offeredBy", { name: provider })}</span> : null}
                  {o.description ? <span>{o.description}</span> : null}
                  {o.application ? (
                    o.applicationFee ? (
                      <>
                        <span className="pay-appfee">{t("pay.applicationFeeAmount", { amount: money(applicationFeeFor(totalMinor, o.applicationFee)) })}</span>
                        <span className="pay-appfee-how">{t("pay.applicationFeeHow", { how: feeHow(o.applicationFee, t, money) })}</span>
                      </>
                    ) : (
                      <span className="pay-appfee">{t("pay.applicationFeeSoon")}</span>
                    )
                  ) : null}
                  {o.saveInApp ? <span className="pay-appfee">{t("save.noFee")}</span> : null}
                  {!o.comingSoon && !o.application && !o.saveInApp && fee > 0 ? <span>{t("pay.fee", { amount: money(fee) })} · {t("pay.youPay", { amount: money(totalMinor + fee) })}</span> : null}
                  {o.comingSoon ? <span className="pay-soon">{t("pay.comingSoon")}</span> : o.sandbox ? <span className="pill pill-warn">{t("pay.sandbox")}</span> : null}
                  {blocked && !o.comingSoon ? <span className="muted">{t(blocked)}</span> : null}
                </span>
              </label>
            );
          })}
        </div>
      ) : null}

      {option ? (
        <div className="pay-details">
          {LONG_TERM.has(option.category) && !option.saveInApp && !option.application ? <p className="hint">{t("pay.longTermNote")}</p> : null}
          {option.saveInApp ? (
            <div className="kattale">
              <p className="pay-subhead">{t("save.title")}</p>
              <div className="kattale-helper" role="note">
                <span aria-hidden="true">🐖</span>
                <div>
                  <p>{t("save.how")}</p>
                  <ul>
                    <li>{t("save.ruleNoFee")}</li>
                    <li>{t("save.rulePrice")}</li>
                    <li>{t("save.ruleWithdraw")}</li>
                    <li>{t("save.ruleStop")}</li>
                  </ul>
                </div>
              </div>
              <p className="hint">{t("kattale.providerFee", { provider: option.payThrough || "Pesapal" })}</p>
            </div>
          ) : null}
          {option.application && option.applicationFee ? (
            <ApplicationFee option={option} rule={option.applicationFee} totalMinor={totalMinor} money={money} />
          ) : null}
          {applying && standard ? (
            <PlanProposal
              option={option}
              draft={plan}
              onDraft={setPlan}
              problem={planProblem}
              chargePercent={planChargePercent(standard, option.category)}
              totalMinor={totalMinor}
              today={today}
              money={money}
            />
          ) : null}
          {rules ? (
            <KattaleContribution
              option={option}
              rules={rules}
              text={contributionText}
              onText={setContributionText}
              contribution={contributionProblem ? 0 : (contribution ?? 0)}
              problem={contributionText.trim() ? contributionProblem : null}
              totalMinor={totalMinor}
              money={money}
            />
          ) : null}
          {!option.application && !option.saveInApp && option.payThrough === "Pesapal" && billNow > MOMO_LIMIT_UGX ? (
            <p className="momo-note" role="note">
              📱 {t("pay.momoCheckout", { limit: money(MOMO_LIMIT_UGX), amount: money(billNow), parts: String(momoParts(billNow, MOMO_LIMIT_UGX)) })}
            </p>
          ) : null}
          {option.questions.length ? (
            <div className="pay-questions">
              <p className="pay-subhead">{t("pay.questions")}</p>
              {option.questions.map((q) => {
                const id = `pq-${q.key}`;
                const value = answers[q.key] ?? "";
                const set = (next: string) => setAnswers((a) => ({ ...a, [q.key]: next }));
                if (q.type === "consent") {
                  return (
                    <label key={q.key} className="checkbox-row">
                      <input type="checkbox" checked={value === "yes"} onChange={(e) => set(e.target.checked ? "yes" : "")} required={q.required} />
                      <span>{q.label}</span>
                    </label>
                  );
                }
                return (
                  <div key={q.key} className="pay-question">
                    <label htmlFor={id}>{q.label}{q.required ? " *" : ""}</label>
                    {q.type === "choice" ? (
                      <select id={id} value={value} required={q.required} onChange={(e) => set(e.target.value)}>
                        <option value="">{t("pay.choose")}</option>
                        {(q.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : q.type === "address" ? (
                      <textarea id={id} value={value} required={q.required} maxLength={500} rows={2} onChange={(e) => set(e.target.value)} />
                    ) : (
                      <input
                        id={id}
                        value={value}
                        required={q.required}
                        maxLength={q.type === "nationalId" ? 20 : 200}
                        type={q.type === "date" ? "date" : q.type === "phone" ? "tel" : "text"}
                        inputMode={q.type === "number" ? "decimal" : undefined}
                        autoComplete={q.type === "phone" ? "tel" : "off"}
                        onChange={(e) => set(e.target.value)}
                      />
                    )}
                    {q.help ? <span className="hint">{q.help}</span> : null}
                  </div>
                );
              })}
            </div>
          ) : null}
          {applying && standard ? (
            <>
              <p className="pay-subhead">{t("plan.remindersTitle")}</p>
              <p className="hint">{t("plan.remindersHint")}</p>
              {(["call", "sms", "email"] as const).map((channel) => (
                <label key={channel} className="checkbox-row">
                  <input type="checkbox" checked={consent[channel]} onChange={(e) => setConsent({ ...consent, [channel]: e.target.checked })} />
                  <span>{t(`plan.remind.${channel}` as MessageKey)}</span>
                </label>
              ))}
              <label className="checkbox-row">
                <input type="checkbox" checked disabled />
                <span>{t("plan.remind.inApp")}</span>
              </label>
            </>
          ) : null}
          {/* One set of terms to read and accept: an application's own terms and the standard
              terms for payment plans together, in one pop-up, with one tick. */}
          <TermsPopup
            title={t("pay.termsTitle")}
            version={option.termsVersion}
            sections={[
              {
                title: t("pay.optionTermsTitle", { name: option.providerName || option.name }),
                version: option.termsVersion,
                text: option.terms
              },
              ...(applying && standard
                ? [{
                    title: t("plan.standardTermsTitle"),
                    version: standard.version,
                    summary: (
                      <ul>
                        <li>{t("plan.chargeLine", { percent: String(planChargePercent(standard, option.category)) })}</li>
                        <li>{t("plan.graceLine", { days: standard.graceDays, fee: money(standard.lateFeeMinor) })}</li>
                        <li>{t("plan.cancelLine", { percent: String(standard.cancellationFeePercent), fixed: money(standard.cancellationFeeFixedMinor) })}</li>
                      </ul>
                    ),
                    text: standard.text
                  }]
                : [])
            ]}
            download={`/terms/download?option=${encodeURIComponent(option.id)}${applying && standard ? "&standard=1" : ""}`}
            accepted={accepted && (!applying || standardAccepted)}
            onAccept={(yes) => {
              setAccepted(yes);
              setStandardAccepted(yes);
            }}
            acceptLabel={t("pay.acceptTerms")}
          />
        </div>
      ) : null}
    </>
  );

  return (
    <fieldset className="pay-step">
      <legend>{t("pay.howToPay")}</legend>
      <div className="pay-categories" role="radiogroup" aria-label={t("pay.howToPay")}>
        {PAYMENT_CATEGORIES.map((key) => {
          const open = checkout.categories.some((c) => c.category === key);
          // Once a button is chosen the others step aside (one thing at a time); "Change" brings them back.
          if (category && category !== key) return null;
          if (!open) {
            // Not switched on yet: shown so buyers know it is coming, but it cannot be chosen.
            return (
              <button key={key} type="button" role="radio" aria-checked={false} aria-disabled="true" disabled className="pay-category pay-category-soon" style={categoryStyle(key)}>
                <span className="pay-category-num" aria-hidden="true">{CATEGORY_COLORS[key].n}</span>
                <span className="pay-category-text">
                  <strong>{t(`pay.cat.${key}` as MessageKey)}</strong>
                  <span>{t(`pay.cat.${key}.hint` as MessageKey)}</span>
                  <span className="pay-soon">{t("pay.comingSoon")}</span>
                </span>
              </button>
            );
          }
          const on = category === key;
          return (
            <div key={key} className={on ? "pay-category-group pay-category-group-on" : "pay-category-group"} style={categoryStyle(key)}>
              <button
                type="button"
                role="radio"
                aria-checked={on}
                aria-expanded={on}
                className={on ? "pay-category pay-category-on" : "pay-category"}
                onClick={(e) => {
                  setCategory(key);
                  choose("");
                  // The button just above may have closed: keep this one, and its options, in view.
                  const button = e.currentTarget;
                  requestAnimationFrame(() => button.scrollIntoView({ block: "nearest" }));
                }}
              >
                <span className="pay-category-num" aria-hidden="true">{CATEGORY_COLORS[key].n}</span>
                <span className="pay-category-text">
                  <strong>{t(`pay.cat.${key}` as MessageKey)}</strong>
                  <span>{t(`pay.cat.${key}.hint` as MessageKey)}</span>
                </span>
                <span className="pay-category-chevron" aria-hidden="true">{on ? "▾" : "▸"}</span>
              </button>
              {on ? (
                <div className="pay-category-panel">
                  <button
                    type="button"
                    className="link-button pay-category-change"
                    onClick={() => {
                      setCategory("");
                      choose("");
                    }}
                  >
                    {t("pay.changeHow")}
                  </button>
                  {chosen}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * Terms and conditions, one thing at a time: a short line with "Read the terms", which opens them
 * on their own (a pop-up over checkout, with Download), and the acceptance box. Accepting in the
 * pop-up ticks the box. The version is a small tag, not part of the title. The pop-up goes on the
 * page itself (a portal), so nothing floating (the order button) covers its buttons.
 */
type TermsSection = { title: string; version: number; summary?: ReactNode; text: string };

function TermsPopup({ title, version, sections, download, accepted, onAccept, acceptLabel }: {
  title: string;
  version: number;
  // More than one: each under its own small heading, read and accepted together.
  sections: TermsSection[];
  download: string;
  accepted: boolean;
  onAccept: (yes: boolean) => void;
  acceptLabel: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  return (
    <div className="terms-line">
      <div className="terms-line-head">
        <span className="pay-subhead">
          {title}{sections.length === 1 ? <> <span className="terms-version">{t("pay.termsVersion", { version })}</span></> : null}
        </span>
        <button type="button" className="button button-small button-secondary" onClick={() => setOpen(true)}>{t("pay.readTerms")}</button>
      </div>
      <label className="checkbox-row">
        <input type="checkbox" checked={accepted} onChange={(e) => onAccept(e.target.checked)} />
        <span>{acceptLabel}</span>
      </label>
      {open
        ? createPortal(
            <div className="terms-backdrop" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
              <div className="terms-sheet">
                <div className="terms-sheet-head">
                  <h3>
                    {title}{sections.length === 1 ? <> <span className="terms-version">{t("pay.termsVersion", { version })}</span></> : null}
                  </h3>
                  <button type="button" className="product-sheet-close" aria-label={t("pay.closeTerms")} onClick={() => setOpen(false)}>×</button>
                </div>
                <div className="terms-sheet-body" tabIndex={0}>
                  {sections.map((s, i) => (
                    <section key={i} className="terms-section">
                      {sections.length > 1 ? (
                        <h4>
                          {s.title} <span className="terms-version">{t("pay.termsVersion", { version: s.version })}</span>
                        </h4>
                      ) : null}
                      {s.summary ? <div className="terms-summary">{s.summary}</div> : null}
                      {s.text}
                    </section>
                  ))}
                </div>
                <div className="terms-sheet-actions">
                  <button type="button" className="button" onClick={() => { onAccept(true); setOpen(false); }}>{t("pay.acceptAndClose")}</button>
                  <a className="button button-secondary" href={download} download>{t("pay.downloadTerms")}</a>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

type PlanDraft = { deposit: string; count: string; frequency: Frequency; first: string };
const EMPTY_PLAN: PlanDraft = { deposit: "", count: "", frequency: "monthly", first: "" };

/** A whole amount typed with or without thousands separators (NaN when it is not one). */
function parseWhole(text: string) {
  const clean = text.replace(/[,\s]/g, "");
  return /^\d+$/.test(clean) ? Number(clean) : Number.NaN;
}

/**
 * An application: the plan the buyer proposes (deposit, how many payments, how often, from
 * when), within the option's limits, and what it comes to with the standard plan charge. The
 * finance agent may change it when approving.
 */
function PlanProposal({ option, draft, onDraft, problem, chargePercent, totalMinor, today, money }: {
  option: Option;
  draft: PlanDraft;
  onDraft: (draft: PlanDraft) => void;
  problem: string | null;
  chargePercent: number;
  totalMinor: number;
  today: string;
  money: (minor: number) => string;
}) {
  const t = useT();
  const smallest = minDeposit(totalMinor, option.minDepositPercent);
  const most = maxInstalments(draft.frequency, option.maxMonths);
  const deposit = parseWhole(draft.deposit);
  const count = parseWhole(draft.count);
  const touched = draft.deposit !== "" && draft.count !== "" && draft.first !== "";
  const ready = touched && !problem;
  const planTotalMinor = ready ? planTotal(totalMinor, deposit, chargePercent) : null;
  const items = ready ? buildSchedule({ depositMinor: deposit, instalments: count, frequency: draft.frequency, firstDueDate: draft.first, totalMinor: planTotalMinor!, startDate: today }) : [];
  const each = items.find((i) => i.kind === "instalment")?.amountMinor ?? 0;
  return (
    <div className="kattale">
      <p className="pay-subhead">{t("plan.proposeTitle")}</p>
      <p className="hint">{t("plan.proposeHint")}</p>
      <div className="form-grid-2">
        <div>
          <label htmlFor="pp-dep">{t("plan.deposit")} *</label>
          <input id="pp-dep" inputMode="numeric" value={draft.deposit} placeholder={smallest.toLocaleString("en-US")} onChange={(e) => onDraft({ ...draft, deposit: e.target.value })} />
          {smallest > 0 ? <span className="hint">{t("plan.minDeposit", { amount: money(smallest) })}</span> : null}
        </div>
        <div>
          <label htmlFor="pp-freq">{t("plan.howOften")} *</label>
          <select id="pp-freq" value={draft.frequency} onChange={(e) => onDraft({ ...draft, frequency: e.target.value as Frequency })}>
            <option value="monthly">{t("plan.monthly")}</option>
            <option value="weekly">{t("plan.weekly")}</option>
          </select>
        </div>
        <div>
          <label htmlFor="pp-n">{t("plan.count")} *</label>
          <input id="pp-n" inputMode="numeric" value={draft.count} onChange={(e) => onDraft({ ...draft, count: e.target.value })} />
          <span className="hint">{t("plan.maxCount", { count: most })}</span>
        </div>
        <div>
          <label htmlFor="pp-first">{t("plan.firstPayment")} *</label>
          <input id="pp-first" type="date" min={addDays(today, 1)} max={addDays(today, MAX_FIRST_PAYMENT_DAYS)} value={draft.first} onChange={(e) => onDraft({ ...draft, first: e.target.value })} />
        </div>
      </div>
      {touched && problem ? <p className="auth-message" role="alert">{problem}</p> : null}
      {planTotalMinor !== null ? (
        <dl className="kattale-bill">
          <dt>{t("kattale.order")}</dt>
          <dd>{money(totalMinor)}</dd>
          <dt>{t("plan.charge", { percent: String(chargePercent) })}</dt>
          <dd>{money(planTotalMinor - totalMinor)}</dd>
          <dt className="kattale-total">{t("plan.total")}</dt>
          <dd className="kattale-total">{money(planTotalMinor)}</dd>
          <dt>{t("plan.summaryLabel")}</dt>
          <dd>{t(draft.frequency === "weekly" ? "plan.summaryWeekly" : "plan.summaryMonthly", { deposit: money(deposit), count, each: money(each) })}</dd>
        </dl>
      ) : null}
      <p className="hint">{t("plan.agentMayChange")}</p>
    </div>
  );
}

/**
 * Checkout with Kattale: the buyer's contribution to the Solar Switch App Academy (required, at
 * least the minimum, non-refundable), why it is asked for, the whole bill, and the payment
 * provider's own service fee, which is not on the bill but is shown up front as an estimate.
 */
function KattaleContribution({
  option,
  rules,
  text,
  onText,
  contribution,
  problem,
  totalMinor,
  money
}: {
  option: Option;
  rules: NonNullable<Option["contribution"]>;
  text: string;
  onText: (text: string) => void;
  contribution: number;
  problem: string | null;
  totalMinor: number;
  money: (minor: number) => string;
}) {
  const t = useT();
  const fee = feeOn(totalMinor, option);
  const bill = totalMinor + fee + contribution;
  const providerFee = providerFeeEstimate(bill, option.providerFeePercent);
  return (
    <div className="kattale">
      <p className="pay-subhead">{t("kattale.title")}</p>
      <div className="kattale-helper" role="note">
        <span aria-hidden="true">🎓</span>
        <p>{t("kattale.why")} {t("kattale.rules")}</p>
      </div>
      <label htmlFor="kattale-amount">{t("kattale.amount", { currency: "UGX" })} *</label>
      <input
        id="kattale-amount"
        inputMode="numeric"
        autoComplete="off"
        required
        placeholder={(rules.quick[1] ?? rules.quick[0] ?? 10_000).toLocaleString("en-US")}
        value={text}
        aria-invalid={Boolean(problem)}
        aria-describedby={problem ? "kattale-problem" : undefined}
        onChange={(e) => onText(e.target.value)}
      />
      <div className="quick-row kattale-quick" role="group" aria-label={t("kattale.amount", { currency: "UGX" })}>
        {rules.quick.map((amount) => (
          <button key={amount} type="button" className={contribution === amount ? "chip chip-on" : "chip"} aria-pressed={contribution === amount} onClick={() => onText(amount.toLocaleString("en-US"))}>
            {money(amount)}
          </button>
        ))}
      </div>
      {problem ? <p id="kattale-problem" className="auth-message" role="alert">{problem}</p> : null}

      <p className="pay-subhead">{t("kattale.bill")}</p>
      <dl className="kattale-bill">
        <dt>{t("kattale.order")}</dt>
        <dd>{money(totalMinor)}</dd>
        {fee > 0 ? (
          <>
            <dt>{t("kattale.fee")}</dt>
            <dd>{money(fee)}</dd>
          </>
        ) : null}
        <dt>{t("kattale.contribution")}</dt>
        <dd>{contribution ? money(contribution) : "—"}</dd>
        <dt className="kattale-total">{t("kattale.total")}</dt>
        <dd className="kattale-total">{money(bill)}</dd>
      </dl>
      <p className="hint kattale-provider-fee">
        {t("kattale.providerFee", { provider: option.connectorName || option.name })}{" "}
        {providerFee !== null ? t("kattale.providerFeeEstimate", { amount: money(providerFee), percent: String(option.providerFeePercent) }) : null}
      </p>
    </div>
  );
}

/**
 * An application (instalments, pay as you use, save up for it with an outside provider): the
 * buyer pays only the non-refundable application fee now, through Pesapal; then the order details
 * go to the provider for approval. Pesapal's own service fee is shown as an estimate.
 */
function ApplicationFee({ option, rule, totalMinor, money }: { option: Option; rule: ApplicationFeeRule; totalMinor: number; money: (minor: number) => string }) {
  const t = useT();
  const fee = applicationFeeFor(totalMinor, rule);
  const providerFee = providerFeeEstimate(fee, option.providerFeePercent);
  const provider = option.providerName || option.connectorName;
  return (
    <div className="kattale">
      <p className="pay-subhead">{t("pay.applicationTitle")}</p>
      <div className="kattale-helper" role="note">
        <span aria-hidden="true">📝</span>
        <p>
          {t("pay.applicationNote", { amount: money(fee), how: feeHow(rule, t, money), provider })} <strong>{t("pay.applicationNonRefundable")}</strong>
        </p>
      </div>
      <p className="hint">
        {t("kattale.providerFee", { provider: option.payThrough })}{" "}
        {providerFee !== null ? t("kattale.providerFeeEstimate", { amount: money(providerFee), percent: String(option.providerFeePercent) }) : null}
      </p>
    </div>
  );
}

/** How an application fee is made up, in words: "2% of your order total + UGX 10,000". */
function feeHow(rule: ApplicationFeeRule, t: ReturnType<typeof useT>, money: (minor: number) => string) {
  if (rule.percent > 0 && rule.fixedMinor > 0) return t("pay.appFeeBoth", { percent: String(rule.percent), fixed: money(rule.fixedMinor) });
  if (rule.percent > 0) return t("pay.appFeePercent", { percent: String(rule.percent) });
  return t("pay.appFeeFixed");
}
