"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n";

/** The companies developing Solar Switch, their address and the copyright year. Not translated. */
export const OWNERS = "KATTALE GROUP and BAAKTECH UG";
export const ADDRESS = ["Aryan Hostel, Nkinzi Road", "Wandegeya, Kampala", "Uganda"];
export const COPYRIGHT_YEAR = 2026;

/** Footer of the public pages: the About us link and the copyright line. */
export function SiteFooter({ showAbout = true }: { showAbout?: boolean }) {
  const t = useT();
  return (
    <footer className="site-footer">
      {showAbout ? <Link href="/about">{t("footer.about")}</Link> : null}
      <p>
        © {COPYRIGHT_YEAR} {OWNERS}. {t("footer.rights")}
      </p>
    </footer>
  );
}
