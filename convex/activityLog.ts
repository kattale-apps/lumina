/**
 * The activity log (super admin): every recorded action in the company, newest first, with who
 * did it and when, filterable by category, person, brand, dates and words. Sign-ins are recorded
 * here too, once per sign-in session.
 */
import { getAuthSessionId } from "@convex-dev/auth/server";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { ACTIVITY_CATEGORIES, actionLabel, categoryOf } from "./lib/activityCategories";
import { requireTenantMembership, requireUserProfile } from "./lib/auth";
import { brandCovered, brandKey } from "./lib/brands";

const ADMINS = ["super_admin"] as const;

/** The product an event is about, when there is one (for its brand). */
async function productIdOf(ctx: QueryCtx, e: Doc<"auditEvents">): Promise<Id<"products"> | null> {
  if (e.entityType === "products" || e.entityType === "supplierCosts") return ctx.db.normalizeId("products", e.entityId);
  if (e.entityType === "stockMovements") {
    const id = ctx.db.normalizeId("stockMovements", e.entityId);
    return id ? ((await ctx.db.get(id))?.productId ?? null) : null;
  }
  return null;
}

export const activity = query({
  args: {
    tenantId: v.id("tenants"),
    category: v.optional(v.string()),
    actorUserId: v.optional(v.id("userProfiles")),
    brand: v.optional(v.string()),
    search: v.optional(v.string()),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    paginationOpts: paginationOptsValidator
  },
  handler: async (ctx, args) => {
    await requireTenantMembership(ctx, args.tenantId, ADMINS);
    const { from, to } = args;
    const page = await ctx.db
      .query("auditEvents")
      .withIndex("by_tenant_time", (q) => {
        const base = q.eq("tenantId", args.tenantId);
        if (from !== undefined && to !== undefined) return base.gte("occurredAt", from).lt("occurredAt", to);
        if (from !== undefined) return base.gte("occurredAt", from);
        if (to !== undefined) return base.lt("occurredAt", to);
        return base;
      })
      .order("desc")
      .paginate({ ...args.paginationOpts, numItems: Math.min(Math.max(args.paginationOpts.numItems, 1), 500) });

    const people = new Map<string, { name: string; role: string | null }>();
    const personOf = async (id: Id<"userProfiles"> | undefined) => {
      if (!id) return { name: "System", role: null };
      if (!people.has(id)) {
        const p = await ctx.db.get(id);
        const m = await ctx.db.query("memberships").withIndex("by_user_tenant", (q) => q.eq("userId", id).eq("tenantId", args.tenantId)).unique();
        people.set(id, { name: p?.displayName || p?.email || p?.phone || "Unknown", role: m?.role ?? null });
      }
      return people.get(id)!;
    };
    const products = new Map<string, Doc<"products"> | null>();
    const productOf = async (id: Id<"products"> | null) => {
      if (!id) return null;
      if (!products.has(id)) products.set(id, await ctx.db.get(id));
      return products.get(id) ?? null;
    };

    const words = args.search?.trim().toLowerCase() ?? "";
    const brand = args.brand ? brandKey(args.brand) : "";
    const rows = [];
    for (const e of page.page) {
      const category = categoryOf(e.action);
      if (args.category && category !== args.category) continue;
      if (args.actorUserId && e.actorUserId !== args.actorUserId) continue;
      const product = await productOf(await productIdOf(ctx, e));
      if (brand && !(product && brandCovered([brand], product.brand))) continue;
      const by = await personOf(e.actorUserId);
      if (words && ![e.summary, e.action, by.name, product?.brand ?? "", product?.name ?? ""].some((t) => t.toLowerCase().includes(words))) continue;
      rows.push({
        id: e._id,
        at: e.occurredAt,
        category,
        action: e.action,
        label: actionLabel(e.action),
        summary: e.summary,
        by: by.name,
        byRole: by.role,
        brand: product?.brand ?? null,
        product: product ? product.name : null,
        details: e.metadata === undefined ? null : JSON.stringify(e.metadata, null, 2)
      });
    }
    return { ...page, page: rows };
  }
});

/** What the filters offer: the categories, everyone in the company (past members too) and the brands. */
export const filters = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requireTenantMembership(ctx, args.tenantId, ADMINS);
    const memberships = await ctx.db.query("memberships").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).collect();
    const people = [];
    for (const m of memberships) {
      const p = await ctx.db.get(m.userId);
      if (p) people.push({ id: p._id, name: p.displayName || p.email || p.phone || "Unknown", role: m.role, active: m.status === "active" });
    }
    const brands = new Map<string, string>();
    for (const p of await ctx.db.query("products").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).collect()) {
      const key = brandKey(p.brand);
      if (key && !brands.has(key)) brands.set(key, p.brand.trim());
    }
    return {
      categories: ACTIVITY_CATEGORIES.map((c) => ({ key: c.key, label: c.label })),
      people: people.sort((a, b) => a.name.localeCompare(b.name)),
      brands: [...brands.values()].sort((a, b) => a.localeCompare(b))
    };
  }
});

/**
 * Records that the signed-in staff member signed in: once per sign-in session, in each company
 * they work in. Called by the workspace when it opens; later calls in the same session do nothing.
 */
export const noteSignIn = mutation({
  args: { device: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const sessionId = await getAuthSessionId(ctx);
    if (!sessionId) return { recorded: false };
    const { profile } = await requireUserProfile(ctx);
    const seen = await ctx.db.query("auditEvents").withIndex("by_entity", (q) => q.eq("entityType", "authSessions").eq("entityId", sessionId)).first();
    if (seen) return { recorded: false };
    const memberships = await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", profile._id)).collect();
    const device = args.device?.trim().slice(0, 80) || null;
    const name = profile.displayName || profile.email || profile.phone || "Someone";
    const now = Date.now();
    for (const m of memberships.filter((m) => m.status === "active")) {
      await ctx.db.insert("auditEvents", {
        tenantId: m.tenantId,
        actorUserId: profile._id,
        actorSubject: profile.authSubject,
        action: "auth.signed_in",
        entityType: "authSessions",
        entityId: sessionId,
        occurredAt: now,
        summary: `${name} signed in${device ? ` (${device})` : ""}.`
      });
    }
    return { recorded: memberships.length > 0 };
  }
});
