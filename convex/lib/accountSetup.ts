/**
 * Keeps a person's userProfile in step with their login.
 *
 * A new account starts "pending verification": it exists so the code can be sent, but it cannot
 * be signed in to until the code from its email or SMS is typed. Only then are staff invitations
 * for that email turned into access. Pending accounts nobody finishes are deleted after an hour
 * (see convex/verification.ts), so nobody can hold an email or number they do not own.
 */
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { acceptInvites, assertSignUpAllowed } from "../access";
import { normaliseLoginId } from "./identifier";

export type AccountEvent = {
  userId: Id<"users">;
  existingUserId: Id<"users"> | null;
  /** "credentials" at sign-up, "email" when a code is sent, "verification" when the code is right. */
  type: string;
  profile: Record<string, unknown>;
};

export async function saveAccountProfile(ctx: MutationCtx, { userId, existingUserId, type, profile }: AccountEvent) {
  const authSubject = String(userId);
  const existing = await ctx.db
    .query("userProfiles")
    .withIndex("by_auth_subject", (q) => q.eq("authSubject", authSubject))
    .unique();

  const login = normaliseLoginId(typeof profile.email === "string" ? profile.email : undefined);
  const email = login?.kind === "email" ? login.value : undefined;
  const loginPhone = login?.kind === "phone" ? login.value : undefined;
  const suppliedName = typeof profile.name === "string" && profile.name.trim() ? profile.name.trim() : undefined;

  if (existing) {
    await ctx.db.patch(existing._id, {
      ...(email ? { email } : {}),
      ...(loginPhone && !existing.phone ? { phone: loginPhone } : {}),
      // A name the person set on their profile page wins over the sign-in form.
      ...(suppliedName && !existing.profileUpdatedAt ? { displayName: suppliedName } : {}),
      updatedAt: Date.now()
    });
    if (type === "verification") {
      if (existing.pendingVerification) await ctx.db.patch(existing._id, { pendingVerification: undefined });
      await acceptInvites(ctx, (await ctx.db.get(existing._id))!);
    }
    return;
  }

  // A brand-new account: only invited staff (or anyone, if public sign-up is on). Refusing
  // here undoes the whole sign-up, so no account is left behind.
  if (existingUserId === null) await assertSignUpAllowed(ctx, email);
  await ctx.db.insert("userProfiles", {
    authSubject,
    email,
    phone: loginPhone,
    displayName: suppliedName ?? email?.split("@")[0] ?? "Solar Switch user",
    status: "active",
    pendingVerification: type === "verification" ? undefined : true,
    createdAt: Date.now(),
    updatedAt: Date.now()
  });
}
