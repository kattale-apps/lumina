"use client";

import { RequireAccount } from "@/components/RequireAccount";
import { useTrack } from "@/components/VisitorTracker";
import { PUBLIC_SITE } from "@/lib/site";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useConvex, useMutation, useQuery } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { guideByKey } from "../../../convex/lib/applianceGuide";
import { ApplianceEditor, rowsToItems, type ApplianceRow } from "./ApplianceEditor";
import type { ReportLine } from "./usageReport";
import { SmsImport, useSmsSummary } from "./SmsImport";
import { AppUpdateNeeded, savePdf } from "../../lib/savePdf";
import { rememberPendingRequest } from "../../lib/pendingRequests";
import { clearPendingEstimate, savePendingEstimate } from "../../lib/pendingEstimate";
import { Rich, useT, type MessageKey } from "@/lib/i18n";
import { en } from "@/lib/i18n/en";
import { StepButtons, StepProgress, useGoBack } from "@/components/StepNav";
import { requestReference, WhatsAppSend } from "@/components/WhatsAppSend";
import { NameplatePhotos, usePhotoSet } from "@/components/NameplatePhotos";
import { PublicShell } from "@/components/PublicShell";
import { WhyHybrid } from "./WhyHybrid";

const STEPS = 4;

type Grid = "none" | "unreliable" | "reliable";
/** Matches RECOMMENDATION_KEY on the server: ask a technician to design a system. */
const RECOMMENDATION = "recommendation";
type Category = "residential" | "commercial_small" | "commercial_medium" | "industrial";

const CATEGORY_CHOICES: { value: Category; emoji: string }[] = [
  { value: "residential", emoji: "🏠" },
  { value: "commercial_small", emoji: "🏪" },
  { value: "commercial_medium", emoji: "🏨" },
  { value: "industrial", emoji: "🏭" }
];

const GRID_CHOICES: { value: Grid; emoji: string }[] = [
  { value: "reliable", emoji: "✅" },
  { value: "unreliable", emoji: "⚠️" },
  { value: "none", emoji: "🚫" }
];

function message(error: unknown, fallback: string) {
  if (error instanceof ConvexError && typeof error.data === "string") return error.data;
  return fallback;
}

/** Why the options could not be worked out: offline, or a problem on the server (not the answers). */
function calculationError(error: unknown, t: (key: MessageKey) => string) {
  if (error instanceof ConvexError) return message(error, t("estimate.errServer"));
  if (typeof navigator !== "undefined" && navigator.onLine === false) return t("estimate.errOffline");
  return t("estimate.errServer");
}

/** Text for a fixed option template, translated when the key is known, else the server's English. */
function optionText(t: (key: MessageKey) => string, key: string, fallback: string) {
  const k = key as MessageKey;
  return k in en ? t(k) : fallback;
}

/**
 * Decided 2026-12-02: customers see what each part is and its size, never the brand or model
 * (staff see those on the request). E.g. "Solar panels, 550 W each", "Battery, 5 kWh lithium".
 */
function genericDetail(c: { role: string; detail?: string }) {
  const extra = c.role === "Battery" ? " lithium" : "";
  return c.detail ? `${c.detail}${extra}` : "";
}
function genericPart(c: { role: string; detail?: string }) {
  const detail = genericDetail(c);
  return detail ? `${c.role} (${detail})` : c.role;
}

function money(minor: number, exponent: number, currency: string) {
  const value = minor / 10 ** exponent;
  return `${currency} ${value.toLocaleString("en-US", { maximumFractionDigits: exponent })}`;
}

export default function EstimatePage() {
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) return <Unavailable />;
  return <RequireAccount><Estimator /></RequireAccount>;
}

function Unavailable() {
  const t = useT();
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <h1>{t("estimate.unavailable")}</h1>
        <p>{t("estimate.unavailableHint")}</p>
      </section>
    </main>
  );
}

