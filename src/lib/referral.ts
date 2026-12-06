import { PUBLIC_SITE } from "./site";

/**
 * Referral sign-up links (convex/lib/referral.ts). The link is the sign-up page with the code
 * (…/sign-up?ref=GN482). The code is remembered on this phone or computer for 60 days, in case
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

type CapacitorGlobal = { isNativePlatform?: () => boolean; isPluginAvailable?: (name: string) => boolean };

/**
 * Opens the phone's share options (WhatsApp, SMS, email…) with the message and link: the Android
 * share sheet in the app, the browser's share sheet on a phone. Where neither exists (most
 * laptops) the link is copied instead.
 */
export async function shareReferral(code: string, message: string, title: string): Promise<"shared" | "copied" | "failed"> {
  const url = referralUrl(code);
  const cap = (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (cap?.isNativePlatform?.() && cap.isPluginAvailable?.("Share")) {
    try {
      const { Share } = await import("@capacitor/share");
      await Share.share({ title, text: message, url, dialogTitle: title });
      return "shared";
    } catch (e) {
      // Closing the share options is not a failure.
      if (/cancel/i.test(String((e as Error)?.message ?? e))) return "shared";
    }
  }
  if (typeof navigator !== "undefined" && navigator.share) {
    try {
      await navigator.share({ title, text: message, url });
      return "shared";
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return "shared";
    }
  }
  try {
    await navigator.clipboard.writeText(`${message} ${url}`);
    return "copied";
  } catch {
    return "failed";
  }
}
