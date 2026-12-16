/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { saveAccountProfile } from "./lib/accountSetup";
import { PHONE_NEEDED, requesterAccount } from "./lib/requester";
import { displayLoginId, normaliseLoginId } from "./lib/identifier";
import { ESMS_SEND_URL, MAX_CODES_PER_HOUR, SENDING_NOT_SET_UP, SEND_FAILED_SMS, TOO_MANY_CODES, generateOtp, maskPhone, sendOtp, smsReady } from "./lib/otp";
import { describeDeliveryReport } from "./smsReports";
import schema from "./schema";
import { PENDING_SIGN_UP_MS } from "./verification";

const modules = import.meta.glob("./**/*.*s");
type T = ReturnType<typeof convexTest>;

describe("email or Ugandan phone as the login", () => {
  test("emails are lowercased; Ugandan mobiles become +2567XXXXXXXX however they are typed", () => {
    expect(normaliseLoginId(" Tom@Mail.COM ")).toEqual({ kind: "email", value: "tom@mail.com" });
    for (const typed of ["0772 123456", "0772-123-456", "772123456", "256772123456", "+256 772 123 456", "(+256) 772.123.456"]) {
      expect(normaliseLoginId(typed)).toEqual({ kind: "phone", value: "+256772123456" });
    }
    expect(displayLoginId({ kind: "phone", value: "+256772123456" })).toBe("+256 772 123 456");
  });

  test("anything else is refused", () => {
    for (const typed of ["", "tom@", "tom@mail", "0414 123456", "+254 712 345678", "07721234567", "077212345", "hello"]) {
      expect(normaliseLoginId(typed)).toBeNull();
    }
  });
});

describe("sign-up codes", () => {
  test("are 6 digits", () => {
    for (let i = 0; i < 200; i++) expect(generateOtp()).toMatch(/^\d{6}$/);
  });

  test("an email login gets the code by email through Resend", async () => {
    const fetcher = vi.fn(async (..._: unknown[]) => new Response("{}", { status: 200 }));
    await sendOtp("tom@mail.com", "123456", { env: { AUTH_RESEND_KEY: "re_x", AUTH_EMAIL_FROM: "Solar Switch <no-reply@solarswitchapp.com>" }, fetcher: fetcher as never });
    const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    const body = JSON.parse(String(init.body));
    expect(body.to).toEqual(["tom@mail.com"]);
    expect(body.subject).toContain("123456");
  });

  test("a phone login gets the code by SMS through Africa's Talking, worded for its purpose", async () => {
    const ok = { SMSMessageData: { Recipients: [{ statusCode: 101, status: "Success" }] } };
    const fetcher = vi.fn(async (..._: unknown[]) => new Response(JSON.stringify(ok), { status: 201 }));
    await sendOtp("+256772123456", "654321", { purpose: "reset", env: { AFRICASTALKING_USERNAME: "solarswitch", AFRICASTALKING_API_KEY: "k" }, fetcher: fetcher as never });
    const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.africastalking.com/version1/messaging");
    const body = new URLSearchParams(String(init.body));
    expect(body.get("to")).toBe("+256772123456");
    expect(body.get("message")).toContain("654321");
    expect(body.get("message")).toContain("password reset");
  });

  test("a refused SMS, or no sender set up, is an error the person can read", async () => {
    const refused = { SMSMessageData: { Recipients: [{ statusCode: 403, status: "InvalidPhoneNumber" }] } };
    const fetcher = vi.fn(async (..._: unknown[]) => new Response(JSON.stringify(refused), { status: 201 }));
    await expect(sendOtp("+256772123456", "1", { env: { AFRICASTALKING_USERNAME: "u", AFRICASTALKING_API_KEY: "k" }, fetcher: fetcher as never })).rejects.toThrow(SEND_FAILED_SMS);
    await expect(sendOtp("tom@mail.com", "1", { env: {}, fetcher: fetcher as never })).rejects.toThrow(SENDING_NOT_SET_UP);
  });

  test("each SMS sent is logged with its id and cost, never the whole number or the code", async () => {
    const ok = { SMSMessageData: { Recipients: [{ statusCode: 101, status: "Success", messageId: "ATXid_1", cost: "UGX 25.0000", number: "+256772123456" }] } };
    const fetcher = vi.fn(async (..._: unknown[]) => new Response(JSON.stringify(ok), { status: 201 }));
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      await sendOtp("+256772123456", "654321", { env: { AFRICASTALKING_USERNAME: "u", AFRICASTALKING_API_KEY: "k" }, fetcher: fetcher as never });
      const lines = log.mock.calls.map((c) => String(c[0])).join(" | ");
      expect(lines).toContain("ATXid_1");
      expect(lines).toContain("UGX 25.0000");
      expect(lines).toContain(maskPhone("+256772123456"));
      expect(lines).not.toContain("+256772123456");
      expect(lines).not.toContain("654321");
    } finally {
      log.mockRestore();
    }
  });
});

