/**
 * Referral links and referral commission: what each side sees and does. The rules are in
 * convex/lib/referral.ts.
 *
 * - Anyone: whose a typed referral code is (`lookup`).
 * - A certified member of staff: their link, who joined through it and what they earned.
 * - A customer who joined through a link: a copy of it to pass on.
 * - The super admin: the rate, every referral and commission, approving and paying them.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { findViewerProfile, requireTenantMembership } from "./lib/auth";
import { validateCommissionBps } from "./lib/finance";
import { codeOwnedBy, ensureStaffCode, freeCode, insertCode, referralOf, referralRate, usableCode } from "./lib/referral";
import { requireText } from "./lib/validation";
import { orderNumber } from "./shop";

type Ctx = QueryCtx | MutationCtx;

const ADMINS = ["super_admin"] as const;
const LISTED = 500;

async function nameOf(ctx: Ctx, cache: Map<string, string>, id: Id<"userProfiles"> | undefined) {
  if (!id) return null;
  if (!cache.has(id)) cache.set(id, (await ctx.db.get(id))?.displayName ?? "Unknown");
  return cache.get(id)!;
}

async function certificateOf(ctx: Ctx, tenantId: Id<"tenants">, userId: Id<"userProfiles">) {
  return await ctx.db
    .query("academyCertificates")
    .withIndex("by_tenant_user", (q) => q.eq("tenantId", tenantId).eq("userId", userId))
    .first();
}

// ------------------------------------------------------------------ public

/** Whose a typed referral code is, so the person signing up sees they typed it right. Null when it cannot be used. */
export const lookup = query({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const code = await usableCode(ctx, args.code);
    if (!code) return null;
    const owner = await ctx.db.get(code.ownerUserId);
    if (!owner || owner.status !== "active") return null;
    return { code: code.code, name: owner.displayName };
  }
});

// ------------------------------------------------------------------ staff

/** A certified member of staff's link, the people who joined through it and what they have earned. */
export const staffOverview = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { profile } = await requireTenantMembership(ctx, args.tenantId);
    const certified = Boolean(await certificateOf(ctx, args.tenantId, profile._id));
    const code = await codeOwnedBy(ctx, args.tenantId, profile._id, "staff");
    const names = new Map<string, string>();
    const referrals = await ctx.db
      .query("referrals")
      .withIndex("by_tenant_referrer", (q) => q.eq("tenantId", args.tenantId).eq("referrerUserId", profile._id))
      .order("desc")
      .take(LISTED);
    const commissions = await ctx.db
      .query("referralCommissions")
      .withIndex("by_tenant_referrer", (q) => q.eq("tenantId", args.tenantId).eq("referrerUserId", profile._id))
      .order("desc")
      .take(LISTED);
    const ordersBy = new Map<string, number>();
    for (const c of commissions) if (c.status !== "cancelled") ordersBy.set(c.referredUserId, (ordersBy.get(c.referredUserId) ?? 0) + 1);
    const people = [];
    for (const r of referrals) {
      people.push({
        // Name only: the referrer never sees a customer's phone, email or what they bought.
        name: (await nameOf(ctx, names, r.referredUserId)) ?? "",
        joinedAt: r.createdAt,
        sharedByName: await nameOf(ctx, names, r.sharedByUserId),
        orders: ordersBy.get(r.referredUserId) ?? 0
      });
    }
    const earned = [];
    for (const c of commissions) {
      const order = await ctx.db.get(c.orderId);
      earned.push({
        id: c._id,
        customerName: (await nameOf(ctx, names, c.referredUserId)) ?? "",
        orderNumber: order ? orderNumber(order) : "",
        currency: c.currency,
        baseMinor: c.baseMinor,
        rateBps: c.rateBps,
        amountMinor: c.amountMinor,
        status: c.status,
        createdAt: c.createdAt,
        paidAt: c.paidAt ?? null,
        paymentReference: c.paymentReference ?? null
      });
    }
    return {
      certified,
      code: code?.code ?? null,
      rateBps: await referralRate(ctx, args.tenantId),
      people,
      commissions: earned
    };
  }
});

/**
 * The signed-in member of staff's referral code: their certificate number. Certificates numbered
 * the old way get a new number the first time this is asked.
 */
