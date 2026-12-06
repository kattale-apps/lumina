"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { AppDownload } from "@/components/AppDownload";
import { CustomerShell } from "@/components/CustomerShell";
import { SiteFooter } from "@/components/SiteFooter";
import { useStaffRole } from "@/components/StaffFrame";
import { DraftNotice, LanguagePicker, Rich, useT } from "@/lib/i18n";
import { rememberContinue, signUpHref } from "@/lib/continueAfterSignIn";
import { loadedAtHome, pendingCodeHref, readPendingCode } from "@/lib/pendingCode";

// Whether this page load has already looked for a code screen to go back to. Only a load that
// opens at the home page looks, once: someone who leaves the code screen for the home page on
// purpose is not sent back.
let pendingCodeChecked = false;

export default function HomePage() {
  // Without a backend there is no account to look up, so everyone gets the public page.
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) return <Landing />;
  return <AccountAwareHome />;
}

/**
 * Staff go to their workspace, even if they also have a customer account; a signed-in
 * customer gets their dashboard; everyone else the public landing page.
 */
function AccountAwareHome() {
  const router = useRouter();
  const me = useQuery(api.shop.myAccount, {});
  const staffRole = useStaffRole();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const status = useQuery(api.access.signUpStatus, {});
  useEffect(() => {
    if (staffRole) router.replace("/dashboard");
  }, [staffRole, router]);
  // Left the app to read a sign-up or reset code (the app reopens here): back to the code
  // screen while the code is still good.
  useEffect(() => {
    if (isLoading || pendingCodeChecked) return;
    pendingCodeChecked = true;
    if (isAuthenticated || !loadedAtHome()) return;
    const pending = readPendingCode();
    if (pending) router.replace(pendingCodeHref(pending));
  }, [isLoading, isAuthenticated, router]);
  if (staffRole || (me?.signedIn && staffRole === undefined)) return null;
  if (me?.signedIn && me.account) return <CustomerHome name={me.account.name} />;
  // Before signing in only the shop is open; the other tiles go through sign-up first.
  return <Landing signUpFirst={!isAuthenticated && status?.publicSignUpOpen === true} />;
}

function CustomerHome({ name }: { name: string }) {
  const t = useT();
  return (
    <CustomerShell signedIn>
      <section className="landing-hero customer-home">
        <h1>{t("home.welcome", { name: name.split(" ")[0] })}</h1>
        <p className="landing-copy">{t("home.welcomeIntro")}</p>
        <div className="landing-actions">
          <Link className="landing-choice landing-choice-new" href="/estimate">
            <span className="landing-choice-icon" aria-hidden="true">☀️</span>
            <span>
              <strong>{t("home.newTitle")}</strong>
              <small>{t("home.newHint")}</small>
            </span>
          </Link>
          <Link className="landing-choice landing-choice-existing" href="/estimate/upgrade">
            <span className="landing-choice-icon" aria-hidden="true">🔧</span>
            <span>
              <strong>{t("home.existingTitle")}</strong>
              <small>{t("home.existingHint")}</small>
            </span>
          </Link>
          <Link className="landing-choice landing-choice-budget" href="/estimate/budget">
            <span className="landing-choice-icon" aria-hidden="true">💰</span>
            <span>
              <strong>{t("home.budgetTitle")}</strong>
              <small>{t("home.budgetHint")}</small>
            </span>
          </Link>
          <Link className="landing-choice landing-choice-recs" href="/my-requests">
            <span className="landing-choice-icon" aria-hidden="true">📋</span>
            <span>
              <strong>{t("home.recsTitle")}</strong>
              <small>{t("home.recsHint")}</small>
            </span>
          </Link>
          <Link className="landing-choice landing-choice-item" href="/request-item">
            <span className="landing-choice-icon" aria-hidden="true">🔋</span>
            <span>
              <strong>{t("home.itemTitle")}</strong>
              <small>{t("home.itemHint")}</small>
            </span>
          </Link>
        </div>
      </section>
    </CustomerShell>
  );
}

/**
 * The public landing page. With signUpFirst (decided 2026-12-06), every tile but the shop takes a
 * signed-out visitor to create an account, then on to the tile's page.
 */
function Landing({ signUpFirst = false }: { signUpFirst?: boolean }) {
  const t = useT();
  const go = (path: string) => (signUpFirst ? signUpHref(path) : path);
  const remember = (path: string) => () => {
    if (signUpFirst) rememberContinue(path);
  };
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
            <Link className="button button-small" href="/sign-in">
              {t("common.signIn")}
            </Link>
          </div>
        </header>
        <DraftNotice />

        <section className="landing-hero">
          <h1>{t("home.title")}</h1>
          <p className="landing-copy">{t("home.intro")}</p>
          <div className="landing-actions">
            <Link className="landing-choice landing-choice-shop" href="/shop">
              <span className="landing-choice-icon" aria-hidden="true">🛒</span>
              <span><strong>{t("home.shopTitle")}</strong><small>{t("home.shopHint")}</small></span>
            </Link>
            <Link className="landing-choice landing-choice-new" href={go("/estimate")} onClick={remember("/estimate")}>
              <span className="landing-choice-icon" aria-hidden="true">☀️</span>
              <span>
                <strong>{t("home.newTitle")}</strong>
                <small>{t("home.newHint")}</small>
              </span>
            </Link>
            <Link className="landing-choice landing-choice-existing" href={go("/estimate/upgrade")} onClick={remember("/estimate/upgrade")}>
              <span className="landing-choice-icon" aria-hidden="true">🔧</span>
              <span>
                <strong>{t("home.existingTitle")}</strong>
                <small>{t("home.existingHint")}</small>
              </span>
            </Link>
            <Link className="landing-choice landing-choice-budget" href={go("/estimate/budget")} onClick={remember("/estimate/budget")}>
              <span className="landing-choice-icon" aria-hidden="true">💰</span>
              <span>
                <strong>{t("home.budgetTitle")}</strong>
                <small>{t("home.budgetHint")}</small>
              </span>
            </Link>
            <Link className="landing-choice landing-choice-item" href={go("/request-item")} onClick={remember("/request-item")}>
              <span className="landing-choice-icon" aria-hidden="true">🔋</span>
              <span>
                <strong>{t("home.itemTitle")}</strong>
                <small>{t("home.itemHint")}</small>
              </span>
            </Link>
          </div>
          <AppDownload />
        </section>
        <SiteFooter />
      </main>
    </div>
  );
}