describe("SMS codes through eSMS Africa", () => {
  const env = { ESMS_API_KEY: "esms_test_k", AFRICASTALKING_USERNAME: "u", AFRICASTALKING_API_KEY: "k" };
  const sent = { id: "msg_1", status: "submitted", cost: 30, cost_currency: "UGX" };

  test("with an eSMS key, MTN and Airtel numbers both go to eSMS, not Africa's Talking", async () => {
    for (const phone of ["+256772123456", "+256701234567"]) {
      const fetcher = vi.fn(async (..._: unknown[]) => new Response(JSON.stringify(sent), { status: 200 }));
      await sendOtp(phone, "654321", { purpose: "reset", env, fetcher: fetcher as never });
      expect(fetcher).toHaveBeenCalledTimes(1);
      const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
      expect(url).toBe(ESMS_SEND_URL);
      const headers = init.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer esms_test_k");
      expect(headers["Idempotency-Key"]).toMatch(/^[0-9a-f]{32}$/);
      const body = JSON.parse(String(init.body));
      expect(body.to).toBe(phone);
      expect(body.text).toContain("654321");
      expect(body.text).toContain("password reset");
      expect(body.validity_period).toBe(10);
      expect(body.sender_id).toBeUndefined();
    }
  });

  test("an approved sender name is used when set", async () => {
    const fetcher = vi.fn(async (..._: unknown[]) => new Response(JSON.stringify(sent), { status: 200 }));
    await sendOtp("+256772123456", "111222", { env: { ...env, ESMS_SENDER_ID: "SolarSwitch" }, fetcher: fetcher as never });
    const [, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body)).sender_id).toBe("SolarSwitch");
  });

  test("a bad number is the person's to fix; no balance or a bad key is ours", async () => {
    const answer = (status: number, body: object) => vi.fn(async (..._: unknown[]) => new Response(JSON.stringify(body), { status }));
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await expect(sendOtp("+256772123456", "1", { env, fetcher: answer(400, { error: "invalid_phone" }) as never })).rejects.toThrow(SEND_FAILED_SMS);
      await expect(sendOtp("+256772123456", "1", { env, fetcher: answer(402, { error: "insufficient_balance" }) as never })).rejects.toThrow(SENDING_NOT_SET_UP);
      await expect(sendOtp("+256772123456", "1", { env, fetcher: answer(401, { error: "unauthorized" }) as never })).rejects.toThrow(SENDING_NOT_SET_UP);
      await expect(sendOtp("+256772123456", "1", { env, fetcher: answer(200, { id: "m", status: "failed" }) as never })).rejects.toThrow(SEND_FAILED_SMS);
      const failing = vi.fn(async () => { throw new Error("offline"); });
      await expect(sendOtp("+256772123456", "1", { env, fetcher: failing as never })).rejects.toThrow(SEND_FAILED_SMS);
    } finally {
      error.mockRestore();
    }
  });

  test("logs carry the message id and cost, never the whole number or the code", async () => {
    const echo = { id: "msg_9", status: "submitted", to: "+256772123456", text: "Your Solar Switch code is 987654" };
    const ok = vi.fn(async (..._: unknown[]) => new Response(JSON.stringify({ ...sent, id: "msg_9" }), { status: 200 }));
    const refused = vi.fn(async (..._: unknown[]) => new Response(JSON.stringify({ ...echo, status: "failed" }), { status: 200 }));
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await sendOtp("+256772123456", "987654", { env, fetcher: ok as never });
      await expect(sendOtp("+256772123456", "987654", { env, fetcher: refused as never })).rejects.toThrow(SEND_FAILED_SMS);
      const lines = [...log.mock.calls, ...error.mock.calls].map((c) => String(c[0])).join(" | ");
      expect(lines).toContain("msg_9");
      expect(lines).toContain("30 UGX");
      expect(lines).toContain(maskPhone("+256772123456"));
      expect(lines).not.toContain("+256772123456");
      expect(lines).not.toContain("987654");
    } finally {
      log.mockRestore();
      error.mockRestore();
    }
  });

  test("an eSMS key alone opens phone sign-up", () => {
    expect(smsReady({ ESMS_API_KEY: "esms_live_x" })).toBe(true);
    expect(smsReady({})).toBe(false);
  });
});

