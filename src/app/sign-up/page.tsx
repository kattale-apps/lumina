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
import { normaliseLoginId, type LoginId } from "../../../convex/lib/identifier";
import { CodeStep, serverMessage } from "@/components/CodeStep";
import { forgetReferral, pendingReferral, rememberReferral } from "@/lib/referral";
import { clearPendingCode, readPendingCode } from "@/lib/pendingCode";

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
  const [form, setForm] = useState({ name: "", login: "", password: "" });
  // The referral code from the sign-up link they came through, if any (src/lib/referral.ts). It is
  // used without being shown; someone with only a code can type it after "I have a referral code".
  const [linkRef, setLinkRef] = useState<string | undefined>(undefined);
  const [typedRef, setTypedRef] = useState<string | null>(null);
  useEffect(() => setLinkRef(pendingReferral()), []);
  const typedCode = typedRef?.trim() ?? "";
  const typedValid = useQuery(api.referrals.lookup, /^[A-Z]{1,3}\d{3,6}$/.test(typedCode.toUpperCase().replace(/[\s-]/g, "")) ? { code: typedCode } : "skip");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(false);
  // Set once the code is on its way: the second step, typing it in.
  const [codeFor, setCodeFor] = useState<LoginId | null>(null);
  // Set when the code screen was brought back after leaving to read the code: when it was sent.
  const [restoredAt, setRestoredAt] = useState<number | undefined>(undefined);
  const fallback = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const login = useSavedLogin();
  const status = useQuery(api.access.signUpStatus, {});
  // Until SMS codes are set up, accounts are made with an email address.
  const phoneAllowed = status?.phoneSignUp !== false;

  // Back from reading the code in the inbox (within its 10 minutes): straight to the code screen.
  // The password is not kept; the code alone finishes the sign-up.
  useEffect(() => {
    const pending = readPendingCode();
    if (pending?.page !== "sign-up") return;
    setForm((f) => ({ ...f, name: pending.name ?? f.name, login: pending.login.value }));
    if (pending.ref) setTypedRef(pending.ref);
    setRestoredAt(pending.sentAt);
    setCodeFor(pending.login);
  }, []);

  // If the page is left normally, the hard-navigation fallback must not fire afterwards.
  useEffect(() => () => clearTimeout(fallback.current), []);

  /**
   * Attaches the customer details to the account just created. Waits for the new login to be
   * the one in use (the server checks the email or number) instead of waiting for a sign-in state
   * change, which never comes when the phone was still signed in as someone else.
   */
  async function attachDetails(id: LoginId) {
    // Signing up with a phone number: that is the number we call about orders. Signing up with an
    // email: the phone is asked for with the first order or request (convex/lib/requester.ts).
    const phone = id.kind === "phone" ? id.value : undefined;
    for (let attempt = 0; ; attempt++) {
      try {
        await register({ name: form.name.trim(), phone, email: id.value, ref: typedCode || linkRef });
        forgetReferral();
        return;
      } catch (e) {
        const text = e instanceof ConvexError && typeof e.data === "string" ? e.data : "";
        // Just after the code, the new sign-in can take a few seconds to reach the server.
        if (text !== STILL_SIGNING_IN || attempt >= 20) throw e;
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
    }
  }

  /** Signs in with the password. For an account not yet confirmed this sends a new code instead. */
  async function passwordSignIn(id: LoginId) {
    return await signIn("password", { email: id.value, password: form.password, flow: "signIn" });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const id = normaliseLoginId(form.login);
    if (!id) {
      setMessage(t("auth.badLogin"));
      return;
    }
    if (id.kind === "phone" && !phoneAllowed) {
      setMessage(t("signup.phoneLater"));
      return;
    }
    setBusy(true);
    let result: { signingIn: boolean };
    try {
      result = await signIn("password", { email: id.value, password: form.password, name: form.name.trim(), flow: "signUp" });
    } catch (e) {
      // Already started (the code did not arrive, or the page was reloaded): the same details send
      // a new code. Someone who already has a confirmed account is simply signed in.
      try {
        result = await passwordSignIn(id);
      } catch {
        setMessage(serverMessage(e) ?? t("signup.failedLogin"));
        setBusy(false);
        return;
      }
    }
    if (result.signingIn) {
      await finish(id);
      return;
    }
    setRestoredAt(undefined);
    setCodeFor(id);
    setBusy(false);
  }

  /** The code was right (or the account was already confirmed): save the details and move on. */
  async function finish(id: LoginId) {
    // The account exists from here on. Whatever happens next, the shop can finish the details.
    setCreated(true);
    setCodeFor(null);
    setBusy(true);
    try {
      await attachDetails(id);
      if (form.password) await login.afterSuccess({ email: id.value, password: form.password }).catch(() => undefined);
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

  if (codeFor) {
    const id = codeFor;
    return (
      <CodeStep
        login={id}
        onVerify={async (code) => {
          const result = await signIn("password", { email: id.value, code, flow: "email-verification" });
          if (result.signingIn) await finish(id);
          return result.signingIn;
        }}
        onResend={async () => {
          // Brought back after leaving: a new code needs the password, which is not kept.
          if (!form.password) {
            clearPendingCode();
            setCodeFor(null);
            setMessage(t("otp.passwordAgain"));
            return false;
          }
          const result = await passwordSignIn(id);
          if (result.signingIn) await finish(id);
        }}
        onChange={() => { setCodeFor(null); setMessage(""); }}
        remember={{ page: "sign-up", name: form.name.trim() || undefined, ref: typedCode || undefined, next: nextPath() }}
        sentAt={restoredAt}
      />
    );
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <label htmlFor="su-name">{t("signup.name")}</label>
      <input id="su-name" required maxLength={100} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      <label htmlFor="su-login">{phoneAllowed ? t("signup.login") : t("auth.email")}</label>
      <input
        id="su-login"
        required
        type="text"
        inputMode="email"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        maxLength={120}
        placeholder={phoneAllowed ? "name@mail.com / 0772 123456" : "name@mail.com"}
        value={form.login}
        onChange={(e) => setForm({ ...form, login: e.target.value })}
      />
      <p className="hint">{t("signup.loginHint")}</p>
      <p className="hint"><Rich text={t("signup.privacy")} link={(label) => <Link href="/privacy">{label}</Link>} /></p>
      <label htmlFor="su-password">{t("signup.passwordRule")}</label>
      <PasswordInput id="su-password" autoComplete="new-password" value={form.password} onChange={(password) => setForm({ ...form, password })} />
      {/* Came through a link: its code is used as it is. Otherwise a code can be typed, if they have one. */}
      {linkRef ? null : typedRef === null ? (
        <button type="button" className="link-button" onClick={() => setTypedRef("")}>{t("signup.referralButton")}</button>
      ) : (
        <>
          <label htmlFor="su-ref">{t("signup.referral")} <span className="muted">({t("common.optional")})</span></label>
          <input
            id="su-ref"
            type="text"
            autoCapitalize="characters"
            autoCorrect="off"
            autoComplete="off"
            maxLength={10}
            placeholder="GN482"
            value={typedRef}
            onChange={(e) => setTypedRef(e.target.value)}
          />
          {typedValid ? <p className="hint">{t("signup.referralFound")}</p> : null}
          {typedValid === null ? <p className="hint">{t("signup.referralUnknown")}</p> : null}
        </>
      )}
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
        await register({ name: name.trim(), phone: phone.trim(), ref: pendingReferral() });
        forgetReferral();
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
  // A referral link (?ref=…): remembered for 60 days, even if they go on to sign in or shop first.
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("ref")?.trim();
    if (ref) rememberReferral(ref);
  }, []);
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
