"use client";

import { useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { ConvexError } from "convex/values";
import { api } from "../../convex/_generated/api";

function messageOf(error: unknown) {
  if (error instanceof ConvexError && typeof error.data === "string") return error.data;
  return "Something went wrong. Check your connection and try again.";
}

/**
 * Two-step sign-in (convex/lib/twoStep.ts): a super admin or brand manager confirms a one-time
 * code sent to their login before the workspace opens. Shown in place of the workspace.
 */
export function TwoStepGate({ to }: { to: string }) {
  const start = useMutation(api.twoStep.start);
  const verify = useMutation(api.twoStep.verify);
  const { signOut } = useAuthActions();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function send() {
    setBusy(true);
    setMessage(null);
    try {
      await start({});
      setSent(true);
      setMessage({ ok: true, text: `A 6-digit code is on its way to ${to}. It expires in 10 minutes.` });
    } catch (e) {
      setMessage({ ok: false, text: messageOf(e) });
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await verify({ code: code.trim() });
      // The workspace opens by itself once the server records the confirmation.
    } catch (e) {
      setMessage({ ok: false, text: messageOf(e) });
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card" aria-labelledby="two-step-title" aria-live="polite">
        <p className="eyebrow">SOLAR SWITCH WORKSPACE</p>
        <h1 id="two-step-title">Confirm it is you</h1>
        <p>
          Your role can see a lot of customer data, so each sign-in needs a one-time code as well as your password. We
          send it to <strong>{to}</strong>.
        </p>
        {!sent ? (
          <button type="button" className="button" disabled={busy} onClick={() => void send()}>
            {busy ? "Sending…" : "Send me a code"}
          </button>
        ) : (
          <form className="panel-form" onSubmit={(e) => void confirm(e)}>
            <label htmlFor="two-step-code">6-digit code</label>
            <input
              id="two-step-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
            <button type="submit" className="button" disabled={busy || code.length !== 6}>
              {busy ? "Checking…" : "Confirm"}
            </button>
            <button type="button" className="link-button" disabled={busy} onClick={() => void send()}>
              Send a new code
            </button>
          </form>
        )}
        {message ? <p className={message.ok ? "form-success" : "auth-message"} role="status">{message.text}</p> : null}
        <p className="muted">
          Did not ask to sign in? <button type="button" className="link-button" onClick={() => void signOut()}>Sign out</button> and change your password.
        </p>
      </section>
    </main>
  );
}
