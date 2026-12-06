"use client";

import { ConvexError } from "convex/values";
import { useEffect, useState, type FormEvent } from "react";
import { Rich, useT } from "@/lib/i18n";
import { PasswordInput } from "@/components/PasswordInput";
import { OTP_LENGTH, displayLoginId, type LoginId } from "../../convex/lib/identifier";

const RESEND_SECONDS = 60;

/** A message from the server people can act on (e.g. "We could not send the code…"), if there is one. */
export function serverMessage(error: unknown) {
  return error instanceof ConvexError && typeof error.data === "string" ? error.data : null;
}

type Props = {
  login: LoginId;
  /** Signs in with the code (and the new password, when resetting); resolves to whether it worked. */
  onVerify: (code: string, newPassword: string) => Promise<boolean>;
  /** Asks for a new code. */
  onResend: () => Promise<void>;
  /** Back to the form to fix the email or number. */
  onChange: () => void;
  /** Resetting a forgotten password: also ask for the new one. */
  askNewPassword?: boolean;
};

/**
 * Type the 6-digit code sent to the email (by email) or the phone number (by SMS), when signing
 * up or resetting a password. A new code can be asked for after a minute.
 */
export function CodeStep({ login, onVerify, onResend, onChange, askNewPassword = false }: Props) {
  const t = useT();
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [note, setNote] = useState("");
  const [wait, setWait] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setNote("");
    setBusy(true);
    let ok = false;
    try {
      ok = await onVerify(code, newPassword);
    } catch (error) {
      setMessage(serverMessage(error) ?? t("otp.wrong"));
      setBusy(false);
      return;
    }
    // On success the page moves on; stay on "Please wait…" until it does.
    if (!ok) {
      setMessage(t("otp.wrong"));
      setCode("");
      setBusy(false);
    }
  }

  async function resend() {
    setMessage("");
    setNote("");
    setWait(RESEND_SECONDS);
    try {
      await onResend();
      setCode("");
      setNote(t("otp.resent"));
    } catch (error) {
      setMessage(serverMessage(error) ?? t("otp.resendFailed"));
      setWait(0);
    }
  }

  const destination = displayLoginId(login);
  return (
    <form className="auth-form" onSubmit={submit}>
      <p className="auth-code-sent">
        <Rich text={login.kind === "email" ? t("otp.sentEmail", { destination }) : t("otp.sentSms", { destination })} />
      </p>
      <label htmlFor="otp-code">{t("otp.code")}</label>
      <input
        id="otp-code"
        className="auth-code-input"
        required
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern={`[0-9]{${OTP_LENGTH}}`}
        maxLength={OTP_LENGTH}
        size={OTP_LENGTH}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, OTP_LENGTH))}
        autoFocus
      />
      {askNewPassword ? (
        <>
          <label htmlFor="otp-new-password">{t("reset.newPassword")}</label>
          <PasswordInput id="otp-new-password" autoComplete="new-password" value={newPassword} onChange={setNewPassword} />
        </>
      ) : null}
      {message ? <p className="auth-message" role="alert">{message}</p> : null}
      {note ? <p className="auth-note" role="status">{note}</p> : null}
      <button type="submit" disabled={busy || code.length !== OTP_LENGTH || (askNewPassword && newPassword.length < 8)}>
        {busy ? t("common.pleaseWait") : askNewPassword ? t("reset.save") : t("otp.verify")}
      </button>
      <button className="auth-mode" type="button" disabled={busy || wait > 0} onClick={resend}>
        {wait > 0 ? t("otp.resendIn", { seconds: String(wait) }) : t("otp.resend")}
      </button>
      <button className="auth-mode auth-mode-quiet" type="button" disabled={busy} onClick={onChange}>
        {t("otp.change")}
      </button>
    </form>
  );
}
