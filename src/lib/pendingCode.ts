"use client";

/**
 * The code screen someone was on when they left the app to read the code in their email or SMS
 * inbox. The code is good for OTP_MINUTES (10) minutes, so for that long the app takes them back to
 * the code screen instead of the start (the Android app reopens at the home page).
 *
 * The password is never kept: the code alone finishes the sign-up, sign-in or reset. Only asking
 * for a new code needs the password again.
 */
import { OTP_MINUTES, normaliseLoginId, type LoginId } from "../../convex/lib/identifier";

const KEY = "solar-switch-pending-code";
const MAX_AGE_MS = OTP_MINUTES * 60 * 1000;

export type PendingCode = {
  /** Which code screen: finishing a sign-up, confirming an account at sign-in, or a password reset. */
  page: "sign-up" | "sign-in" | "reset";
  login: LoginId;
  /** Sign-up: the name typed and the referral code, if one was typed. */
  name?: string;
  ref?: string;
  /** Sign-up: where to go once the account is ready. */
  next?: string;
};

type Stored = Omit<PendingCode, "login"> & { login: string; sentAt: number };

/**
 * Remembers the code screen. A code just sent starts the 10 minutes again; coming back to the
 * same screen (`fresh` false) keeps the time the code was sent.
 */
export function savePendingCode(state: PendingCode, { fresh }: { fresh: boolean }) {
  try {
    const before = readStored();
    const same = before && before.page === state.page && before.login === state.login.value;
    const sentAt = !fresh && same ? before.sentAt : Date.now();
    const stored: Stored = { ...state, login: state.login.value, sentAt };
    localStorage.setItem(KEY, JSON.stringify(stored));
  } catch {
    // Storage off: they start again from the form if they leave.
  }
}

/** The code screen to go back to, with when its code was sent; null when none or the code has expired. */
export function readPendingCode(): (PendingCode & { sentAt: number }) | null {
  const stored = readStored();
  if (!stored) return null;
  const login = normaliseLoginId(stored.login);
  if (!login) return null;
  const text = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.slice(0, max) : undefined);
  const next = text(stored.next, 500);
  return {
    page: stored.page,
    login,
    name: text(stored.name, 100),
    ref: text(stored.ref, 40),
    next: next && next.startsWith("/") && !next.startsWith("//") ? next : undefined,
    sentAt: stored.sentAt
  };
}

export function clearPendingCode() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}

/** The page that shows a pending code screen. */
export function pendingCodeHref(pending: PendingCode) {
  if (pending.page !== "sign-up") return "/sign-in";
  return pending.next && pending.next !== "/" ? `/sign-up?next=${encodeURIComponent(pending.next)}` : "/sign-up";
}

function readStored(): Stored | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null") as Stored | null;
    if (!value || typeof value.login !== "string" || typeof value.sentAt !== "number") return null;
    if (!["sign-up", "sign-in", "reset"].includes(value.page)) return null;
    const age = Date.now() - value.sentAt;
    if (age < 0 || age > MAX_AGE_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

/** Whether the app or tab was opened (loaded) at the home page, rather than reaching it by a link. */
export function loadedAtHome() {
  try {
    const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    return entry ? new URL(entry.name).pathname === "/" : window.location.pathname === "/";
  } catch {
    return false;
  }
}
