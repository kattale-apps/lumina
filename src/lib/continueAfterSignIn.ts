"use client";

/**
 * Where to take someone once they have signed up or signed in, when a page sent them to create an
 * account first (a home page tile, a link to a check, "Add to basket" in the shop). The sign-up page
 * gets it as ?next=; it is also kept on this phone so that someone who already has an account and
 * signs in instead is taken to the same place.
 */
const KEY = "solar-switch-continue";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Only paths on this site. */
const safe = (path: string | null | undefined) => (path && path.startsWith("/") && !path.startsWith("//") ? path : null);

export function rememberContinue(path: string) {
  try {
    if (safe(path)) localStorage.setItem(KEY, JSON.stringify({ path, savedAt: Date.now() }));
  } catch {
    // Storage off: the sign-up page still has ?next=.
  }
}

/** The remembered path (then forgotten), or null. */
export function takeContinue(): string | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null") as { path?: string; savedAt?: number } | null;
    localStorage.removeItem(KEY);
    if (!value || typeof value.savedAt !== "number" || Date.now() - value.savedAt > MAX_AGE_MS) return null;
    return safe(value.path);
  } catch {
    return null;
  }
}

/** The sign-up page, continuing to `path` afterwards. */
export function signUpHref(path: string) {
  return `/sign-up?next=${encodeURIComponent(path)}`;
}
