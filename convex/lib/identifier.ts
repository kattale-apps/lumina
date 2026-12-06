/**
 * What people sign up and sign in with: an email address or a Ugandan mobile number.
 * Shared by the server and the sign-in pages, so both turn what was typed into the same login.
 */

export type LoginId = { kind: "email"; value: string } | { kind: "phone"; value: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The login for what was typed, or null if it is neither a valid email nor a Ugandan mobile.
 * Emails are lowercased. Phones become +2567XXXXXXXX whether typed as 07…, 7…, 256… or +256…,
 * with or without spaces and dashes.
 */
export function normaliseLoginId(raw: string | undefined | null): LoginId | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  if (text.includes("@")) {
    const email = text.toLowerCase();
    return EMAIL.test(email) && email.length <= 120 ? { kind: "email", value: email } : null;
  }
  const digits = text.replace(/[\s().-]/g, "");
  const match = /^(?:\+?256|0)?(7\d{8})$/.exec(digits);
  return match ? { kind: "phone", value: `+256${match[1]}` } : null;
}

/** For "we sent a code to …": +256 772 123 456, or the email as typed. */
export function displayLoginId(id: LoginId) {
  if (id.kind === "email") return id.value;
  const n = id.value.slice(4);
  return `+256 ${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`;
}

/** Shown when what was typed is neither. */
export const BAD_LOGIN_ID = "Enter a valid email address or Ugandan mobile number, e.g. 0772 123456.";

/** Sign-up codes: 6 digits, valid for 10 minutes. */
export const OTP_LENGTH = 6;
export const OTP_MINUTES = 10;