describe("SMS delivery reports", () => {
  test("a report names the network and the reason, with the number shortened", () => {
    expect(maskPhone("+256772123456")).toBe("+25677***456");
    const line = describeDeliveryReport({ id: "ATXid_1", status: "Rejected", phoneNumber: "+256772123456", networkCode: "64110", failureReason: "DoNotDisturbRejection" });
    expect(line).toContain("ATXid_1");
    expect(line).toContain("MTN Uganda 64110");
    expect(line).toContain("Rejected");
    expect(line).toContain("DoNotDisturbRejection");
    expect(line).not.toContain("+256772123456");
  });
});

async function setupCompany(t: T) {
  await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email: "owner@acme.ug" });
    await ctx.db.insert("userProfiles", {
      authSubject: userId, email: "owner@acme.ug", displayName: "owner", status: "active", createdAt: Date.now(), updatedAt: Date.now()
    });
  });
  const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug" });
  return tenantId as Id<"tenants">;
}

/** What Convex Auth does at sign-up: a user and a password account, then the profile callback. */
async function startSignUp(t: T, login: string, name = "Tom") {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email: login });
    await ctx.db.insert("authAccounts", { userId, provider: "password", providerAccountId: login, secret: "x" });
    await saveAccountProfile(ctx, { userId, existingUserId: null, type: "credentials", profile: { email: login, name } });
    return userId;
  });
}

const profileOf = (t: T, userId: Id<"users">) =>
  t.run(async (ctx) => (await ctx.db.query("userProfiles").collect()).find((p) => p.authSubject === userId) ?? null);

describe("accounts wait for their code", () => {
  test("a new account is pending, and invitations only become access once the code is typed", async () => {
    const t = convexTest(schema, modules);
    const tenantId = await setupCompany(t);
    await t.run((ctx) => ctx.db.insert("staffInvites", { tenantId, email: "agent@acme.ug", role: "sales_agent", createdAt: Date.now(), createdBy: "x" }));

    const userId = await startSignUp(t, "agent@acme.ug", "Agnes");
    const pending = await profileOf(t, userId);
    expect(pending).toMatchObject({ pendingVerification: true, displayName: "Agnes", email: "agent@acme.ug" });
    expect(await t.run((ctx) => ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", pending!._id)).collect())).toHaveLength(0);

    // A code is sent (no name in that call: the name typed at sign-up stays).
    await t.run((ctx) => saveAccountProfile(ctx, { userId, existingUserId: userId, type: "email", profile: { email: "agent@acme.ug" } }));
    expect((await profileOf(t, userId))!.displayName).toBe("Agnes");

    await t.run((ctx) => saveAccountProfile(ctx, { userId, existingUserId: userId, type: "verification", profile: { email: "agent@acme.ug", emailVerified: true } }));
    const verified = await profileOf(t, userId);
    expect(verified!.pendingVerification).toBeUndefined();
    const memberships = await t.run((ctx) => ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", verified!._id)).collect());
    expect(memberships.map((m) => m.role)).toEqual(["sales_agent"]);
  });

  test("a phone sign-up keeps the number as the phone, not the email", async () => {
    const t = convexTest(schema, modules);
    const userId = await startSignUp(t, "+256772123456");
    const profile = await profileOf(t, userId);
    expect(profile!.phone).toBe("+256772123456");
    expect(profile!.email).toBeUndefined();
  });

  test("customer details attach to a phone sign-up", async () => {
    const t = convexTest(schema, modules);
    const tenantId = await setupCompany(t);
    const owner = await t.run((ctx) => ctx.db.query("userProfiles").first());
    await t.withIdentity({ subject: `${owner!.authSubject}|s` }).mutation(api.estimator.updateEstimatorSettings, {
      tenantId, enabled: true, tariffPerKwh: 800, publicSignUp: true
    });
    const userId = await startSignUp(t, "+256772123456");
    await t.run((ctx) => saveAccountProfile(ctx, { userId, existingUserId: userId, type: "verification", profile: { email: "+256772123456", emailVerified: true } }));
    const asTom = t.withIdentity({ subject: `${userId}|session` });
    await asTom.mutation(api.shop.registerCustomer, { name: "Tom", phone: "+256772123456", email: "0772 123456" });
    expect(await t.run((ctx) => ctx.db.query("customerAccounts").collect())).toHaveLength(1);
  });
});

describe("housekeeping", () => {
  test("sign-ups whose code was never typed are deleted after an hour, freeing the email", async () => {
    vi.useFakeTimers();
    try {
      const t = convexTest(schema, modules);
      const abandoned = await startSignUp(t, "squatter@mail.com");
      const finished = await startSignUp(t, "real@mail.com");
      await t.run((ctx) => saveAccountProfile(ctx, { userId: finished, existingUserId: finished, type: "verification", profile: { email: "real@mail.com", emailVerified: true } }));

      expect(await t.mutation(internal.verification.deleteAbandonedSignUps, {})).toEqual({ deleted: 0 });
      vi.setSystemTime(Date.now() + PENDING_SIGN_UP_MS + 1000);
      expect(await t.mutation(internal.verification.deleteAbandonedSignUps, {})).toEqual({ deleted: 1 });

      expect(await profileOf(t, abandoned)).toBeNull();
      expect(await t.run((ctx) => ctx.db.get(abandoned))).toBeNull();
      const accounts = await t.run((ctx) => ctx.db.query("authAccounts").collect());
      expect(accounts.map((a) => a.providerAccountId)).toEqual(["real@mail.com"]);
    } finally {
      vi.useRealTimers();
    }
  });

  test("accounts from before sign-up codes are marked confirmed; new pending ones are not", async () => {
    const t = convexTest(schema, modules);
    const legacy = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { email: "staff@acme.ug" });
      await ctx.db.insert("authAccounts", { userId, provider: "password", providerAccountId: "staff@acme.ug", secret: "x" });
      await ctx.db.insert("userProfiles", { authSubject: userId, email: "staff@acme.ug", displayName: "staff", status: "active", createdAt: 1, updatedAt: 1 });
      return userId;
    });
    await startSignUp(t, "new@mail.com");
    expect(await t.mutation(internal.verification.markExistingAccountsVerified, {})).toEqual({ marked: 1, accounts: 2 });
    const accounts = await t.run((ctx) => ctx.db.query("authAccounts").collect());
    expect(accounts.find((a) => a.userId === legacy)!.emailVerified).toBe("staff@acme.ug");
    expect(accounts.find((a) => a.providerAccountId === "new@mail.com")!.emailVerified).toBeUndefined();
  });
});

