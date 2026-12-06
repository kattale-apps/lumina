/**
 * Referrals: sign-up links and the commission they earn.
 *
 * A member of staff who holds a Sales Academy certificate has a sign-up link
 * (solarswitchapp.com/sign-up?ref=CODE, the code being their certificate number). The sign-up page
 * reads the code from the link. Someone who creates a customer account through it is theirs for
 * life: every one of that customer's shop orders earns them the referral rate the super admin
 * sets, as a percentage of the order total at shop prices. Only the direct referrer earns.
 *
 * Only staff have codes: their accounts are made by the super admin, never through a link, and a
 * code comes with their certificate. A customer who joined through a link can share that same link
 * (their referrer's); everyone who joins through it belongs to the same member of staff.
 *
 * When commission is earned: today, when the super admin confirms the order (`orderStatusChanged`).
 * Once payment at checkout is integrated, call `accrueReferralCommission` when the payment
 * succeeds instead, and `reverseReferralCommission` when it is refunded.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { applyBps } from "./finance";

type Ctx = QueryCtx | MutationCtx;

/**
 * Codes are the person's initials and three digits, e.g. GN482 for Grace Namuli: easy to remember
 * and to read out. A staff member's code is also their certificate number. Each set of initials
 * has 900 three-digit codes; only once they are nearly all taken does a code get a fourth digit.
 * Codes given out on 2026-12-06 before codes were shortened have six digits; they keep working.
 */
const CODE_PATTERN = /^[A-Z]{1,3}\d{3,6}$/;

/** Up to three initials from a name, ignoring accents and anything that is not a letter. */
export function initialsOf(name: string) {
  const letters = name
    .normalize("NFD")
    .split(/\s+/)
    .map((part) => part.replace(/[^A-Za-z]/g, "").charAt(0).toUpperCase())
    .filter(Boolean);
  const picked = letters.length > 3 ? [letters[0], letters[1], letters[letters.length - 1]] : letters;
  return picked.join("") || "SS";
}

export function newReferralCode(name: string, digits: 3 | 4 = 3) {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  // 100–999 (or 1000–9999): never a leading zero to drop.
  const low = digits === 3 ? 100 : 1000;
  return `${initialsOf(name)}${low + (bytes[0] % (low * 9))}`;
}

/** Whether a certificate number is already in the referral code form. */
export function isReferralCode(text: string) {
  return CODE_PATTERN.test(text);
}

/** A code as typed or taken from a link, or null when it cannot be one. */
export function normaliseReferralCode(raw: string | null | undefined) {
  const code = (raw ?? "").toUpperCase().replace(/[\s-]/g, "");
  return CODE_PATTERN.test(code) ? code : null;
}

async function activeMembership(ctx: Ctx, tenantId: Id<"tenants">, userId: Id<"userProfiles">) {
  const m = await ctx.db
    .query("memberships")
    .withIndex("by_user_tenant", (q) => q.eq("userId", userId).eq("tenantId", tenantId))
    .unique();
  return m && m.status === "active" ? m : null;
}

/**
 * The code, if people can join through it. A link keeps working for good, even after the member
 * of staff is suspended or leaves: what they earned through it is still theirs. Only a code
 * replaced when an old-style certificate was renumbered stops working.
 */
export async function usableCode(ctx: Ctx, raw: string | null | undefined) {
  const code = normaliseReferralCode(raw);
  if (!code) return null;
  const row = await ctx.db.query("referralCodes").withIndex("by_code", (q) => q.eq("code", code)).unique();
  return row && row.status === "active" ? row : null;
}

export async function referralOf(ctx: Ctx, userId: Id<"userProfiles">) {
  return await ctx.db.query("referrals").withIndex("by_referred", (q) => q.eq("referredUserId", userId)).unique();
}

/** The member of staff who earns from sign-ups through a code (older codes store them as creditUserId). */
export function codeUser(row: Doc<"referralCodes">) {
  return (row.userId ?? row.creditUserId)!;
}

/** A member of staff's current code. */
export async function codeOf(ctx: Ctx, tenantId: Id<"tenants">, userId: Id<"userProfiles">) {
  const rows = await ctx.db
    .query("referralCodes")
    .withIndex("by_tenant_user", (q) => q.eq("tenantId", tenantId).eq("userId", userId))
    .collect();
  const current = rows.find((r) => r.status === "active");
  if (current) return current;
  // An older code, made before the userId field: the staff member's own, not a customer's copy.
  const older = await ctx.db
    .query("referralCodes")
    .withIndex("by_tenant_owner", (q) => q.eq("tenantId", tenantId).eq("ownerUserId", userId))
    .collect();
  return older.find((r) => r.status === "active" && r.userId === undefined && r.kind !== "customer") ?? null;
}

/**
 * A code for this name that no link uses yet: three digits, unless 50 random tries all find
 * codes already taken (most of these initials' 900 are in use), then four.
 */
export async function freeCode(ctx: Ctx, name: string) {
  for (let tries = 0; ; tries++) {
    const code = newReferralCode(name, tries < 50 ? 3 : 4);
    const taken = await ctx.db.query("referralCodes").withIndex("by_code", (q) => q.eq("code", code)).unique();
    if (!taken) return code;
  }
}

