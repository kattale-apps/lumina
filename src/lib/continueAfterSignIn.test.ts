import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { rememberContinue, signUpHref, takeContinue } from "./continueAfterSignIn";
import { clearPendingCart, readPendingCart, savePendingCart } from "./pendingCart";

/** A stand-in for the phone's storage. */
beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k)
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("continuing after signing up or in", () => {
  test("the page is remembered once, then forgotten", () => {
    rememberContinue("/shop");
    expect(takeContinue()).toBe("/shop");
    expect(takeContinue()).toBeNull();
  });

  test("only paths on this site, and not after a day", () => {
    rememberContinue("https://evil.example/x");
    expect(takeContinue()).toBeNull();
    rememberContinue("//evil.example");
    expect(takeContinue()).toBeNull();
    vi.useFakeTimers();
    rememberContinue("/estimate");
    vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
    expect(takeContinue()).toBeNull();
  });

  test("the sign-up link carries the page to continue to", () => {
    expect(signUpHref("/estimate/upgrade")).toBe("/sign-up?next=%2Festimate%2Fupgrade");
    expect(new URLSearchParams(signUpHref("/estimate/upgrade").split("?")[1]).get("next")).toBe("/estimate/upgrade");
  });
});

describe("the shop basket kept while signing up", () => {
  test("basket and view come back as they were, once", () => {
    savePendingCart({ cart: { p1: 1, p2: 3 }, part: "Batteries", brand: "Deye", search: "lithium", page: 2 });
    expect(readPendingCart()).toEqual({ cart: { p1: 1, p2: 3 }, part: "Batteries", brand: "Deye", search: "lithium", page: 2 });
    clearPendingCart();
    expect(readPendingCart()).toBeNull();
  });

  test("odd quantities are dropped and an old basket expires", () => {
    localStorage.setItem("solar-switch-pending-cart", JSON.stringify({ cart: { a: 2, b: 0, c: 1.5, d: 5000 }, part: "", brand: "", search: "", page: 1, savedAt: Date.now() }));
    expect(readPendingCart()!.cart).toEqual({ a: 2 });
    vi.useFakeTimers();
    savePendingCart({ cart: { a: 1 }, part: "", brand: "", search: "", page: 1 });
    vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60 * 1000);
    expect(readPendingCart()).toBeNull();
  });
});