describe("send limit", () => {
  test("no second code within 30 seconds, and at most 5 an hour to one email or number", async () => {
    vi.useFakeTimers();
    try {
      const t = convexTest(schema, modules);
      const send = () => t.mutation(internal.verification.allowCodeSend, { identifier: "+256772123456" });
      await send();
      await expect(send()).rejects.toThrow(TOO_MANY_CODES);
      // Someone else's number is not affected.
      await t.mutation(internal.verification.allowCodeSend, { identifier: "+256701000000" });
      for (let i = 1; i < MAX_CODES_PER_HOUR; i++) {
        vi.setSystemTime(Date.now() + 31_000);
        await send();
      }
      vi.setSystemTime(Date.now() + 31_000);
      await expect(send()).rejects.toThrow(TOO_MANY_CODES);
      // An hour after the first, sends are allowed again, and the cron clears the old ones.
      vi.setSystemTime(Date.now() + 60 * 60 * 1000);
      await send();
      await t.mutation(internal.verification.deleteAbandonedSignUps, {});
      expect(await t.run((ctx) => ctx.db.query("codeSends").collect())).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("signing up with an email: the phone comes with the first order or request", () => {
  test("no phone at sign-up; the first request must give one, and it is saved", async () => {
    const t = convexTest(schema, modules);
    const tenantId = await setupCompany(t);
    const owner = await t.run((ctx) => ctx.db.query("userProfiles").first());
    await t.withIdentity({ subject: `${owner!.authSubject}|s` }).mutation(api.estimator.updateEstimatorSettings, {
      tenantId, enabled: true, tariffPerKwh: 800, publicSignUp: true
    });
    const userId = await startSignUp(t, "tom@mail.com");
    await t.run((ctx) => saveAccountProfile(ctx, { userId, existingUserId: userId, type: "verification", profile: { email: "tom@mail.com", emailVerified: true } }));
    const asTom = t.withIdentity({ subject: `${userId}|session` });

    await asTom.mutation(api.shop.registerCustomer, { name: "Tom", email: "tom@mail.com" });
    expect((await asTom.query(api.shop.myAccount, {})).account).toEqual({ name: "Tom", phone: null });

    const profile = await profileOf(t, userId);
    await expect(t.run((ctx) => requesterAccount(ctx, tenantId, profile, {}))).rejects.toThrow(PHONE_NEEDED);
    const account = await t.run((ctx) => requesterAccount(ctx, tenantId, profile, { phone: "0772 123456" }));
    expect(account!.phone).toBe("0772 123456");
    // Saved: later requests need no phone.
    expect((await t.run((ctx) => requesterAccount(ctx, tenantId, profile, {})))!.phone).toBe("0772 123456");
    expect((await asTom.query(api.shop.myAccount, {})).account).toEqual({ name: "Tom", phone: "0772 123456" });
  });
});
