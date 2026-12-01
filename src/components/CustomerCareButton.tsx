"use client";

import { usePathname } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useStaffRole } from "@/components/StaffFrame";
import { useT } from "@/lib/i18n";

/**
 * "Customer care" WhatsApp button floating at the bottom left of the home page and the other
 * public and customer pages. The number is the customer care WhatsApp from Settings (or the
 * requests number when none is set). Not shown in the staff workspace or to staff.
 */
export function CustomerCareButton() {
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) return null;
  return <CareButton />;
}

function CareButton() {
  const t = useT();
  const path = usePathname();
  const staffRole = useStaffRole();
  const care = useQuery(api.estimator.customerCare, {});
  if (!care || staffRole !== null || path?.startsWith("/dashboard")) return null;
  const text = t("care.message", { company: care.companyName });
  return (
    <a
      className="care-float"
      href={`https://wa.me/${care.whatsapp}?text=${encodeURIComponent(text)}`}
      target="_blank"
      rel="noreferrer"
      aria-label={t("care.aria", { company: care.companyName })}
    >
      <span className="care-float-icon" aria-hidden="true">💬</span>
      <span className="care-float-label">{t("care.label")}</span>
    </a>
  );
}