function Estimator() {
  const t = useT();
  const goBack = useGoBack("/");
  const convex = useConvex();
  const config = useQuery(api.estimator.publicConfig, {});
  // Public sign-up is off for now: the request reaches the team without an account.
  const signUpOpen = useQuery(api.access.signUpStatus, {})?.publicSignUpOpen ?? false;
  // Use the same customer-account lookup as the customer dashboard, not staff/profile state.
  const customer = useQuery(api.shop.myAccount, {});
  const submit = useMutation(api.estimator.submitRequest);
  const track = useTrack();
  // Every check is recorded for the sales log; the request then links back to it.
  const logCheck = useMutation(api.checks.logCheck);
  const opened = useMutation(api.whatsappAgents.opened);
  const [checkId, setCheckId] = useState<Id<"publicChecks"> | null>(null);
  // Optional nameplate photos, one set per appliance card.
  const photos = usePhotoSet();

  const [category, setCategory] = useState<Category>("residential");
  // Most customers have grid power that comes and goes, so that is the starting answer.
  const [grid, setGrid] = useState<Grid | null>("unreliable");
  // One question on screen at a time, then a page with the results.
  const [step, setStep] = useState(1);
  const [view, setView] = useState<"questions" | "results">("questions");
  const [rows, setRows] = useState<ApplianceRow[]>([]);
  // Step 3 (optional): Yaka usage, pasted token messages, or "I don't know".
  // How much money they spend on Yaka in a period; the units are worked out from their price per unit.
  const [yakaMoney, setYakaMoney] = useState("");
  const [yakaPeriod, setYakaPeriod] = useState<"daily" | "weekly" | "monthly">("monthly");
  const [yakaUnknown, setYakaUnknown] = useState(false);
  // Copied UEDCL token messages are an additional way to answer the Yaka usage question.
  const [smsText, setSmsText] = useState("");
  const [smsMeter, setSmsMeter] = useState<string | null>(null);
  const [smsDaysByMeter, setSmsDaysByMeter] = useState<Record<string, string>>({});
  const sms = useSmsSummary(smsText, smsMeter, smsDaysByMeter);
  // What the shown results were calculated from, so the PDF matches the screen.
  const [snapshot, setSnapshot] = useState<{
    lines: ReportLine[];
    category: Category;
    /** What the token messages showed, when both appliances and messages were given. */
    tokens: { dailyKwh: number; monthCost: number; pricePerUnit: number } | null;
  } | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FunctionReturnType<typeof api.estimator.recommend> | null>(null);
  // Every option the customer added to their request, in the order they added them (decided
  // 2026-12-02: they can ask about several at once and send them together).
  const [chosen, setChosen] = useState<string[]>([]);
  const toggleChoice = (key: string) => {
    const adding = !chosen.includes(key);
    setChosen((all) => (all.includes(key) ? all.filter((k) => k !== key) : [...all, key]));
    setError(null);
    if (adding) setTimeout(() => document.getElementById("request")?.scrollIntoView({ behavior: "smooth" }), 50);
  };
  const [form, setForm] = useState({ name: "", phone: "", email: "", location: "", website: "" });
  const signedInCustomer = customer?.signedIn === true;
  const hasCustomerAccount = signedInCustomer && customer.account !== null;
  // An account made with an email has no phone yet: it is asked for here, and saved to the account.
  const accountPhone = hasCustomerAccount ? customer.account!.phone : null;
  // After sending: whether the request already went to a signed-in customer account.
  const [done, setDone] = useState<null | { hasAccount: boolean; whatsappText: string | null; whatsappNumber: string | null; requestId: Id<"quoteRequests"> | null }>(null);

  function runQuery(input: FunctionArgs<typeof api.estimator.recommend>) {
    return convex.query(api.estimator.recommend, input);
  }

  if (config === undefined) {
    return <Shell><p className="muted">{t("common.loading")}</p></Shell>;
  }
  if (!config.enabled) {
    return (
      <Shell>
        <h1>{t("estimate.notOpen")}</h1>
        <p className="muted">{t("estimate.notOpenHint")}</p>
      </Shell>
    );
  }

  const exponent = config.exponent;
  const unitRate = config.categoryRatesMinor?.[category] ?? config.tariffMinorPerKwh;
  const currency = config.currency;

  // Token messages are usable once there is a time span to spread them over.
  // Yaka spending turned into units as they type: money ÷ price per unit for their customer type.
  const yakaRate = unitRate / 10 ** exponent;
  const yakaAmount = Number(yakaMoney.replace(/[,\s]/g, ""));
  const yakaUnits = !yakaUnknown && Number.isFinite(yakaAmount) && yakaAmount > 0 && yakaRate > 0 ? Math.round((yakaAmount / yakaRate) * 10) / 10 : 0;
  const tokensReady = sms.purchases.length > 0 && sms.summary.days !== null && sms.summary.units > 0;
  // Whole currency units only: the server refuses fractions of a shilling.
  const tokenRate = tokensReady && sms.summary.pricePerUnit ? Math.round(sms.summary.pricePerUnit) : undefined;

  function buildInput() {
    // Appliances drive the design. Without appliances, Yaka units or token messages give the usage.
    if (rows.length === 0) {
      if (yakaUnits > 0) {
        const days = yakaPeriod === "daily" ? 1 : yakaPeriod === "weekly" ? 7 : 30;
        return {
          mode: "bill" as const,
          category,
          units: yakaUnits,
          days,
          amount: Math.round(yakaAmount)
        };
      }
      return {
        mode: "bill" as const,
        category,
        units: sms.summary.units,
        days: sms.summary.days ?? 0,
        amount: sms.summary.amount > 0 ? sms.summary.amount : undefined
      };
    }
    return {
      mode: "appliances" as const,
      category,
      items: rowsToItems(rows),
      ratePerKwh: tokenRate
    };
  }

  function toTop() {
    setTimeout(() => document.getElementById("estimate-top")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }
  function goToStep(next: number) {
    setError(null);
    setStep(next);
    toTop();
  }

  /** Next: the following question, or the results after the last one. */
  async function calculate(event: FormEvent) {
    event.preventDefault();
    // Questions can be moved through freely; what is missing is checked when sending.
    if (step < STEPS) {
      goToStep(step + 1);
      return;
    }
    if (!grid) {
      goToStep(2);
      setError(t("estimate.errGrid"));
      return;
    }
    if (sms.purchases.length > 0 && !sms.summary.days) {
      setError(t("estimate.errDays"));
      return;
    }
    if (rows.length === 0 && !tokensReady && !(yakaUnits > 0)) {
      goToStep(3);
      setError(t("estimate.errNothing"));
      return;
    }
    setBusy(true);
    setError(null);
    setChosen([]);
    try {
      const check = { input: buildInput(), grid };
      const response = await runQuery(check);
      setResult(response);
      setCheckId(null);
      track("estimate", { label: `about ${response.summary.dailyKwh} kWh a day` });
      void logCheck({
        kind: "energy",
        summary: [
          rows.length ? `${rows.length} appliance(s)` : "Token messages",
          `about ${response.summary.dailyKwh} kWh a day`,
          `grid: ${en[`estimate.grid.${grid}` as MessageKey] ?? grid}`,
          `${response.options.length} option(s) shown`
        ].join(", ")
      }).then((r) => setCheckId(r.checkId)).catch(() => undefined);
      // Kept on the phone so the same options appear in My recommendations after signing up.
      if (customer !== undefined && !hasCustomerAccount) savePendingEstimate(check);
      setSnapshot({
        category,
        lines:
          rows.length > 0
            ? rows.map((r) => {
                const g = guideByKey(r.guideKey);
                return {
                  name: g && g.sizes.length > 1 && r.size ? `${r.name}, ${r.size}` : r.name,
                  powerW: Number(r.powerW),
                  quantity: Number(r.quantity),
                  hoursPerDay: Number(r.hours),
                  duty: g?.duty ?? 1
                };
              })
            : [],
        tokens:
          rows.length > 0 && tokensReady && sms.summary.projection && tokenRate
            ? { dailyKwh: sms.summary.projection.kwh.day, monthCost: sms.summary.projection.cost.month, pricePerUnit: tokenRate }
            : null
      });
      setView("results");
      toTop();
    } catch (e) {
      setResult(null);
      setSnapshot(null);
      setError(calculationError(e, t));
    } finally {
      setBusy(false);
    }
  }

  async function downloadReport() {
    if (!result || !snapshot) return;
    setPdfBusy(true);
    try {
      const { buildUsageReport } = await import("./usageReport");
      const bytes = await buildUsageReport({
        companyName: config!.enabled ? config!.companyName : "Solar Switch",
        customerType: en[`estimate.cat.${snapshot.category}` as MessageKey] ?? "",
        currency: result.currency,
        exponent: result.exponent,
        rateMinorPerKwh: result.summary.ratePerKwhMinor,
        dailyKwh: result.summary.dailyKwh,
        peakW: result.summary.peakW,
        basis: result.summary.basis,
        lines: snapshot.lines,
        // The recommendations travel with the report. Parts only: prices are never included.
        options: result.options.map((o) => ({
          title: o.title,
          blurb: o.blurb,
          components: o.components.map((c) => `${c.quantity} x ${genericPart(c)}`),
          figures: [
            o.arrayKw !== null ? `Solar ${o.arrayKw} kW, about ${o.solarKwhPerDay ?? 0} kWh a day${o.coveragePercent !== null ? `, covers about ${o.coveragePercent}% of your use` : ""}` : "",
            o.batteryKwh !== null ? `Battery ${o.batteryKwh} kWh` : ""
          ].filter(Boolean),
          notes: o.notes
        }))
      });
      await savePdf(bytes, `energy-usage-estimate-${new Date().toISOString().slice(0, 10)}.pdf`, "Energy usage estimate", { ready: t("pdf.ready"), open: t("pdf.open"), hint: t("pdf.hint"), close: t("pdf.close") });
    } catch (e) {
      setError(e instanceof AppUpdateNeeded ? e.message : t("estimate.errPdf"));
    } finally {
      setPdfBusy(false);
    }
  }

  /** The request as a WhatsApp message to the company, in English for the technician. */
  function whatsappMessage(requestId: string) {
    if (!result || !config?.enabled) return null;
    const who = hasCustomerAccount ? { name: customer.account!.name, phone: accountPhone ?? form.phone } : { name: form.name, phone: form.phone };
    const fmt = (minor: number | null) => (minor === null ? null : money(minor, result.exponent, result.currency));
    const appliances = (snapshot?.lines ?? []).slice(0, 15).map((l) => `• ${l.quantity} × ${l.name} (${l.hoursPerDay} h a day)`);
    const more = (snapshot?.lines.length ?? 0) > 15 ? [`• …and ${(snapshot?.lines.length ?? 0) - 15} more`] : [];
    const chosenLines = chosen.flatMap((key) => {
      if (key === RECOMMENDATION) return ["• A system recommendation and quotation"];
      const o = result.options.find((x) => x.key === key);
      if (!o) return [];
      const parts = o.components.map((c) => `${c.quantity} × ${genericPart(c)}`).join(", ");
      const price = o.partsPriceMinor !== null ? ` (parts about ${fmt(o.partsPriceMinor)})` : "";
      return [`• ${o.title}${price}`, parts ? `  ${parts}` : ""].filter(Boolean);
    });
    const month = fmt(result.summary.costPerMonthMinor);
    return [
      `Hello ${config.companyName}, I would like a solar recommendation.`,
      "",
      `Name: ${who.name}`,
      `Phone: ${who.phone}`,
      `Location: ${form.location}`,
      `Type: ${en[`estimate.cat.${snapshot?.category ?? category}` as MessageKey] ?? ""}`,
      grid ? `Electricity: ${en[`estimate.grid.${grid}` as MessageKey]}` : "",
      `Energy use: about ${result.summary.dailyKwh} kWh a day${month ? ` (about ${month} a month)` : ""}`,
      `Busiest moment: about ${result.summary.peakW.toLocaleString("en-US")} W`,
      ...(appliances.length ? ["", "Appliances:", ...appliances, ...more] : []),
      "",
      chosen.length > 1 ? "Interested in these options:" : "Interested in:",
      ...chosenLines,
      `Reference: ${requestReference(requestId)}`,
      `Open in the app: ${PUBLIC_SITE}/dashboard/leads/${requestId}`
    ].filter((line, i, all) => line !== "" || all[i - 1] !== "").join("\n");
  }

  async function request(event: FormEvent) {
    event.preventDefault();
    if (!grid || chosen.length === 0) return;
    if (photos.uploading) {
      setError(t("photos.wait"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const sent = await submit({
        checkId: checkId ?? undefined,
        input: buildInput(),
        grid,
        optionKey: chosen[0],
        optionKeys: chosen,
        // Profile identity is authoritative for signed-in users; never trust editable client fields.
        // The server takes these from the account when signed in, so only send them otherwise.
        name: hasCustomerAccount ? undefined : form.name,
        phone: accountPhone ? undefined : form.phone,
        email: hasCustomerAccount ? undefined : form.email || undefined,
        location: form.location,
        website: form.website || undefined,
        // Photos of appliances still in the list.
        photos: photos.forRequest((key) => rows.some((r) => r.id === key))
      });
      if (sent.claimToken) rememberPendingRequest(sent.claimToken);
      // Sent: nothing is left waiting to be carried over.
      clearPendingEstimate();
      track("quote_request", { label: `${chosen.length} option${chosen.length === 1 ? "" : "s"} chosen` });
      setDone({ hasAccount: sent.hasAccount, whatsappText: sent.requestId ? whatsappMessage(sent.requestId) : null, whatsappNumber: sent.whatsappNumber, requestId: sent.requestId });
    } catch (e) {
      setError(message(e, t("common.genericError")));
    } finally {
      setBusy(false);
    }
  }

  const firstEmpty = hasCustomerAccount
    ? (!accountPhone && !form.phone.trim() ? "phone" : form.location.trim() ? "" : "location")
    : !form.name.trim() ? "name" : !form.phone.trim() ? "phone" : !form.location.trim() ? "location" : "";
  const glowIf = (field: string) => (firstEmpty === field ? "guide-glow" : undefined);

  if (done) {
    return (
      <Shell>
        <h1>{t("estimate.thanks", { name: (hasCustomerAccount ? customer.account!.name : form.name).split(" ")[0] })}</h1>
        <p>
          <Rich text={t("estimate.thanksText", { phone: accountPhone ?? form.phone })} />
        </p>
        {done.whatsappNumber && done.whatsappText ? <WhatsAppSend number={done.whatsappNumber} text={done.whatsappText} onOpen={() => { if (done.requestId) void opened({ quoteRequestId: done.requestId }); }} /> : null}
        {done.hasAccount ? (
          <div className="next-step next-step-ok">
            <strong>{t("estimate.inAccountTitle")}</strong>
            <p>{t("estimate.inAccountText")}</p>
            <Link className="button" href="/my-requests">{t("estimate.goToRecommendations")}</Link>
          </div>
        ) : !signUpOpen ? (
          <div className="next-step">
            <strong>{t("estimate.noAccountTitle")}</strong>
            <p>{t("estimate.noAccountText")}</p>
          </div>
        ) : (
          <div className="next-step">
            <strong>{t("estimate.signUpTitle")}</strong>
            <p>{t("estimate.signUpText")}</p>
            <Link className="button" href="/sign-up?next=/my-requests">{t("estimate.signUpButton")}</Link>
            <p className="hint">
              <Rich text={t("estimate.signInInstead")} link={(label) => <Link href="/sign-in"><u>{label}</u></Link>} />
            </p>
          </div>
        )}
        {config.contactPhone ? <p className="muted">{t("common.questionsCall", { phone: config.contactPhone })}</p> : null}
        <Link className="button button-secondary" href="/">{t("estimate.backHome")}</Link>
      </Shell>
    );
  }

  return (
    <Shell>
      <span id="estimate-top" />
      <p className="eyebrow">{config.companyName.toUpperCase()}</p>
      {view === "questions" ? (
      <>
      <h1>{t("estimate.title")}</h1>
      {step === 1 ? (
        <>
          <p className="muted">{t("estimate.intro")}</p>
          <p className="hint">
            <Rich text={t("estimate.haveSolar")} link={(label) => <Link href="/estimate/upgrade"><u>{label}</u></Link>} />
          </p>
        </>
      ) : null}

      <form className="panel-form estimate-form" onSubmit={calculate} noValidate>
        <StepProgress
          step={step}
          total={STEPS}
          label={t("wizard.progress", { step, total: STEPS })}
          titles={[t("estimate.step1"), t("estimate.step2"), t("estimate.step3"), t("estimate.step4")]}
          onJump={goToStep}
          jumpLabel={(n, title) => t("wizard.jumpTo", { step: n, title })}
          homeLabel={t("wizard.home")}
        />
        <section className="step step-1" aria-labelledby="q1" hidden={step !== 1}>
          <h2 id="q1"><span className="step-num">1</span> {t("estimate.q1")}</h2>
          <div className="choice-row" role="radiogroup" aria-labelledby="q1">
            {CATEGORY_CHOICES.map((c) => (
              <button type="button" key={c.value} role="radio" aria-checked={category === c.value} className={`choice ${category === c.value ? "choice-on" : ""}`} onClick={() => setCategory(c.value)}>
                <strong><span aria-hidden="true">{c.emoji}</span> {t(`estimate.cat.${c.value}`)}</strong>
                <span>{t(`estimate.cat.${c.value}.hint`)}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="step step-2" aria-labelledby="q2" hidden={step !== 2}>
          <h2 id="q2"><span className="step-num">2</span> {t("estimate.q2")}</h2>
          <div className="choice-row" role="radiogroup" aria-labelledby="q2">
            {GRID_CHOICES.map((c) => (
              <button type="button" key={c.value} role="radio" aria-checked={grid === c.value} className={`choice ${grid === c.value ? "choice-on" : ""}`} onClick={() => setGrid(c.value)}>
                <strong><span aria-hidden="true">{c.emoji}</span> {t(`estimate.grid.${c.value}`)}</strong>
                <span>{t(`estimate.grid.${c.value}.hint`)}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="step step-3" aria-labelledby="q3" hidden={step !== 3}>
          <h2 id="q3"><span className="step-num">3</span> How much money do you spend on Yaka? <span className="step-optional">{t("common.optional")}</span></h2>
          <p className="hint">Enter what you spend and how often, paste Yaka/UEDCL token messages, or choose "I don't know". We work out the units for you.</p>
          <div className="yaka-options">
            <label htmlFor="yaka-money">Amount ({currency})</label>
            <input
              id="yaka-money"
              type="text"
              inputMode="numeric"
              placeholder="For example 50,000"
              value={yakaMoney}
              disabled={yakaUnknown}
              onChange={(e) => {
                const digits = e.target.value.replace(/[^\d]/g, "").slice(0, 10);
                setYakaMoney(digits ? Number(digits).toLocaleString("en-US") : "");
                setYakaUnknown(false);
              }}
            />
            <div className="quick-row" role="radiogroup" aria-label="Yaka usage period">
              {([["Daily", "daily"], ["Weekly", "weekly"], ["Monthly", "monthly"]] as const).map(([label, value]) => (
                <button
                  type="button"
                  role="radio"
                  aria-checked={yakaPeriod === value}
                  key={value}
                  className={`chip ${yakaPeriod === value && !yakaUnknown ? "chip-on" : ""}`}
                  disabled={yakaUnknown}
                  onClick={() => { setYakaPeriod(value); setYakaUnknown(false); }}
                >{label}</button>
              ))}
            </div>
            {yakaUnits > 0 ? (
              <p className="yaka-units" role="status">
                ≈ <strong>{yakaUnits.toLocaleString("en-US")} units</strong> of Yaka a {yakaPeriod === "daily" ? "day" : yakaPeriod === "weekly" ? "week" : "month"}
                {" "}(at about {currency} {Math.round(yakaRate).toLocaleString("en-US")} per unit)
              </p>
            ) : null}
            <button
              type="button"
              className={`button dont-know${yakaUnknown ? " dont-know-on" : ""}`}
              aria-pressed={yakaUnknown}
              onClick={() => { setYakaUnknown((value) => !value); if (!yakaUnknown) setYakaMoney(""); }}
            >
              <span className="dont-know-box" aria-hidden="true">{yakaUnknown ? "✓" : ""}</span>
              I don't know
            </button>
            {yakaUnknown ? <p className="dont-know-note" role="status">✓ {t("estimate.dontKnowOn")}</p> : null}
          </div>
          <div className="yaka-paste">
            <p className="hint"><strong>Or paste Yaka/UEDCL token messages</strong></p>
          </div>
          <SmsImport
            guide={step === 3}
            text={smsText}
            setText={(text) => { setSmsText(text); if (text.trim()) setYakaUnknown(false); }}
            sms={sms}
            setMeter={setSmsMeter}
            daysByMeter={smsDaysByMeter}
            setDaysForMeter={(account, d) => setSmsDaysByMeter((prev) => ({ ...prev, [account]: d }))}
          />
        </section>

        <section className="step step-4" aria-labelledby="q4" hidden={step !== 4}>
          <h2 id="q4"><span className="step-num">4</span> {t("estimate.q3")}</h2>
          {rows.length === 0 ? <p className="guide-pointer">👇 {t("estimate.q3Prompt")}</p> : null}
          <ApplianceEditor
            rows={rows}
            setRows={setRows}
            library={config.appliances}
            guide={step === 4}
            renderExtra={(row) => (
              <NameplatePhotos set={photos} photoKey={row.id} part="appliance" label={row.size ? `${row.name}, ${row.size}` : row.name} />
            )}
          />
          {rows.length === 0 ? <p className="hint">{t("estimate.q3Skip")}</p> : null}
        </section>

        {error ? <p className="auth-message" role="alert">{error}</p> : null}
        <StepButtons
          onBack={step > 1 ? () => goToStep(step - 1) : goBack}
          backLabel={t("wizard.back")}
          nextLabel={busy ? t("estimate.working") : step < STEPS ? t("wizard.next") : t("estimate.show")}
          busy={busy}
          // Glow once the question on screen has an answer; until then the answer area glows.
          glowNext={step <= 2 || step === 3 || step === 4}
        />
      </form>
      </>
      ) : null}

      {view === "results" && result ? (
        <section id="results" className="estimate-results" aria-live="polite">
          <div className="results-head">
            <h1>{t("estimate.resultsTitle")}</h1>
            <button type="button" className="button button-secondary button-small" onClick={() => { setView("questions"); setChosen([]); goToStep(1); }}>
              ← {t("estimate.changeAnswers")}
            </button>
          </div>
          <div className="result-block result-use">
          <h2>{t("estimate.needsTitle")}</h2>
          <div className="projection-grid">
            <div className="tile tile-energy"><span className="tile-label">{t("estimate.tileEnergy")}</span><span className="tile-value">{result.summary.dailyKwh} kWh</span><span className="tile-sub">{t("estimate.perDay")}</span></div>
            {result.summary.costPerDayMinor !== null ? (
              <div className="tile tile-day"><span className="tile-label">{t("estimate.tileCost")}</span><span className="tile-value">{money(result.summary.costPerDayMinor, result.exponent, result.currency)}</span><span className="tile-sub">{t("estimate.perDay")}</span></div>
            ) : null}
            {result.summary.costPerMonthMinor !== null ? (
              <div className="tile tile-month"><span className="tile-label">{t("estimate.tileCost")}</span><span className="tile-value">{money(result.summary.costPerMonthMinor, result.exponent, result.currency)}</span><span className="tile-sub">{t("estimate.perMonth")}</span></div>
            ) : null}
            <div className="tile tile-peak"><span className="tile-label">{t("estimate.tileBusiest")}</span><span className="tile-value">{result.summary.peakW.toLocaleString("en-US")} W</span><span className="tile-sub">{t("estimate.estimated")}</span></div>
          </div>
          </div>
          {snapshot?.tokens ? (
            <p className="token-compare">
              <Rich text={t("estimate.tokensCompare", {
                kwh: snapshot.tokens.dailyKwh,
                month: money(snapshot.tokens.monthCost, result.exponent, result.currency),
                price: money(snapshot.tokens.pricePerUnit, result.exponent, result.currency)
              })} />{" "}
              {Math.abs(snapshot.tokens.dailyKwh - result.summary.dailyKwh) > Math.max(0.5, result.summary.dailyKwh * 0.3)
                ? t("estimate.tokensDiffer")
                : t("estimate.tokensMatch")}
            </p>
          ) : null}
          <div className="result-block result-options">
          <h2>{t("estimate.optionsTitle")}</h2>
          <p className="estimate-banner">{t("estimate.banner")}</p>
          <p className="price-note">
            {t("estimate.partsPriceNote")}
          </p>
          {result.options.length === 0 ? <p className="muted">{t("estimate.noOptionsYet")}</p> : null}
          <WhyHybrid result={result} />

          <div className="option-list">
            {result.options.map((o) => (
              <article key={o.key} className={`option-card ${chosen.includes(o.key) ? "option-on" : ""} ${o.recommended ? "option-recommended" : ""}`}>
                {o.recommended ? <span className="option-badge">{t("estimate.recommendedBadge")}</span> : null}
                <h3>{optionText(t, `option.${o.key}.title`, o.title)}</h3>
                <p className="muted">{optionText(t, `option.${o.key}.blurb`, o.blurb)}</p>
                <ul className="option-facts">
                  <li className={o.cutsBill ? "fact-yes" : "fact-no"}>{o.cutsBill ? t("estimate.factBill") : t("estimate.factNoBill")}</li>
                  <li className={o.key === "bill_saver" ? "fact-no" : "fact-yes"}>
                    {t("estimate.factOutage", { text: optionText(t, `option.${o.key}.outage`, o.duringOutage) })}
                  </li>
                </ul>
                <ul className="component-list">
                  {o.components.map((c) => (
                    <li key={c.role}>
                      <strong>{c.quantity} × {c.role}</strong>
                      <span>{genericDetail(c)}</span>
                      {c.estimated ? <span className="pill pill-warn">{t("estimate.specsPending")}</span> : null}
                    </li>
                  ))}
                </ul>
                <p className="option-figures">
                  {o.arrayKw !== null ? <>{t("estimate.figSolar", { kw: o.arrayKw, kwh: o.solarKwhPerDay ?? 0 })}{o.coveragePercent !== null ? t("estimate.figCoverage", { percent: o.coveragePercent }) : ""}. </> : null}
                  {o.batteryKwh !== null ? <>{t("estimate.figBattery", { kwh: o.batteryKwh })} </> : null}
                  {o.chargeHours !== null ? <>{t("estimate.figRefill", { hours: o.chargeHours })} </> : null}
                  {o.offsetPerMonthMinor !== null && o.offsetPerMonthMinor > 0 ? <>{t("estimate.figOffset", { amount: money(o.offsetPerMonthMinor, result.exponent, result.currency) })}</> : null}
                </p>
                {o.partsPriceMinor !== null ? (
                  <p className="option-price">
                    <Rich text={t(o.partsPriceComplete ? "estimate.partsPrice" : "estimate.partsPricePartial", { amount: money(o.partsPriceMinor, result.exponent, result.currency) })} />
                  </p>
                ) : null}
                {o.notes.map((n) => <p key={n} className="hint">{n}</p>)}
                <button
                  type="button"
                  className={chosen.includes(o.key) ? "button button-secondary option-added" : "button"}
                  aria-pressed={chosen.includes(o.key)}
                  onClick={() => toggleChoice(o.key)}
                >
                  {chosen.includes(o.key) ? t("estimate.addedToRequest") : t("estimate.addToRequest")}
                </button>
              </article>
            ))}
          </div>

          <div className={`recommend-card ${chosen.includes(RECOMMENDATION) ? "option-on" : ""}`}>
            <h3>{result.options.length === 0 ? t("estimate.designForYou") : t("estimate.notSure")}</h3>
            <p>{t("estimate.recommendText")}</p>
            <button
              type="button"
              className="button"
              aria-pressed={chosen.includes(RECOMMENDATION)}
              onClick={() => toggleChoice(RECOMMENDATION)}
            >
              {chosen.includes(RECOMMENDATION) ? t("estimate.addedToRequest") : t("estimate.requestRecommendation")}
            </button>
          </div>
          </div>

          <div className="result-block result-report report-download">
            <button type="button" className="button button-secondary" disabled={pdfBusy || !snapshot} onClick={downloadReport}>
              {pdfBusy ? t("estimate.preparingPdf") : t("estimate.downloadPdf")}
            </button>
            <p className="hint">{t("estimate.pdfHint")}</p>
          </div>


          {chosen.length > 0 ? (
            <form id="request" className="panel-form" onSubmit={request}>
              <h2>{chosen.length === 1 && chosen[0] === RECOMMENDATION ? t("estimate.formTitleRecommendation") : t("estimate.formTitleQuote")}</h2>
              <p className="hint">
                {chosen.length === 1 && chosen[0] === RECOMMENDATION ? t("estimate.formHintRecommendation") : t("estimate.formHintQuote")}
              </p>
              <div className="request-chosen">
                <strong>{t("estimate.askingAbout")}</strong>
                <ul>
                  {chosen.map((key) => (
                    <li key={key}>
                      {key === RECOMMENDATION
                        ? t("estimate.designForYou")
                        : optionText(t, `option.${key}.title`, result.options.find((o) => o.key === key)?.title ?? key)}{" "}
                      <button type="button" className="link-button" onClick={() => toggleChoice(key)}>{t("estimate.removeChoice")}</button>
                    </li>
                  ))}
                </ul>
                <p className="hint">{t("estimate.addMoreHint")}</p>
              </div>
              {customer === undefined ? (
                <p className="hint">{t("estimate.checkingAccount")}</p>
              ) : hasCustomerAccount ? (
                <div className="signed-in-request">
                  <strong>{t("estimate.requestingAs", { name: customer.account!.name })}</strong>
                  {customer.email ? <p className="hint">{customer.email}</p> : null}
                  <p className="hint">{t("estimate.accountUsed")}</p>
                  {accountPhone ? null : (
                    <>
                      <label htmlFor="rq-phone">{t("estimate.phone")}</label>
                      <input id="rq-phone" className={glowIf("phone")} required type="tel" maxLength={20} autoComplete="tel" placeholder="+256 700 000000" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                    </>
                  )}
                  <label htmlFor="rq-loc">{t("estimate.location")}</label>
                  <input id="rq-loc" className={glowIf("location")} required maxLength={200} autoComplete="address-level2" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
                </div>
              ) : (
                <>
                  {signedInCustomer ? <p className="hint">{t("estimate.signedInNoAccount")}</p> : null}
                  <label htmlFor="rq-name">{t("estimate.yourName")}</label>
                  <input id="rq-name" className={glowIf("name")} required maxLength={100} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  <label htmlFor="rq-phone">{t("estimate.phone")}</label>
                  <input id="rq-phone" className={glowIf("phone")} required type="tel" maxLength={20} autoComplete="tel" placeholder="+256 700 000000" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                  {signedInCustomer ? null : (
                    <>
                      <label htmlFor="rq-email">{t("estimate.emailOptional")}</label>
                      <input id="rq-email" type="email" maxLength={120} autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                    </>
                  )}
                  <label htmlFor="rq-loc">{t("estimate.location")}</label>
                  <input id="rq-loc" className={glowIf("location")} required maxLength={200} autoComplete="address-level2" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
                </>
              )}
              <div className="honeypot" aria-hidden="true">
                <label htmlFor="rq-site">Website</label>
                <input id="rq-site" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
              </div>
              {error ? <p className="auth-message" role="alert">{error}</p> : null}
              <button className={`button${firstEmpty ? "" : " guide-glow"}`} type="submit" disabled={busy || customer === undefined}>{busy ? t("estimate.sending") : t("estimate.send")}</button>
            </form>
          ) : null}
        </section>
      ) : null}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <PublicShell>{children}</PublicShell>;
}
