"use client";

import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { Rich, useT } from "@/lib/i18n";

type Result = FunctionReturnType<typeof api.estimator.recommend>;
type Option = Result["options"][number];

function money(minor: number, exponent: number, currency: string) {
  return `${currency} ${(minor / 10 ** exponent).toLocaleString("en-US", { maximumFractionDigits: exponent })}`;
}

const part = (o: Option, role: Option["components"][number]["role"]) => o.components.find((c) => c.role === role);

/**
 * Why the hybrid with daytime bypass is recommended: the customer's own hybrid system beside the
 * charge controller (MPPT) system that does the same job, with the reasons and the price gap.
 */
export function WhyHybrid({ result }: { result: Result }) {
  const t = useT();
  const hybrid = result.options.find((o) => o.recommended);
  if (!hybrid) return null;
  const mppt = result.options.find((o) => o.key === "mppt_system");
  const priced = (o: Option | undefined) => (o && o.partsPriceComplete && o.partsPriceMinor !== null ? o.partsPriceMinor : null);
  const hybridPrice = priced(hybrid);
  const mpptPrice = priced(mppt);
  const saving = hybridPrice !== null && mpptPrice !== null && mpptPrice > hybridPrice ? mpptPrice - hybridPrice : null;
  const amount = (o: Option) => (priced(o) !== null ? money(priced(o)!, result.exponent, result.currency) : t("estimate.whyNotPriced"));
  const panels = (o: Option) => {
    const p = part(o, "Solar panels");
    return p ? `${p.quantity} × ${p.detail ?? ""}${o.arrayKw !== null ? ` (${o.arrayKw} kW)` : ""}` : "—";
  };
  const inverter = (o: Option) => part(o, "Inverter")?.detail ?? "—";
  const refill = (o: Option) => (o.chargeHours !== null ? t("estimate.refillHours", { hours: o.chargeHours }) : "—");
  const controller = (o: Option) => {
    const c = part(o, "Charge controller");
    return c ? `${c.quantity} × ${c.detail ?? ""}` : t("estimate.whyControllerBuiltIn");
  };

  return (
    <section className="why-hybrid" aria-labelledby="why-hybrid-title">
      <h3 id="why-hybrid-title">{t("estimate.whyTitle")}</h3>
      <p><Rich text={t("estimate.whyIntro", { kwh: result.summary.dailyKwh })} /></p>
      {mppt ? (
        <div className="table-scroll">
          <table className="estimate-table why-table">
            <thead>
              <tr>
                <th scope="col"><span className="visually-hidden">{t("estimate.whyTitle")}</span></th>
                <th scope="col" className="why-best">{t("estimate.whyColumnHybrid")}</th>
                <th scope="col">{t("estimate.whyColumnMppt")}</th>
              </tr>
            </thead>
            <tbody>
              <tr><th scope="row">{t("estimate.whyRowDaytime")}</th><td className="why-best">{t("estimate.whyDaytimeHybrid")}</td><td>{t("estimate.whyDaytimeMppt")}</td></tr>
              <tr><th scope="row">{t("estimate.whyRowBattery")}</th><td className="why-best">{hybrid.batteryKwh ?? "—"} kWh</td><td>{mppt.batteryKwh ?? "—"} kWh</td></tr>
              <tr><th scope="row">{t("estimate.whyRowRefill")}</th><td className="why-best">{refill(hybrid)}</td><td>{refill(mppt)}</td></tr>
              <tr><th scope="row">{t("estimate.whyRowPanels")}</th><td className="why-best">{panels(hybrid)}</td><td>{panels(mppt)}</td></tr>
              <tr><th scope="row">{t("estimate.whyRowInverter")}</th><td className="why-best">{inverter(hybrid)}</td><td>{inverter(mppt)}</td></tr>
              <tr><th scope="row">{t("estimate.whyRowController")}</th><td className="why-best">{controller(hybrid)}</td><td>{controller(mppt)}</td></tr>
              <tr><th scope="row">{t("estimate.whyRowLife")}</th><td className="why-best">{t("estimate.whyLifeHybrid")}</td><td>{t("estimate.whyLifeMppt")}</td></tr>
              <tr><th scope="row">{t("estimate.whyRowBackup")}</th><td className="why-best">{t("estimate.whyBackupHybrid")}</td><td>{t("estimate.whyBackupMppt")}</td></tr>
              <tr className="why-price"><th scope="row">{t("estimate.whyRowPrice")}</th><td className="why-best"><strong>{amount(hybrid)}</strong></td><td><strong>{amount(mppt)}</strong></td></tr>
            </tbody>
          </table>
        </div>
      ) : null}
      {saving !== null ? (
        <p className="why-saving">
          <Rich text={t("estimate.whySaving", { amount: money(saving, result.exponent, result.currency), percent: Math.round((saving / mpptPrice!) * 100) })} />
        </p>
      ) : null}
      <ul className="why-reasons">
        <li><Rich text={t("estimate.whyReason1")} /></li>
        <li><Rich text={t("estimate.whyReason2")} /></li>
        <li><Rich text={t("estimate.whyReason3")} /></li>
      </ul>
      <p className="why-tip"><Rich text={t("estimate.whyTip")} /></p>
      <p className="hint"><Rich text={t("estimate.whyBigger")} /></p>
    </section>
  );
}
