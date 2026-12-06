import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { clearPendingCode, pendingCodeHref, readPendingCode, savePendingCode } from "./pendingCode";

const tom = { kind: "phone" as const, value: "+256772123456" };

/** A stand-in for the phone's storage. */
beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k)
  });
  vi.useFakeTimers();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("going back to the code screen", () => {
  test("the screen comes back for the 10 minutes the code is good for, then not", () => {
    savePendingCode({ page: "sign-up", login: tom, name: "Tom", next: "/shop" }, { fresh: true });
    vi.setSystemTime(Date.now() + 9 * 60 * 1000);
    expect(readPendingCode()).toMatchObject({ page: "sign-up", login: tom, name: "Tom", next: "/shop" });
    vi.setSystemTime(Date.now() + 2 * 60 * 1000);
    expect(readPendingCode()).toBeNull();
  });

  test("coming back keeps the time the code was sent; a new code starts the time again", () => {
    savePendingCode({ page: "sign-in", login: tom }, { fresh: true });
    const sentAt = readPendingCode()!.sentAt;
    vi.setSystemTime(Date.now() + 5 * 60 * 1000);
    savePendingCode({ page: "sign-in", login: tom }, { fresh: false });
    expect(readPendingCode()!.sentAt).toBe(sentAt);
    savePendingCode({ page: "sign-in", login: tom }, { fresh: true });
    expect(readPendingCode()!.sentAt).toBe(Date.now());
  });

  test("no password is kept, and it is forgotten once done", () => {
    savePendingCode({ page: "reset", login: tom }, { fresh: true });
    expect(localStorage.getItem("solar-switch-pending-code")).not.toMatch(/password/i);
    clearPendingCode();
    expect(readPendingCode()).toBeNull();
  });

  test("the page to go back to, keeping where sign-up was heading", () => {
    expect(pendingCodeHref({ page: "sign-up", login: tom, next: "/shop" })).toBe("/sign-up?next=%2Fshop");
    expect(pendingCodeHref({ page: "sign-up", login: tom })).toBe("/sign-up");
    expect(pendingCodeHref({ page: "reset", login: tom })).toBe("/sign-in");
    localStorage.setItem("solar-switch-pending-code", JSON.stringify({ page: "sign-up", login: tom.value, next: "//evil.example", sentAt: Date.now() }));
    expect(readPendingCode()!.next).toBeUndefined();
  });
});