export const staffLink = mutation({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { profile } = await requireTenantMembership(ctx, args.tenantId);
    const certificate = await certificateOf(ctx, args.tenantId, profile._id);
    if (!certificate) {
      throw new ConvexError("Your sign-up link comes with your Sales Academy certificate. Pass every module first.");
    }
    return { code: (await ensureStaffCode(ctx, certificate)).code };
  }
});

/**
 * One-off: gives every certificate numbered the old way (SSA-2026-00001) a number in the referral
 * code form, with its link. Safe to run again.
 * npx convex run referrals:renumberCertificates
 */
export const renumberCertificates = internalMutation({
  args: {},
  handler: async (ctx) => {
    const changed: string[] = [];
    for (const certificate of await ctx.db.query("academyCertificates").collect()) {
      const before = certificate.number;
      const code = await ensureStaffCode(ctx, certificate);
      if (code.code !== before) changed.push(`${before} → ${code.code}`);
    }
    return { changed };
  }
});

// ------------------------------------------------------------------ customers

async function viewer(ctx: Ctx) {
  const v = await findViewerProfile(ctx);
  return v?.profile && v.profile.status === "active" ? v.profile : null;
}

/** For a customer who joined through a link: who invited them and their own copy to pass on. */
export const customerShare = query({
  args: {},
  handler: async (ctx) => {
    const profile = await viewer(ctx);
    if (!profile) return null;
    const referral = await referralOf(ctx, profile._id);
    if (!referral) return null;
    const code = await codeOwnedBy(ctx, referral.tenantId, profile._id, "customer");
    const names = new Map<string, string>();
    const passedOn = await ctx.db
      .query("referrals")
      .withIndex("by_tenant_shared_by", (q) => q.eq("tenantId", referral.tenantId).eq("sharedByUserId", profile._id))
      .take(LISTED);
    return {
      referrerName: (await nameOf(ctx, names, referral.referrerUserId)) ?? "",
      code: code?.code ?? null,
      // The link still works only while the person it pays is active staff.
      canShare: Boolean(code ? await usableCode(ctx, code.code) : await stillShareable(ctx, referral)),
      joinedThroughYou: passedOn.length
    };
  }
});

async function stillShareable(ctx: Ctx, referral: Doc<"referrals">) {
  const original = await ctx.db.get(referral.codeId);
  return Boolean(original && (await usableCode(ctx, original.code)));
}

/** Makes the customer's copy of the link they joined through, the first time they ask. */
export const customerShareLink = mutation({
  args: {},
  handler: async (ctx) => {
    const profile = await viewer(ctx);
    if (!profile) throw new ConvexError("Please sign in first.");
    const referral = await referralOf(ctx, profile._id);
    if (!referral) throw new ConvexError("Only people who joined through a sign-up link can pass one on.");
    const existing = await codeOwnedBy(ctx, referral.tenantId, profile._id, "customer");
    if (existing) return { code: existing.code };
    if (!(await stillShareable(ctx, referral))) throw new ConvexError("This sign-up link is no longer active.");
    // The customer's own initials, so friends see whose link it is.
    const row = await insertCode(
      ctx,
      { tenantId: referral.tenantId, ownerUserId: profile._id, creditUserId: referral.referrerUserId, kind: "customer" },
      await freeCode(ctx, profile.displayName)
    );
    return { code: row.code };
  }
});

// ------------------------------------------------------------------ super admin

