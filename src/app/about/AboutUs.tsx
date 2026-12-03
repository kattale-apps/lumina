"use client";

import Link from "next/link";
import { ADDRESS, OWNERS, SiteFooter } from "@/components/SiteFooter";
import { DraftNotice, LanguagePicker, useT } from "@/lib/i18n";

/** Public "About us" page: who develops Solar Switch and where to find them. */
export function AboutUs() {
  const t = useT();
  return (
    <div className="public-bg">
      <main className="shell landing">
        <header className="topbar">
          <Link className="brand" href="/" aria-label={t("common.brandHome")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="brand-logo" src="/icons/switchuplogo.png" alt="" width={38} height={38} />
            <span>SOLAR SWITCH</span>
          </Link>
          <div className="topbar-actions">
            <LanguagePicker />
          </div>
        </header>
        <DraftNotice />

        <section className="about-page">
          <h1>{t("about.title")}</h1>
          <p className="landing-copy">{t("about.intro")}</p>
          <p className="about-owners">{t("about.owners", { owners: OWNERS })}</p>
          <div className="about-address">
            <h2>{t("about.addressTitle")}</h2>
            <address>
              <strong>{OWNERS}</strong>
              {ADDRESS.map((line) => (
                <span key={line}>{line}</span>
              ))}
            </address>
          </div>
          <Link className="about-back" href="/">← {t("about.back")}</Link>
        </section>

        <SiteFooter showAbout={false} />
      </main>
    </div>
  );
}
