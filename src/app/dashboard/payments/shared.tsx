"use client";

import { useState } from "react";
import { CATEGORY_COLORS, categoryStyle } from "@/lib/paymentCategoryColors";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { errorMessage } from "../workspace";

export type Admin = FunctionReturnType<typeof api.payments.adminOptions>;
export type OptionRow = Admin["options"][number];
export type Category = OptionRow["category"];
export type PlanRow = FunctionReturnType<typeof api.payments.adminPlans>[number];

/**
 * The five checkout buttons, each with its own colour and number, used on every Payments screen so a
 * category is recognisable at a glance (the list, the overview tiles, the option page).
 */
export const CATEGORY_LOOK: Record<Category, { n: number; color: string; tint: string; about: string }> = {
  full: { ...CATEGORY_COLORS.full, about: "The buyer pays the whole order in one payment." },
  instalments: { ...CATEGORY_COLORS.instalments, about: "The buyer applies to a financier and pays over time from their wallet." },
  payg: { ...CATEGORY_COLORS.payg, about: "A provider pays for the order; the buyer repays as they use it." },
  wallet: { ...CATEGORY_COLORS.wallet, about: "The buyer saves toward the order: Save in app, or with a financier such as a SACCO." },
  kattale: { ...CATEGORY_COLORS.kattale, about: "Pay in full plus a contribution to the Solar Switch App Academy." }
};

export { categoryStyle };

export const STATUS_LABEL: Record<PlanRow["status"], string> = {
  awaiting_payment: "Awaiting payment",
  awaiting_decision: "Awaiting financier",
  approved: "Approved",
  declined: "Declined",
  paid: "Paid",
  failed: "Failed",
  cancelled: "Cancelled"
};

export const money = (minor: number, currency: string, exponent: number) =>
  `${currency} ${(minor / 10 ** exponent).toLocaleString("en-US", { maximumFractionDigits: exponent })}`;

/** An application option's fee in words: "2% + UGX 20,000", or "not set". */
export function feeText(o: Pick<OptionRow, "applicationFeePercent" | "applicationFeeFixedMinor">, currency: string, exponent: number) {
  const parts = [];
  if (o.applicationFeePercent) parts.push(`${o.applicationFeePercent}%`);
  if (o.applicationFeeFixedMinor) parts.push(money(o.applicationFeeFixedMinor, currency, exponent));
  return parts.length ? parts.join(" + ") : "not set";
}

/** Where an option stands at checkout, in words. */
export function optionState(o: Pick<OptionRow, "live" | "enabled" | "comingSoon">) {
  if (o.live) return { key: "live", label: "On at checkout" } as const;
  if (o.enabled) return { key: "blocked", label: "Switched on, but hidden at checkout" } as const;
  if (o.comingSoon) return { key: "soon", label: "Coming soon at checkout" } as const;
  return { key: "off", label: "Off, not shown" } as const;
}

/** The on/off switch of one payment option, with the reason when it cannot be switched on. */
export function OptionSwitch({ tenantId, option, onError }: { tenantId: Id<"tenants">; option: Pick<OptionRow, "_id" | "enabled" | "name">; onError?: (message: string) => void }) {
  const setEnabled = useMutation(api.payments.setOptionEnabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function flip() {
    setBusy(true);
    setError("");
    onError?.("");
    try {
      await setEnabled({ tenantId, optionId: option._id, enabled: !option.enabled });
    } catch (e) {
      const message = errorMessage(e);
      if (onError) onError(message);
      else setError(message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="pay-switch-wrap">
      <button
        type="button"
        role="switch"
        aria-checked={option.enabled}
        aria-label={`${option.name}: ${option.enabled ? "switched on, switch off" : "switched off, switch on"}`}
        className={option.enabled ? "pay-switch pay-switch-on" : "pay-switch"}
        disabled={busy}
        onClick={flip}
      >
        <span className="pay-switch-track" aria-hidden="true"><span className="pay-switch-knob" /></span>
        <span className="pay-switch-text">{busy ? "…" : option.enabled ? "On" : "Off"}</span>
      </button>
      {error ? <span className="auth-message pay-switch-error" role="alert">{error}</span> : null}
    </span>
  );
}
