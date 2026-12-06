import { PUBLIC_SITE } from "./site";

/**
 * Referral sign-up links (convex/lib/referral.ts). The link is the sign-up page with the code
 * (…/sign-up?ref=GN482913). The code is remembered on this phone or computer for 60 days, in case
 * the person looks round the shop before creating their account.
 */
const KEY = "solarswitch.referral";
const KEEP_MS = 60 * 24 * 60 * 60 * 1000;

export function referralUrl(code: string) {
  return `${PUBLIC_SITE}/sign-up?ref=${encodeURIComponent(code)}`;
}

export function rememberReferral(code: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() }));
  } catch {
    // Private browsing: the code in the link is still used if they sign up now.
  }
}

/** The code from the current link, else the one remembered from an earlier visit. */
export function pendingReferral(): string | undefined {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("ref")?.trim();
    if (fromUrl) return fromUrl;
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as { code?: string; at?: number } | null;
    if (saved?.code && saved.at && Date.now() - saved.at < KEEP_MS) return saved.code;
  } catch {
    // Unreadable: no referral.
  }
  return undefined;
}

export function forgetReferral() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to forget.
  }
}

/** WhatsApp with the message and link ready to send to any chat. */
export function whatsappShareUrl(code: string, message: string) {
  return `https://wa.me/?text=${encodeURIComponent(`${message} ${referralUrl(code)}`)}`;
}

/** A new email with the message and link, to whoever they choose. */
export function emailShareUrl(code: string, subject: string, message: string) {
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${message}\n\n${referralUrl(code)}`)}`;
}
