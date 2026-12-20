/**
 * Two-step sign-in: sending and checking the code (see convex/lib/twoStep.ts for the rule).
 * The code is made and sent in an action (true randomness), stored only as a hash with the
 * session id, valid for OTP_MINUTES and MAX_TWO_STEP_ATTEMPTS tries, and confirms one session.
 */
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, mutation } from "./_generated/server";
import { listActiveMemberships, requireUserProfile } from "./lib/auth";
import { generateOtp, MAX_CODES_PER_HOUR, MIN_GAP_MS, OTP_MINUTES, sendOtp, TOO_MANY_CODES } from "./lib/otp";
import { codeHash, currentSession, MAX_TWO_STEP_ATTEMPTS, roleNeedsTwoStep } from "./lib/twoStep";

const HOUR_MS = 60 * 60 * 1000;
const NO_SESSION = "Sign in again, then ask for a code.";
export const WRONG_CODE = "That code is not right. Check it and try again.";
export const EXPIRED = "That code has expired or was used up. Ask for a new one.";

/** Sends a sign-in code to the login of the signed-in super admin or brand manager. */
export const start = mutation({
  args: {},
  handler: async (ctx) => {
    const { profile } = await requireUserProfile(ctx);
    const sessionId = await currentSession(ctx);
    if (!sessionId) throw new ConvexError(NO_SESSION);
    const memberships = await listActiveMemberships(ctx, profile._id);
    if (!memberships.some(({ membership }) => roleNeedsTwoStep(membership.role))) return { sent: false };
    // The login they signed in with (an email or a Ugandan number), kept on the auth user.
    const userId = ctx.db.normalizeId("users", profile.authSubject);
    const user = userId ? await ctx.db.get(userId) : null;
    const login = user?.email ?? profile.email ?? profile.phone ?? "";
    if (!login) throw new ConvexError("Your account has no email or phone to send a code to. Contact customer care.");

    // The same limits as sign-up codes: 5 an hour and one every 30 seconds per login.
    const now = Date.now();
    const recent = await ctx.db
      .query("codeSends")
      .withIndex("by_identifier", (q) => q.eq("identifier", login).gt("sentAt", now - HOUR_MS))
      .collect();
    if (recent.length >= MAX_CODES_PER_HOUR || recent.some((r) => r.sentAt > now - MIN_GAP_MS)) throw new ConvexError(TOO_MANY_CODES);
    await ctx.db.insert("codeSends", { identifier: login, sentAt: now });

    const existing = await ctx.db.query("twoStepChecks").withIndex("by_session", (q) => q.eq("sessionId", sessionId)).first();
    if (existing?.verifiedAt) return { sent: false };
    const checkId = existing?._id ?? (await ctx.db.insert("twoStepChecks", { sessionId, userId: profile._id, login, attempts: 0, createdAt: now }));
    await ctx.scheduler.runAfter(0, internal.twoStep.deliver, { checkId, sessionId, login });
    return { sent: true };
  }
});

/** Makes the code, sends it and stores its hash. */
export const deliver = internalAction({
  args: { checkId: v.id("twoStepChecks"), sessionId: v.string(), login: v.string() },
  handler: async (ctx, args) => {
    const code = generateOtp();
    await sendOtp(args.login, code, { purpose: "signin" });
    await ctx.runMutation(internal.twoStep.saveCode, {
      checkId: args.checkId,
      codeHash: codeHash(code, args.sessionId),
      expiresAt: Date.now() + OTP_MINUTES * 60 * 1000
    });
  }
});

export const saveCode = internalMutation({
  args: { checkId: v.id("twoStepChecks"), codeHash: v.string(), expiresAt: v.number() },
  handler: async (ctx, args) => {
    const check = await ctx.db.get(args.checkId);
    if (!check || check.verifiedAt) return;
    // A new code replaces the last one and gives a fresh set of tries.
    await ctx.db.patch(args.checkId, { codeHash: args.codeHash, expiresAt: args.expiresAt, attempts: 0 });
  }
});

/** Confirms the code; from then on this session works normally until it signs out. */
export const verify = mutation({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const { profile } = await requireUserProfile(ctx);
    const sessionId = await currentSession(ctx);
    if (!sessionId) throw new ConvexError(NO_SESSION);
    const check = await ctx.db.query("twoStepChecks").withIndex("by_session", (q) => q.eq("sessionId", sessionId)).first();
    if (check?.verifiedAt) return { ok: true };
    if (!check?.codeHash || !check.expiresAt || check.expiresAt < Date.now() || check.attempts >= MAX_TWO_STEP_ATTEMPTS) {
      throw new ConvexError(EXPIRED);
    }
    if (codeHash(args.code, sessionId) !== check.codeHash) {
      await ctx.db.patch(check._id, { attempts: check.attempts + 1 });
      throw new ConvexError(check.attempts + 1 >= MAX_TWO_STEP_ATTEMPTS ? EXPIRED : WRONG_CODE);
    }
    const now = Date.now();
    await ctx.db.patch(check._id, { verifiedAt: now, codeHash: undefined, expiresAt: undefined });
    for (const { membership } of await listActiveMemberships(ctx, profile._id)) {
      await ctx.db.insert("auditEvents", {
        tenantId: membership.tenantId,
        actorUserId: profile._id,
        actorSubject: profile.authSubject,
        action: "auth.two_step_confirmed",
        entityType: "authSessions",
        entityId: sessionId,
        occurredAt: now,
        summary: `${profile.displayName || "Someone"} confirmed their sign-in code.`
      });
    }
    return { ok: true };
  }
});
