"use client";

import { useSyncExternalStore } from "react";

/**
 * The visitor's choice about activity tracking (the pages and products they look at, kept against
 * a random id in their browser). Nothing is recorded until they accept. Kept in this browser only.
 */
export type Consent = "accepted" | "declined" | null;

const KEY = "solar-switch-consent";
const EVENT = "solar-switch-consent";

export function readConsent(): Consent {
  try {
    const value = localStorage.getItem(KEY);
    return value === "accepted" || value === "declined" ? value : null;
  } catch {
    return null;
  }
}

/** Saves the choice. Declining also forgets this browser's visitor id. */
export function setConsent(choice: "accepted" | "declined") {
  try {
    localStorage.setItem(KEY, choice);
    if (choice === "declined") localStorage.removeItem("solar-switch-visitor");
  } catch {
    // Storage blocked: nothing is tracked anyway, because no visitor id can be kept.
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The current choice; "unknown" while rendering on the server, before the browser is read. */
export function useConsent(): Consent | "unknown" {
  return useSyncExternalStore<Consent | "unknown">(subscribe, readConsent, () => "unknown");
}
