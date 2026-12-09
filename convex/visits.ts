/**
 * Visitor tracking: what people do on the public website and app (the shop, products, estimates,
 * requests), recorded against a random id kept in their browser, before they have an account.
 * When they sign in or sign up, that id is linked to their account and everything they did before
 * shows as theirs. Staff are not tracked here (their actions are in the audit log). Unlinked
 * history is deleted after 90 days.
 */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, type MutationCtx } from "./_generated/server";
import { findViewerProfile } from "./lib/auth";

export const VISIT_KINDS = {
  page: "Opened a page",
  product: "Viewed a product",
  add_to_order: "Added to order",
  order: "Placed an order",
  estimate: "Checked their power needs",
  quote_request: "Asked for a quote",
  item_request: "Asked for an item",
  signed_in: "Signed in",
  signed_up: "Signed up"
} as const;
type Kind = keyof typeof VISIT_KINDS;

const ID = /^[A-Za-z0-9-]{16,64}$/;
const KEEP_UNLINKED_MS = 90 * 24 * 3600 * 1000;

async function openCompany(ctx: MutationCtx) {
  const settings = await ctx.db.query("publicEstimatorSettings").withIndex("by_enabled", (q) => q.eq("enabled", true)).first();
  const tenant = settings ? await ctx.db.get(settings.tenantId) : null;
  return tenant && tenant.status === "active" ? tenant : null;
}

/** The signed-in person, unless they are staff of the company (staff are not tracked here). */
async function customerOf(ctx: MutationCtx, tenantId: Id<"tenants">) {
  const profile = (await findViewerProfile(ctx))?.profile ?? null;
  if (!profile) return { profile: null, staff: false };
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_user_tenant", (q) => q.eq("userId", profile._id).eq("tenantId", tenantId))
    .unique();
  return { profile, staff: Boolean(membership && membership.status === "active") };
}

async function visitorRow(ctx: MutationCtx, tenantId: Id<"tenants">, visitorId: string, device: string | undefined, now: number) {
  const row = await ctx.db.query("visitors").withIndex("by_visitor", (q) => q.eq("visitorId", visitorId)).unique();
  if (row) {
    await ctx.db.patch(row._id, { lastSeen: now, ...(device && !row.device ? { device } : {}) });
    return row;
  }
  const id = await ctx.db.insert("visitors", { tenantId, visitorId, device, firstSeen: now, lastSeen: now });
  return (await ctx.db.get(id))!;
}

export const record = mutation({
  args: {
    visitorId: v.string(),
    kind: v.string(),
    path: v.optional(v.string()),
    productId: v.optional(v.string()),
    label: v.optional(v.string()),
    device: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    if (!ID.test(args.visitorId) || !(args.kind in VISIT_KINDS) || args.kind.startsWith("signed")) return { recorded: false };
    const tenant = await openCompany(ctx);
    if (!tenant) return { recorded: false };
    const { profile, staff } = await customerOf(ctx, tenant._id);
    if (staff) return { recorded: false };
    const now = Date.now();
    const path = args.path?.slice(0, 120);
    const productId = args.productId ? ctx.db.normalizeId("products", args.productId) : null;
    const product = productId ? await ctx.db.get(productId) : null;
    if (product && product.tenantId !== tenant._id) return { recorded: false };

    // At most 30 events a minute from one visitor, and no repeat of the same thing within a minute.
    const recent = await ctx.db
      .query("visitorEvents")
      .withIndex("by_visitor_time", (q) => q.eq("visitorId", args.visitorId).gte("at", now - 60_000))
      .take(31);
    if (recent.length > 30) return { recorded: false };
    if (recent.some((e) => e.kind === args.kind && e.path === path && (e.productId ?? null) === (product?._id ?? null))) return { recorded: false };

    const visitor = await visitorRow(ctx, tenant._id, args.visitorId, args.device?.trim().slice(0, 80) || undefined, now);
    const userId = profile?._id ?? visitor.userId;
    const label = product ? `${product.brand} ${product.name}` : args.label?.trim().slice(0, 160) || undefined;
    await ctx.db.insert("visitorEvents", {
      tenantId: tenant._id, visitorId: args.visitorId, userId, kind: args.kind, path, productId: product?._id, label, at: now
    });
    return { recorded: true };
  }
});

/**
 * Links this browser's visitor id to the signed-in account: everything done before now shows as
 * theirs. Called by the app after sign-in; repeats do nothing.
 */
export const link = mutation({
  args: { visitorId: v.string(), device: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (!ID.test(args.visitorId)) return { linked: false };
    const tenant = await openCompany(ctx);
    if (!tenant) return { linked: false };
    const { profile, staff } = await customerOf(ctx, tenant._id);
    if (!profile || staff) return { linked: false };
    const now = Date.now();
    const visitor = await visitorRow(ctx, tenant._id, args.visitorId, args.device?.trim().slice(0, 80) || undefined, now);
    if (visitor.userId === profile._id) return { linked: false };
    await ctx.db.patch(visitor._id, { userId: profile._id, linkedAt: now });
    const events = await ctx.db.query("visitorEvents").withIndex("by_visitor_time", (q) => q.eq("visitorId", args.visitorId)).take(2000);
    for (const e of events) if (!e.userId) await ctx.db.patch(e._id, { userId: profile._id });
    // A new account (made in the last 15 minutes) is a sign-up; otherwise a sign-in.
    const kind: Kind = now - profile._creationTime < 15 * 60_000 ? "signed_up" : "signed_in";
    await ctx.db.insert("visitorEvents", {
      tenantId: tenant._id, visitorId: args.visitorId, userId: profile._id, kind, label: profile.displayName || profile.email || profile.phone || undefined, at: now
    });
    return { linked: true };
  }
});

/** Daily: history never linked to an account is deleted after 90 days. */
export const deleteOldUnlinked = internalMutation({
  args: {},
  handler: async (ctx) => {
    const before = Date.now() - KEEP_UNLINKED_MS;
    let deleted = 0;
    for (const e of await ctx.db.query("visitorEvents").withIndex("by_time", (q) => q.lt("at", before)).take(2000)) {
      if (e.userId) continue;
      await ctx.db.delete(e._id);
      deleted++;
    }
    for (const row of await ctx.db.query("visitors").withIndex("by_last_seen", (q) => q.lt("lastSeen", before)).take(500)) {
      if (!row.userId) await ctx.db.delete(row._id);
    }
    return { deleted };
  }
});

export type VisitorEvent = Doc<"visitorEvents">;
