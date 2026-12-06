/// <reference types="vite/client" />
/**
 * The whole sign-up through Convex Auth's own signIn action: the code is sent instead of signing
 * in, a wrong code is refused, the right one signs in, and an unconfirmed account cannot sign in
 * with its password alone.
 */
import { convexTest } from "convex-test";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const saved = { ...process.env };

function pem(buffer: ArrayBuffer) {
  const base64 = btoa(String.fromCharCode(...new Uint8Array(buffer)));
  return `-----BEGIN PRIVATE KEY-----\n${base64.match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----`;
}

beforeAll(async () => {
  const keys = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"]
  );
  process.env.JWT_PRIVATE_KEY = pem(await crypto.subtle.exportKey("pkcs8", keys.privateKey));
  process.env.CONVEX_SITE_URL = "https://test.convex.site";
  process.env.SITE_URL = "https://test.local";
  process.env.OTP_LOG_CODES = "true";
});
afterAll(() => {
  process.env = saved;
});

/** The code the sender wrote to the log for this login. */
function lastCode(log: ReturnType<typeof vi.spyOn>, login: string) {
  const line = log.mock.calls.map((c) => String(c[0])).reverse().find((l) => l.startsWith(`Sign-up code for ${login}:`));
  return line?.split(": ")[1];
}

describe("signing up with a code through Convex Auth", () => {
  for (const [login, typed] of [["+256772123456", "+256772123456"], ["tom@mail.com", "tom@mail.com"]] as const) {
    test(`${login}: code sent, wrong code refused, right code signs in`, async () => {
      const t = convexTest(schema, modules);
      const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        const started = await t.action(api.auth.signIn, { provider: "password", params: { email: typed, password: "secret123", name: "Tom", flow: "signUp" } });
        expect(started.tokens ?? null).toBeNull();
        const code = lastCode(log, login);
        expect(code).toMatch(/^\d{6}$/);

        // Password alone does not get in before the code is typed: it sends a new code instead
        // (codes to one login are at least 30 seconds apart).
        vi.setSystemTime(Date.now() + 31_000);
        const again = await t.action(api.auth.signIn, { provider: "password", params: { email: typed, password: "secret123", flow: "signIn" } });
        expect(again.tokens ?? null).toBeNull();
        const newest = lastCode(log, login)!;

        const wrong = newest === "000000" ? "111111" : "000000";
        const refused = await t.action(api.auth.signIn, { provider: "password", params: { email: typed, code: wrong, flow: "email-verification" } }).catch(() => null);
        expect(refused?.tokens ?? null).toBeNull();

        const ok = await t.action(api.auth.signIn, { provider: "password", params: { email: typed, code: newest, flow: "email-verification" } });
        expect(ok.tokens?.token).toBeTruthy();

        const profile = await t.run(async (ctx) => (await ctx.db.query("userProfiles").collect())[0]);
        expect(profile.pendingVerification).toBeUndefined();
        expect(profile.displayName).toBe("Tom");

        // From now on the password alone signs in.
        const later = await t.action(api.auth.signIn, { provider: "password", params: { email: typed, password: "secret123", flow: "signIn" } });
        expect(later.tokens?.token).toBeTruthy();
      } finally {
        log.mockRestore();
        vi.useRealTimers();
      }
    });
  }
});

describe("forgot password", () => {
  test("a code to the phone lets the person choose a new password and signs them in", async () => {
    const t = convexTest(schema, modules);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ["Date"] });
    const login = "+256772123456";
    const signIn = (params: Record<string, string>) => t.action(api.auth.signIn, { provider: "password", params });
    try {
      // An account that was set up and confirmed.
      await signIn({ email: login, password: "old-secret", name: "Tom", flow: "signUp" });
      await signIn({ email: login, code: lastCode(log, login)!, flow: "email-verification" });

      // No account: refused, and no code is sent.
      await expect(signIn({ email: "+256701000000", flow: "reset" })).rejects.toThrow();
      expect(log.mock.calls.some((c) => String(c[0]).startsWith("Reset code for +256701000000"))).toBe(false);

      vi.setSystemTime(Date.now() + 31_000);
      const started = await signIn({ email: login, flow: "reset" });
      expect(started.tokens ?? null).toBeNull();
      const line = log.mock.calls.map((c) => String(c[0])).reverse().find((l) => l.startsWith(`Reset code for ${login}:`));
      const code = line!.split(": ")[1];

      const wrong = code === "000000" ? "111111" : "000000";
      await expect(signIn({ email: login, code: wrong, newPassword: "new-secret", flow: "reset-verification" })).rejects.toThrow();

      const done = await signIn({ email: login, code, newPassword: "new-secret", flow: "reset-verification" });
      expect(done.tokens?.token).toBeTruthy();

      // The old password no longer works; the new one does.
      await expect(signIn({ email: login, password: "old-secret", flow: "signIn" })).rejects.toThrow();
      const later = await signIn({ email: login, password: "new-secret", flow: "signIn" });
      expect(later.tokens?.token).toBeTruthy();
    } finally {
      log.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe("before SMS is set up", () => {
  test("a phone number cannot sign up yet; an email can", async () => {
    const t = convexTest(schema, modules);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    process.env.OTP_LOG_CODES = "";
    try {
      expect((await t.query(api.access.signUpStatus, {})).phoneSignUp).toBe(false);
      await expect(
        t.action(api.auth.signIn, { provider: "password", params: { email: "0772123456", password: "secret123", flow: "signUp" } })
      ).rejects.toThrow(/sign up with your email/);
      expect(await t.run((ctx) => ctx.db.query("userProfiles").collect())).toHaveLength(0);
    } finally {
      process.env.OTP_LOG_CODES = "true";
      log.mockRestore();
    }
  });
});

describe("sign-in tells a missing account from a wrong password", () => {
  test("loginExists finds the account however the phone is typed, and nothing else", async () => {
    const t = convexTest(schema, modules);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      await t.action(api.auth.signIn, { provider: "password", params: { email: "+256772123456", password: "secret123", flow: "signUp" } });
      expect(await t.query(api.access.loginExists, { login: "0772 123 456" })).toBe(true);
      expect(await t.query(api.access.loginExists, { login: "+256701000000" })).toBe(false);
      expect(await t.query(api.access.loginExists, { login: "nobody@mail.com" })).toBe(false);
      expect(await t.query(api.access.loginExists, { login: "not a login" })).toBe(false);
    } finally {
      log.mockRestore();
    }
  });
});