/** Every referral and referral commission, with the rate. Super admin only. */
export const adminOverview = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { profile } = await requireTenantMembership(ctx, args.tenantId, ADMINS);
    const names = new Map<string, string>();
    const referrals = await ctx.db
      .query("referrals")
      .withIndex("by_tenant_time", (q) => q.eq("tenantId", args.tenantId))
      .order("desc")
      .take(LISTED);
    const commissions = await ctx.db
      .query("referralCommissions")
      .withIndex("by_tenant_time", (q) => q.eq("tenantId", args.tenantId))
      .order("desc")
      .take(LISTED);
    const people = [];
    for (const r of referrals) {
      people.push({
        id: r._id,
        name: (await nameOf(ctx, names, r.referredUserId)) ?? "",
        referrerName: (await nameOf(ctx, names, r.referrerUserId)) ?? "",
        sharedByName: await nameOf(ctx, names, r.sharedByUserId),
        joinedAt: r.createdAt
      });
    }
    const rows = [];
    for (const c of commissions) {
      const order = await ctx.db.get(c.orderId);
      rows.push({
        id: c._id,
        referrerName: (await nameOf(ctx, names, c.referrerUserId)) ?? "",
        customerName: (await nameOf(ctx, names, c.referredUserId)) ?? "",
        orderNumber: order ? orderNumber(order) : "",
        currency: c.currency,
        baseMinor: c.baseMinor,
        rateBps: c.rateBps,
        amountMinor: c.amountMinor,
        status: c.status,
        paidOnCancelledOrder: c.paidOnCancelledOrder ?? false,
        createdAt: c.createdAt,
        paymentReference: c.paymentReference ?? null,
        cancelReason: c.cancelReason ?? null,
        // Nobody approves or pays their own commission.
        canDecide: c.referrerUserId !== profile._id
      });
    }
    return { rateBps: await referralRate(ctx, args.tenantId), referrals: people, commissions: rows };
  }
});

export const setRate = mutation({
  args: { tenantId: v.id("tenants"), referralBps: v.number() },
  handler: async (ctx, args) => {
    const { profile } = await requireTenantMembership(ctx, args.tenantId, ADMINS);
    const bps = validateCommissionBps(args.referralBps);
    const existing = await ctx.db
      .query("operationsSettings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .unique();
    const before = existing?.referralBps ?? 0;
    const stamp = { updatedAt: Date.now(), updatedBy: profile.authSubject };
    if (existing) await ctx.db.patch(existing._id, { referralBps: bps, ...stamp });
    else await ctx.db.insert("operationsSettings", { tenantId: args.tenantId, commissionBps: 0, referralBps: bps, ...stamp });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "referrals.rate_set",
      entityType: "operationsSettings",
      entityId: args.tenantId,
      summary: `Referral commission changed from ${before / 100}% to ${bps / 100}% of shop prices. Applies to orders confirmed from now on.`,
      metadata: { before, after: bps }
    });
    return { ok: true };
  }
});

export const decide = mutation({
  args: {
    commissionId: v.id("referralCommissions"),
    action: v.union(v.literal("approve"), v.literal("pay"), v.literal("cancel")),
    paymentReference: v.optional(v.string()),
    reason: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    const commission = await ctx.db.get(args.commissionId);
    if (!commission) throw new ConvexError("Commission not found.");
    const { profile } = await requireTenantMembership(ctx, commission.tenantId, ADMINS);
    if (commission.referrerUserId === profile._id) {
      throw new ConvexError("You cannot approve, pay or cancel your own commission.");
    }
    const now = Date.now();
    if (args.action === "approve") {
      if (commission.status !== "accrued") throw new ConvexError("Only an accrued commission can be approved.");
      await ctx.db.patch(commission._id, { status: "approved", approvedAt: now, approvedBy: profile.authSubject });
    } else if (args.action === "pay") {
      if (commission.status !== "approved") throw new ConvexError("Approve the commission before paying it.");
      const paymentReference = requireText(args.paymentReference ?? "", "A payment reference", 80);
      await ctx.db.patch(commission._id, { status: "paid", paidAt: now, paidBy: profile.authSubject, paymentReference });
    } else {
      if (commission.status !== "accrued" && commission.status !== "approved") {
        throw new ConvexError("Only an unpaid commission can be cancelled.");
      }
      const reason = requireText(args.reason ?? "", "A reason", 300);
      // Cancelled by a person: confirming the order again does not bring it back.
      await ctx.db.patch(commission._id, { status: "cancelled", cancelledByOrder: undefined, cancelReason: reason });
    }
    await recordAudit(ctx, profile, {
      tenantId: commission.tenantId,
      action: `referral_commission.${args.action}`,
      entityType: "referralCommissions",
      entityId: commission._id,
      summary: `Referral commission ${args.action} (${commission.amountMinor} ${commission.currency} minor units).`,
      metadata: { reason: args.reason, paymentReference: args.paymentReference }
    });
    return { ok: true };
  }
});
