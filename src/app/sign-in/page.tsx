"use client";

import { PasswordInput } from "@/components/PasswordInput";
import { RememberLogin } from "@/components/RememberLogin";
import { useSavedLogin, type SavedLogin } from "@/lib/savedLogin";
import Link from "next/link";
import { AuthHome } from "@/components/AuthHome";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useAuthActions } from "@convex-dev/auth/react";
import { useConvex, useConvexAuth, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { DraftNotice, LanguagePicker, Rich, useT } from "@/lib/i18n";
import { CodeStep, serverMessage } from "@/components/CodeStep";
import { takeContinue } from "@/lib/continueAfterSignIn";
import { clearPendingCode, readPendingCode } from "@/lib/pendingCode";
import { normaliseLoginId, type LoginId } from "../../../convex/lib/identifier";

function SignInForm() {
  const t = useT();
  const { signIn } = useAuthActions();
  const { isAuthenticated } = useConvexAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const signUp = useQuery(api.access.signUpStatus, {});
  const convex = useConvex();
  const [message, setMessage] = useState("");
  // Why the last sign-in failed: no account with that email or number, or a wrong password.
  const [problem, setProblem] = useState<"noAccount" | "wrongPassword" | null>(null);
  const [busy, setBusy] = useState(false);
  const login = useSavedLogin();
  // With a saved login the form starts folded away behind a one-tap button.
  const [useOther, setUseOther] = useState(false);
  const showSaved = login.saved && !useOther && mode === "signIn";

  // Covers both a successful sign-in and arriving here already signed in.
  useEffect(() => {
    // Back to where a page sent them to sign up (the shop basket, a check), otherwise their home.
    if (isAuthenticated) router.replace(takeContinue() ?? "/dashboard");
  }, [isAuthenticated, router]);

  // "Forgot password": set to the email or number to start the reset with.
  const [forgot, setForgot] = useState<string | null>(null);

  // Set when the account still has to be confirmed with a code sent to its email or phone.
  const [codeFor, setCodeFor] = useState<{ id: LoginId; details: SavedLogin } | null>(null);
  // Set when a code screen was brought back after leaving to read the code: when it was sent.
  const [restoredAt, setRestoredAt] = useState<number | undefined>(undefined);
  const [resumeReset, setResumeReset] = useState<{ id: LoginId; sentAt: number } | undefined>(undefined);

  // Back from reading the code in the inbox (within its 10 minutes): straight to the code screen.
  // The password is not kept; the code alone confirms the account or resets the password.
  useEffect(() => {
    const pending = readPendingCode();
    if (pending?.page === "sign-in") {
      setRestoredAt(pending.sentAt);
      setCodeFor({ id: pending.login, details: { email: pending.login.value, password: "" } });
    } else if (pending?.page === "reset") {
      setResumeReset({ id: pending.login, sentAt: pending.sentAt });
      setForgot(pending.login.value);
    }
  }, []);

  /** Signs in (or up). True when signed in; false when a code was sent to confirm the account first. */
  async function attempt(details: SavedLogin, flow: "signIn" | "signUp") {
    const formData = new FormData();
    formData.set("email", details.email);
    formData.set("password", details.password);
    formData.set("flow", flow);
    return (await signIn("password", formData)).signingIn;
  }

  /** Signed in, or on to the code step. */
  async function afterAttempt(signedIn: boolean, details: SavedLogin) {
    if (signedIn) {
      await login.afterSuccess(details);
      // Stay on "Please wait…" until the redirect to the workspace happens.
      return;
    }
    setRestoredAt(undefined);
    setCodeFor({ id: normaliseLoginId(details.email)!, details });
    setBusy(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setProblem(null);
    const id = normaliseLoginId(email);
    if (!id) {
      setMessage(t("auth.badLogin"));
      return;
    }
    setBusy(true);
    const details = { email: id.value, password };
    try {
      await afterAttempt(await attempt(details, mode), details);
    } catch (e) {
      if (mode === "signIn") {
        // Decided 2026-12-06 (replacing 2026-12-02's "create the account from the sign-in form"):
        // no account for this email or number blocks entry and points to sign-up; an account
        // that exists means the password was wrong, so offer a reset by code.
        const exists = await convex.query(api.access.loginExists, { login: id.value }).catch(() => null);
        if (exists === false) setProblem("noAccount");
        else if (serverMessage(e)) setMessage(serverMessage(e)!);
        else setProblem("wrongPassword");
      } else {
        // A new account for an email nobody invited is refused by the server.
        const refused = /for staff only/i.test(String((e as { data?: unknown })?.data ?? (e as Error)?.message ?? ""));
        setMessage(refused ? t("auth.notInvited") : serverMessage(e) ?? t("auth.registerFailed"));
      }
      setBusy(false);
    }
  }

  async function signInSaved() {
    if (!login.saved) return;
    setMessage("");
    setBusy(true);
    const saved = login.saved;
    try {
      const signedIn = await attempt(saved, "signIn");
      if (!signedIn && normaliseLoginId(saved.email)) {
        setRestoredAt(undefined);
        setCodeFor({ id: normaliseLoginId(saved.email)!, details: saved });
        setBusy(false);
      }
    } catch {
      // Most likely the password was changed: fall back to the form with the email filled in.
      await login.forget();
      setEmail(saved.email);
      setPassword("");
      setUseOther(true);
      setMessage(t("auth.savedFailed"));
      setBusy(false);
    }
  }

  if (codeFor) {
    const { id, details } = codeFor;
    return (
      <CodeStep
        login={id}
        onVerify={async (code) => {
          const result = await signIn("password", { email: id.value, code, flow: "email-verification" });
          if (result.signingIn && details.password) await login.afterSuccess(details);
          return result.signingIn;
        }}
        onResend={async () => {
          // Brought back after leaving: a new code needs the password, which is not kept.
          if (!details.password) {
            clearPendingCode();
            setCodeFor(null);
            setEmail(details.email);
            setMessage(t("otp.passwordAgain"));
            return false;
          }
          if (await attempt(details, "signIn")) await login.afterSuccess(details);
        }}
        onChange={() => { setCodeFor(null); setMessage(""); setEmail(details.email); }}
        remember={{ page: "sign-in" }}
        sentAt={restoredAt}
      />
    );
  }

  if (forgot !== null) {
    return (
      <ForgotPassword
        startWith={forgot}
        resume={resumeReset}
        onBack={() => { setForgot(null); setResumeReset(undefined); setMessage(""); }}
        onSignedIn={async (details) => {
          await login.afterSuccess(details).catch(() => undefined);
          // The workspace redirect happens once the new session is in use.
        }}
      />
    );
  }

  if (!login.loaded && login.supported) return null;

  if (showSaved && login.saved) {
    return (
      <div className="auth-form">
        <div className="saved-login">
          <span className="saved-login-label">{t("auth.savedOnPhone")}</span>
          <strong>{login.saved.email}</strong>
        </div>
        {message ? <p className="auth-message" role="alert">{message}</p> : null}
        <button type="submit" disabled={busy} onClick={signInSaved}>
          {busy ? t("common.pleaseWait") : t("common.signIn")}
        </button>
        <button className="auth-mode" type="button" onClick={() => setUseOther(true)}>
          {t("auth.useOther")}
        </button>
        <button className="auth-mode auth-mode-quiet" type="button" onClick={() => login.forget()}>
          {t("auth.forgetSaved")}
        </button>
        <button className="auth-mode auth-forgot" type="button" onClick={() => { setMessage(""); setForgot(login.saved!.email); }}>
          {t("reset.link")}
        </button>
      </div>
    );
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <label htmlFor="email">{t("auth.login")}</label>
      <input
        id="email"
        type="text"
        inputMode="email"
        autoCapitalize="none"
        autoCorrect="off"
        maxLength={120}
        autoComplete="username"
        required
        value={email}
        onChange={(event) => { setEmail(event.target.value); setProblem(null); }}
      />
      <label htmlFor="password">{t("auth.password")}</label>
      <PasswordInput
        id="password"
        autoComplete={mode === "signIn" ? "current-password" : "new-password"}
        value={password}
        onChange={(value) => { setPassword(value); setProblem(null); }}
      />
      {login.supported ? <RememberLogin checked={login.remember} onChange={login.setRemember} /> : null}
      {message ? <p className="auth-message" role="alert">{message}</p> : null}
      {problem === "noAccount" ? (
        <p className="auth-message" role="alert">
          {signUp?.publicSignUpOpen === false ? (
            t("auth.noAccountClosed")
          ) : (
            <Rich text={t("auth.noAccount")} link={(label) => <Link href="/sign-up"><u>{label}</u></Link>} />
          )}
        </p>
      ) : null}
      {problem === "wrongPassword" ? (
        <p className="auth-message" role="alert">
          <Rich
            text={t("auth.wrongPassword")}
            link={(label) => (
              <button type="button" className="auth-staff-link" onClick={() => { setProblem(null); setForgot(email.trim()); }}>
                {label}
              </button>
            )}
          />
        </p>
      ) : null}
      <button type="submit" disabled={busy}>
        {busy ? t("common.pleaseWait") : mode === "signIn" ? t("common.signIn") : t("auth.createAccount")}
      </button>
      {mode === "signIn" ? (
        <button className="auth-mode auth-forgot" type="button" onClick={() => { setMessage(""); setForgot(email.trim()); }}>
          {t("reset.link")}
        </button>
      ) : null}
      {mode === "signUp" ? (
        <>
          <button className="auth-mode" type="button" onClick={() => { setMode("signIn"); setMessage(""); }}>
            {t("auth.alreadyRegistered")}
          </button>
          <p className="auth-note">{t("auth.inviteOnly")}</p>
          <p className="auth-note">{t("auth.staffNote")}</p>
        </>
      ) : (
        <>
          {signUp?.publicSignUpOpen ? (
            <p className="auth-note auth-note-customer">
              <Rich text={t("auth.customerNote")} link={(label) => <Link href="/sign-up"><u>{label}</u></Link>} />
            </p>
          ) : null}
          {/* Staff joining for the first time: readable, but quiet, at the very bottom. */}
          <p className="auth-staff-join">
            <Rich
              text={t("auth.staffJoin")}
              link={(label) => (
                <button type="button" className="auth-staff-link" onClick={() => { setMode("signUp"); setMessage(""); }}>
                  {label}
                </button>
              )}
            />
          </p>
        </>
      )}
    </form>
  );
}

/**
 * Forgot password: a code goes to the email or phone number of the account, and with it the
 * person chooses a new password and is signed in. Customer care on WhatsApp stays as a fallback.
 */
function ForgotPassword({
  startWith,
  resume,
  onBack,
  onSignedIn
}: {
  startWith: string;
  /** A reset code screen brought back after leaving to read the code. */
  resume?: { id: LoginId; sentAt: number };
  onBack: () => void;
  onSignedIn: (details: SavedLogin) => Promise<void>;
}) {
  const t = useT();
  const { signIn } = useAuthActions();
  const care = useQuery(api.estimator.customerCare, {});
  const [typed, setTyped] = useState(startWith);
  const [sentTo, setSentTo] = useState<LoginId | null>(resume?.id ?? null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(id: LoginId) {
    await signIn("password", { email: id.value, flow: "reset" });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const id = normaliseLoginId(typed);
    if (!id) {
      setMessage(t("auth.badLogin"));
      return;
    }
    setBusy(true);
    try {
      await send(id);
      setSentTo(id);
    } catch (error) {
      // Our own messages (sending failed, too many codes) are shown as they are; otherwise there
      // is no account for this email or number.
      setMessage(serverMessage(error) ?? t("reset.notFound"));
    } finally {
      setBusy(false);
    }
  }

  if (sentTo) {
    const id = sentTo;
    return (
      <CodeStep
        login={id}
        askNewPassword
        onVerify={async (code, newPassword) => {
          const result = await signIn("password", { email: id.value, code, newPassword, flow: "reset-verification" });
          if (result.signingIn) await onSignedIn({ email: id.value, password: newPassword });
          return result.signingIn;
        }}
        onResend={() => send(id)}
        onChange={() => { setSentTo(null); setMessage(""); }}
        remember={{ page: "reset" }}
        sentAt={id === resume?.id ? resume.sentAt : undefined}
      />
    );
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <h2 className="auth-subtitle">{t("reset.title")}</h2>
      <p className="auth-note">{t("reset.intro")}</p>
      <label htmlFor="reset-login">{t("auth.login")}</label>
      <input
        id="reset-login"
        type="text"
        inputMode="email"
        autoCapitalize="none"
        autoCorrect="off"
        maxLength={120}
        autoComplete="username"
        required
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      {message ? <p className="auth-message" role="alert">{message}</p> : null}
      <button type="submit" disabled={busy}>{busy ? t("common.pleaseWait") : t("reset.send")}</button>
      <button className="auth-mode" type="button" disabled={busy} onClick={onBack}>{t("reset.back")}</button>
      {care ? (
        <a
          className="auth-mode auth-mode-quiet"
          href={`https://wa.me/${care.whatsapp}?text=${encodeURIComponent(t("auth.forgotMessageLogin", { login: typed.trim() || "-" }))}`}
          target="_blank"
          rel="noreferrer"
        >
          {t("reset.askCare")}
        </a>
      ) : null}
    </form>
  );
}

export default function SignInPage() {
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) {
    return <SignInUnavailable />;
  }
  return <SignInScreen />;
}

function SignInUnavailable() {
  const t = useT();
  {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <p className="eyebrow">{t("auth.workspace")}</p>
          <h1>{t("auth.notConfigured")}</h1>
          <p>{t("auth.notConfiguredHint")}</p>
        </section>
      </main>
    );
  }
}

function SignInScreen() {
  const t = useT();
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="auth-top">
          <AuthHome />
          <LanguagePicker />
        </div>
        <DraftNotice />
        <p className="eyebrow">{t("auth.workspace")}</p>
        <h1>{t("auth.welcome")}</h1>
        <p>{t("auth.welcomeHint")}</p>
        <SignInForm />
      </section>
    </main>
  );
}
