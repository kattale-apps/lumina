"use client";

import { PasswordInput } from "@/components/PasswordInput";
import { RememberLogin } from "@/components/RememberLogin";
import { useSavedLogin } from "@/lib/savedLogin";
import Link from "next/link";
import { AuthHome } from "@/components/AuthHome";
import { DraftNotice, LanguagePicker, Rich, useT } from "@/lib/i18n";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useStaffRole } from "@/components/StaffFrame";
import { ConvexError } from "convex/values";
import { api } from "../../../convex/_generated/api";
import { STILL_SIGNING_IN } from "../../../convex/lib/signup";

/** Where to go after signing up: only paths on this site, defaulting to the shop. */
function nextPath() {
  try {
    const next = new URLSearchParams(window.location.search).get("next");
    return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  } catch {
    return "/";
  }
}

function SignUpForm() {
  const t = useT();
  const { signIn } = useAuthActions();
  const register = useMutation(api.shop.registerCustomer);
  const router = useRouter();
  const [form, setForm] = useState({ name: "", phone: "", email: "", password: "" });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(false);
  const fallback = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const login = useSavedLogin();

  // If the page is left normally, the hard-navigation fallback must not fire afterwards.
  useEffect(() => () => clearTimeout(fallback.current), []);

  /**
   * Attaches the customer details to the account just created. Waits for the new login to be
   * the one in use (the server checks the email) instead of waiting for a sign-in state change,
   * which never comes when the phone was still signed in as someone else.
   */
  async function attachDetails(email: string) {
    for (let attempt = 0; ; attempt++) {
      try {
        await register({ name: form.name.trim(), phone: form.phone.trim(), email });
        return;
      } catch (e) {
        const text = e instanceof ConvexError && typeof e.data === "string" ? e.data : "";
        if (text !== STILL_SIGNING_IN || attempt >= 12) throw e;
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setBusy(true);
    const email = form.email.trim().toLowerCase();
    try {
      const data = new FormData();
      data.set("email", email);
      data.set("password", form.password);
      data.set("name", form.name.trim());
      data.set("flow", "signUp");
      await signIn("password", data);
    } catch {
      setMessage(t("signup.failed"));
      setBusy(false);
      return;
    }
    // The account exists from here on. Whatever happens next, the shop can finish the details.
    setCreated(true);
    try {
      await attachDetails(email);
      await login.afterSuccess({ email, password: form.password }).catch(() => undefined);
    } catch (e) {
      setMessage(e instanceof ConvexError && typeof e.data === "string" && e.data !== STILL_SIGNING_IN ? e.data : t("signup.finishFailed"));
      setBusy(false);
      return;
    }
    const next = nextPath();
    router.replace(next);
    // If the in-app navigation does not happen, load the page directly.
    fallback.current = setTimeout(() => window.location.assign(next), 3000);
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <label htmlFor="su-name">{t("signup.name")}</label>
      <input id="su-name" required maxLength={100} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      <label htmlFor="su-phone">{t("signup.phone")}</label>
      <input id="su-phone" required type="tel" maxLength={20} autoComplete="tel" placeholder="+256 700 000000" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
      <label htmlFor="su-email">{t("auth.email")}</label>
      <input id="su-email" required type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      <label htmlFor="su-password">{t("signup.passwordRule")}</label>
      <PasswordInput id="su-password" autoComplete="new-password" value={form.password} onChange={(password) => setForm({ ...form, password })} />
      {login.supported ? <RememberLogin checked={login.remember} onChange={login.setRemember} /> : null}
      {message ? <p className="auth-message" role="alert">{message}</p> : null}
      {created && message ? (
        <p className="auth-note"><Link className="button" href={nextPath()}>{t("shop.continue")}</Link></p>
      ) : null}
      <button type="submit" disabled={busy}>{busy ? t("common.pleaseWait") : t("signup.submit")}</button>
      <p className="auth-note">
        <Rich text={t("signup.haveAccount")} link={(label) => <Link href="/sign-in"><u>{label}</u></Link>} />
      </p>
    </form>
  );
}

export default function SignUpPage() {
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) {
    return <SignUpUnavailable />;
  }
  return <SignUpScreen />;
}

function SignUpUnavailable() {
  const t = useT();
  {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <h1>{t("signup.unavailable")}</h1>
          <p>{t("common.tryLater")}</p>
        </section>
      </main>
    );
  }
}