/**
 * A certificate holder's code. It is the certificate number; a certificate numbered before
 * numbers became codes (test certificates, SSA-2026-00001) is given a new number here.
 */
export async function ensureStaffCode(ctx: MutationCtx, certificate: Doc<"academyCertificates">) {
  const existing = await codeOf(ctx, certificate.tenantId, certificate.userId);
  if (existing && existing.code === certificate.number) {
    if (existing.userId === undefined) await ctx.db.patch(existing._id, { userId: certificate.userId });
    return existing;
  }
  let code = certificate.number;
  if (!isReferralCode(code) || (await ctx.db.query("referralCodes").withIndex("by_code", (q) => q.eq("code", code)).unique())) {
    code = await freeCode(ctx, certificate.holderName);
    await ctx.db.patch(certificate._id, { number: code });
  }
  if (existing) await ctx.db.patch(existing._id, { status: "revoked" });
  const id = await ctx.db.insert("referralCodes", {
    tenantId: certificate.tenantId,
    code,
    userId: certificate.userId,
    status: "active",
    createdAt: Date.now()
  });
  return (await ctx.db.get(id))!;
}

/**
 * Records that a new customer joined through a link. Quietly does nothing when the code is
 * unusable, the person was already referred (the first link wins, for life), is staff of the
 * company (staff never join through a link), or would be referring themselves.
 */
export async function recordReferral(ctx: MutationCtx, tenantId: Id<"tenants">, profile: Doc<"userProfiles">, raw: string | null | undefined) {
  const code = await usableCode(ctx, raw);
  if (!code || code.tenantId !== tenantId) return null;
  const referrer = codeUser(code);
  if (referrer === profile._id) return null;
  if (await referralOf(ctx, profile._id)) return null;
  if (await activeMembership(ctx, tenantId, profile._id)) return null;
  return await ctx.db.insert("referrals", {
    tenantId,
    referredUserId: profile._id,
    referrerUserId: referrer,
    codeId: code._id,
    createdAt: Date.now()
  });
}

export async function referralRate(ctx: Ctx, tenantId: Id<"tenants">) {
  const row = await ctx.db
    .query("operationsSettings")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .unique();
  return row?.referralBps ?? 0;
}

async function commissionFor(ctx: Ctx, orderId: Id<"shopOrders">) {
  return await ctx.db.query("referralCommissions").withIndex("by_order", (q) => q.eq("orderId", orderId)).unique();
}

/** The referral behind an order: the customer who placed it from their own account was referred. */
async function referralForOrder(ctx: Ctx, order: Doc<"shopOrders">) {
  if (!order.customerAccountId) return null;
  const account = await ctx.db.get(order.customerAccountId);
  return account ? await referralOf(ctx, account.userId) : null;
}

/** Earns the referrer their commission on an order, once. Confirming a reversed order again restores it. */
export async function accrueReferralCommission(ctx: MutationCtx, order: Doc<"shopOrders">) {
  const existing = await commissionFor(ctx, order._id);
  if (existing) {
    if (existing.status === "cancelled" && existing.cancelledByOrder) {
      await ctx.db.patch(existing._id, { status: "accrued", cancelledByOrder: undefined, cancelReason: undefined });
    } else if (existing.paidOnCancelledOrder) {
      await ctx.db.patch(existing._id, { paidOnCancelledOrder: undefined });
    }
    return existing._id;
  }
  const referral = await referralForOrder(ctx, order);
  if (!referral) return null;
  const rateBps = await referralRate(ctx, order.tenantId);
  if (rateBps <= 0) return null;
  return await ctx.db.insert("referralCommissions", {
    tenantId: order.tenantId,
    orderId: order._id,
    referralId: referral._id,
    referrerUserId: referral.referrerUserId,
    referredUserId: referral.referredUserId,
    currency: order.currency,
    baseMinor: order.totalMinor,
    rateBps,
    amountMinor: applyBps(order.totalMinor, rateBps),
    status: "accrued",
    createdAt: Date.now()
  });
}

/** The order no longer stands: an unpaid commission is cancelled; a paid one is flagged to recover. */
export async function reverseReferralCommission(ctx: MutationCtx, order: Doc<"shopOrders">, reason: string) {
  const existing = await commissionFor(ctx, order._id);
  if (!existing) return;
  if (existing.status === "accrued" || existing.status === "approved") {
    await ctx.db.patch(existing._id, { status: "cancelled", cancelledByOrder: true, cancelReason: reason });
  } else if (existing.status === "paid") {
    await ctx.db.patch(existing._id, { paidOnCancelledOrder: true });
  }
}

/** Called whenever a shop order's status changes. */
export async function orderStatusChanged(ctx: MutationCtx, order: Doc<"shopOrders">, status: Doc<"shopOrders">["status"]) {
  if (status === "confirmed") await accrueReferralCommission(ctx, order);
  else await reverseReferralCommission(ctx, order, status === "cancelled" ? "Order cancelled." : "Order no longer confirmed.");
}
