"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { setConsent, useConsent } from "@/lib/consent";
import { useT } from "@/lib/i18n";

/**
 * Asks once whether Solar Switch may record the pages and products this visitor looks at.
 * Shown until they choose; nothing is tracked before they accept. Not shown in the staff workspace.
 */
export function ConsentBanner() {
  const t = useT();
  const path = usePathname();
  const consent = useConsent();
  if (consent !== null || path?.startsWith("/dashboard")) return null;
  return (
    <section className="consent-banner" role="dialog" aria-live="polite" aria-label={t("consent.privacy")}>
      <p>
        {t("consent.text")} <Link href="/privacy">{t("consent.privacy")}</Link>
      </p>
      <div className="consent-actions">
        <button type="button" className="button button-small button-secondary" onClick={() => setConsent("declined")}>{t("consent.decline")}</button>
        <button type="button" className="button button-small" onClick={() => setConsent("accepted")}>{t("consent.accept")}</button>
      </div>
    </section>
  );
}
