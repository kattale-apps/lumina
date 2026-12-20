"use client";

import { useEffect, useMemo, useState } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import { useT, type MessageKey } from "@/lib/i18n";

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
};

/** The fee on an order: a % (rounded up) plus a fixed amount, as the server works it out. */
export function feeOn(totalMinor: number, option: Pick<Option, "feePercent" | "feeFixedMinor">) {
  return Math.ceil((totalMinor * option.feePercent) / 100) + option.feeFixedMinor;
}

const LONG_TERM = new Set(["instalments", "wallet"]);

/**
 * "How would you like to pay?": the payment categories as large buttons, then the options of the
 * chosen category, then the chosen option's terms (to accept) and questions. Reports the choice
 * to the basket through onChange (null until an option is chosen).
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
  const [category, setCategory] = useState<Category["category"] | "">(checkout.categories.length === 1 ? checkout.categories[0].category : "");
  const [optionId, setOptionId] = useState<string>("");
  const [accepted, setAccepted] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const options = useMemo(() => checkout.categories.find((c) => c.category === category)?.options ?? [], [checkout, category]);
  const option = options.find((o) => o.id === optionId) ?? null;
  const blockedReason = (o: Option): MessageKey | null => {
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
      accepted,
      answers: option.questions.map((q) => ({ key: q.key, value: answers[q.key] ?? "" })),
      kind: option.kind,
      payMinor: totalMinor + feeOn(totalMinor, option)
    });
  }, [option, accepted, answers, totalMinor, onChange]);

  function choose(id: string) {
    setOptionId(id);
    setAccepted(false);
    setAnswers({});
  }

  return (
    <fieldset className="pay-step">
      <legend>{t("pay.howToPay")}</legend>
      <div className="pay-categories" role="radiogroup" aria-label={t("pay.howToPay")}>
        {checkout.categories.map((c) => (
          <button
            key={c.category}
            type="button"
            role="radio"
            aria-checked={category === c.category}
            className={category === c.category ? "pay-category pay-category-on" : "pay-category"}
            onClick={() => {
              setCategory(c.category);
              choose("");
            }}
          >
            <strong>{t(`pay.cat.${c.category}` as MessageKey)}</strong>
            <span>{t(`pay.cat.${c.category}.hint` as MessageKey)}</span>
          </button>
        ))}
      </div>

      {category ? (
        <div className="pay-options" role="radiogroup" aria-label={t("pay.chooseOption")}>
          {options.map((o) => {
            const blocked = blockedReason(o);
            const fee = feeOn(totalMinor, o);
            return (
              <label key={o.id} className={o.id === optionId ? "pay-option pay-option-on" : blocked ? "pay-option pay-option-off" : "pay-option"}>
                <input type="radio" name="pay-option" value={o.id} checked={o.id === optionId} disabled={Boolean(blocked)} onChange={() => choose(o.id)} />
                <span className="pay-option-body">
                  <strong>{o.name}</strong>
                  {o.providerName ? <span className="muted">{o.providerName}</span> : null}
                  {o.description ? <span>{o.description}</span> : null}
                  {fee > 0 ? <span>{t("pay.fee", { amount: money(fee) })} · {t("pay.youPay", { amount: money(totalMinor + fee) })}</span> : null}
                  {o.sandbox ? <span className="pill pill-warn">{t("pay.sandbox")}</span> : null}
                  {blocked ? <span className="muted">{t(blocked)}</span> : null}
                </span>
              </label>
            );
          })}
        </div>
      ) : null}

      {option ? (
        <div className="pay-details">
          {LONG_TERM.has(option.category) ? <p className="hint">{t("pay.longTermNote")}</p> : null}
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
          <p className="pay-subhead">{t("pay.terms", { version: option.termsVersion })}</p>
          <div className="pay-terms" tabIndex={0}>{option.terms}</div>
          <label className="checkbox-row">
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
            <span>{t("pay.acceptTerms")}</span>
          </label>
        </div>
      ) : null}
    </fieldset>
  );
}
