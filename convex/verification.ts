/**
 * Housekeeping for sign-up and password reset codes (see convex/lib/accountSetup.ts).
 */
import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { MAX_CODES_PER_HOUR, MIN_GAP_MS, TOO_MANY_CODES } from "./lib/otp";

const HOUR_MS = 60 * 60 * 1000;

/**
 * Called before each code is sent. Refuses a sixth code within an hour to the same email or
 * number, or a second one within 30 seconds; otherwise records this one.
 */
export const allowCodeSend = internalMutation({
  args: { identifier: v.string() },
  handler: async (ctx, { identifier }) => {
    const now = Date.now();
    const recent = await ctx.db
      .query("codeSends")
      .withIndex("by_identifier", (q) => q.eq("identifier", identifier).gt("sentAt", now - HOUR_MS))
      .collect();
    if (recent.length >= MAX_CODES_PER_HOUR || recent.some((r) => r.sentAt > now - MIN_GAP_MS)) {
      throw new ConvexError(TOO_MANY_CODES);
    }
    await ctx.db.insert("codeSends", { identifier, sentAt: now });
  }
});

/** Unfinished sign-ups are removed this long after they were started. */
export const PENDING_SIGN_UP_MS = 60 * 60 * 1000;

/**
 * Accounts made before sign-up codes existed never confirmed their email. Marks them confirmed so
 * their next sign-in does not ask for a code. Run once after deploying:
 *   npx convex run verification:markExistingAccountsVerified --deployment tame-bee-50
 * Accounts started after the deploy (still waiting for their code) are left alone.
 */
export const markExistingAccountsVerified = internalMutation({
  args: {},
  handler: async (ctx) => {
    const accounts = await ctx.db
      .query("authAccounts")
      .withIndex("providerAndAccountId", (q) => q.eq("provider", "password"))
      .collect();
    let marked = 0;
    for (const account of accounts) {
      if (account.emailVerified) continue;
      const profile = await ctx.db
        .query("userProfiles")
        .withIndex("by_auth_subject", (q) => q.eq("authSubject", String(account.userId)))
        .unique();
      if (profile?.pendingVerification) continue;
      await ctx.db.patch(account._id, { emailVerified: account.providerAccountId });
      marked++;
    }
    return { marked, accounts: accounts.length };
  }
});

/**
 * Deletes sign-ups whose code was never typed, so the email or number is free again for its
 * real owner. Runs every 15 minutes (convex/crons.ts).
 */
export const deleteAbandonedSignUps = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - PENDING_SIGN_UP_MS;
    const pending = await ctx.db
      .query("userProfiles")
      .withIndex("by_pending", (q) => q.eq("pendingVerification", true))
      .take(200);
    let deleted = 0;
    for (const profile of pending) {
      if (profile.createdAt > cutoff) continue;
      const userId = ctx.db.normalizeId("users", profile.authSubject);
      if (userId) {
        const accounts = await ctx.db
          .query("authAccounts")
          .withIndex("userIdAndProvider", (q) => q.eq("userId", userId))
          .collect();
        for (const account of accounts) {
          const codes = await ctx.db
            .query("authVerificationCodes")
            .withIndex("accountId", (q) => q.eq("accountId", account._id))
            .collect();
          for (const code of codes) await ctx.db.delete(code._id);
          await ctx.db.delete(account._id);
        }
        const sessions = await ctx.db
          .query("authSessions")
          .withIndex("userId", (q) => q.eq("userId", userId))
          .collect();
        for (const session of sessions) await ctx.db.delete(session._id);
        if (await ctx.db.get(userId)) await ctx.db.delete(userId);
      }
      await ctx.db.delete(profile._id);
      deleted++;
    }
    // Sends older than an hour no longer count towards the limit.
    const oldSends = await ctx.db.query("codeSends").order("asc").take(500);
    for (const send of oldSends) {
      if (send.sentAt < Date.now() - HOUR_MS) await ctx.db.delete(send._id);
    }
    return { deleted };
  }
});