/**
 * The last step for someone whose account was just made from the sign-in form: their name and
 * phone, saved as their customer details. Then on to where they were going.
 */
function FinishSignUp() {
  const t = useT();
  const register = useMutation(api.shop.registerCustomer);
  const router = useRouter();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setBusy(true);
    for (let attempt = 0; ; attempt++) {
      try {
        await register({ name: name.trim(), phone: phone.trim() });
        break;
      } catch (e) {
        const text = e instanceof ConvexError && typeof e.data === "string" ? e.data : "";
        if (text === STILL_SIGNING_IN && attempt < 12) {
          await new Promise((resolve) => setTimeout(resolve, 600));
          continue;
        }
        setMessage(text && text !== STILL_SIGNING_IN ? text : t("signup.finishFailed"));
        setBusy(false);
        return;
      }
    }
    router.replace(nextPath());
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <label htmlFor="fs-name">{t("signup.name")}</label>
      <input id="fs-name" required maxLength={100} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
      <label htmlFor="fs-phone">{t("signup.phone")}</label>
      <input id="fs-phone" required type="tel" maxLength={20} autoComplete="tel" placeholder="+256 700 000000" value={phone} onChange={(e) => setPhone(e.target.value)} />
      {message ? <p className="auth-message" role="alert">{message}</p> : null}
      <button type="submit" disabled={busy}>{busy ? t("common.pleaseWait") : t("shop.continue")}</button>
    </form>
  );
}

function SignUpScreen() {
  const t = useT();
  const status = useQuery(api.access.signUpStatus, {});
  const { isAuthenticated } = useConvexAuth();
  const account = useQuery(api.shop.myAccount, isAuthenticated ? {} : "skip");
  const staffRole = useStaffRole();
  const router = useRouter();
  // Arriving from the sign-in form with a brand-new account (?complete=1).
  const [completing, setCompleting] = useState(false);
  useEffect(() => {
    try {
      setCompleting(new URLSearchParams(window.location.search).get("complete") === "1");
    } catch {
      setCompleting(false);
    }
  }, []);
  const signedInNoDetails = completing && isAuthenticated && staffRole === null && account?.signedIn === true && account.account === null;
  // Signed in already: staff go to their workspace, customers with their details to where they were going.
  useEffect(() => {
    if (!isAuthenticated) return;
    if (staffRole) router.replace("/dashboard");
    else if (staffRole === null && account?.signedIn && account.account) router.replace(nextPath());
  }, [isAuthenticated, staffRole, account, router]);
  if (signedInNoDetails) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <div className="auth-top">
            <AuthHome />
            <LanguagePicker />
          </div>
          <DraftNotice />
          <p className="eyebrow">{t("auth.customers")}</p>
          <h1>{t("signup.completeTitle")}</h1>
          <p>{t("signup.completeHint")}</p>
          <FinishSignUp />
        </section>
      </main>
    );
  }
  // For now accounts are for invited staff only: customers use everything without one.
  if (status && !status.publicSignUpOpen) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <div className="auth-top">
            <AuthHome />
            <LanguagePicker />
          </div>
          <DraftNotice />
          <h1>{t("signup.closedTitle")}</h1>
          <p>{t("signup.closedText")}</p>
          <div className="hero-actions">
            <Link className="button" href="/estimate">{t("home.newTitle")}</Link>
            <Link className="button button-secondary" href="/request-item">{t("home.itemTitle")}</Link>
          </div>
          <p className="hint">
            <Rich text={t("signup.closedStaff")} link={(label) => <Link href="/sign-in"><u>{label}</u></Link>} />
          </p>
        </section>
      </main>
    );
  }
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="auth-top">
          <AuthHome />
          <LanguagePicker />
        </div>
        <DraftNotice />
        <p className="eyebrow">{t("auth.customers")}</p>
        <h1>{t("signup.title")}</h1>
        <p>{t("signup.intro")}</p>
        <SignUpForm />
      </section>
    </main>
  );
}
