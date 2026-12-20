/**
 * Stock Finance, super admin side (work package 1): the company settings, the per-shop switch and
 * fee overrides, and who the finance agents are.
 *
 *  - Stock Finance is off for every reseller shop until the super admin switches it on for that
 *    shop. A shop that is off sees nothing of it: every shop and financier function answers
 *    "not found" (requireEnabledShop), so the feature cannot be discovered by trying.
 *  - Switching a shop off stops new invitations and purchases; units already in stock keep selling
 *    and settling (later work packages).
 *  - Finance agents are staff the super admin marks on their membership. Only they will handle
 *    wallet withdrawals and mark top-ups and purchases received.
 *
 * Every change is written to the audit log with the values before and after.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { APP_ROLES, requireTenantMembership } from "./lib/auth";
import {
  DEFAULT_SETTINGS,
  DEFAULT_SPLIT,
  DEFAULT_TERMS,
  effectiveForShop,
  validateSettings,
  validateShopInviteLimit,
  validateShopRate,
  type StockFinanceSettings
} from "./lib/stockFinance";

type Ctx = QueryCtx | MutationCtx;

/** The answer for a shop where Stock Finance is off, or that is not a shop: the same as for something that does not exist. */
export const NOT_FOUND = "Not found.";
const REASON_MAX = 500;

/** The company's Stock Finance settings: the saved ones, or the defaults if none were saved. */
export async function loadSettings(ctx: Ctx, tenantId: Id<"tenants">): Promise<StockFinanceSettings> {
  const row = await ctx.db.query("stockFinanceSettings").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).unique();
  if (!row) return { ...DEFAULT_SETTINGS };
  return {
    startingCap: row.startingCap,
    maxCap: row.maxCap,
    daysPerLevel: row.daysPerLevel,
    serviceFeeBps: row.serviceFeeBps,
    warehousingFeeBps: row.warehousingFeeBps,
    inviteLimit: row.inviteLimit,
    returnWindowDays: row.returnWindowDays,
    recallNoticeHours: row.recallNoticeHours,
    minTopUpMinor: row.minTopUpMinor,
    topUpCapMinor: row.topUpCapMinor ?? null,
    withdrawalWorkingDays: row.withdrawalWorkingDays
  };
}

async function shopRow(ctx: Ctx, tenantId: Id<"tenants">, shopUserId: Id<"userProfiles">) {
  return await ctx.db
    .query("stockFinanceShops")
    .withIndex("by_tenant_shop", (q) => q.eq("tenantId", tenantId).eq("shopUserId", shopUserId))
    .unique();
}

async function resellerMembership(ctx: Ctx, tenantId: Id<"tenants">, userId: Id<"userProfiles">) {
  const m = await ctx.db
    .query("memberships")
    .withIndex("by_user_tenant", (q) => q.eq("userId", userId).eq("tenantId", tenantId))
    .unique();
  return m && m.role === "reseller" ? m : null;
}

/**
 * For every shop and financier function in later work packages: the shop must be an active
 * reseller with Stock Finance switched on. Anything else is "not found".
 */
export async function requireEnabledShop(ctx: Ctx, tenantId: Id<"tenants">, shopUserId: Id<"userProfiles">) {
  const membership = await resellerMembership(ctx, tenantId, shopUserId);
  const row = await shopRow(ctx, tenantId, shopUserId);
  if (!membership || membership.status !== "active" || !row?.enabled) throw new ConvexError(NOT_FOUND);
  const settings = await loadSettings(ctx, tenantId);
  return { membership, row, settings, rates: effectiveForShop(settings, row) };
}

/**
 * Every new financier starts on the standard agreement: 50/50 of each unit's margin between the
 * financier and the shop, with the standard terms. The shop owner can send a changed version for
 * them to accept.
 */
export async function ensureDefaultAgreement(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  shopUserId: Id<"userProfiles">,
  financierUserId: Id<"userProfiles">,
  createdBy: string
) {
  const existing = await ctx.db.query("financingAgreements").withIndex("by_financier_version", (q) => q.eq("financierUserId", financierUserId)).first();
  if (existing) return existing._id;
  return await ctx.db.insert("financingAgreements", {
    tenantId, shopUserId, financierUserId, version: 1, split: DEFAULT_SPLIT, termsText: DEFAULT_TERMS, createdAt: Date.now(), createdBy
  });
}

/** The caller must be a finance agent of this company (the super admin set the flag on them). */
export async function requireFinanceAgent(ctx: Ctx, tenantId: Id<"tenants">) {
  const access = await requireTenantMembership(ctx, tenantId);
  if (!access.membership.financeAgent || access.membership.role === "stock_financier") {
    throw new ConvexError("Only finance agents can do this. The super admin chooses them under Stock Finance.");
  }
  return access;
}

async function requireSuperAdmin(ctx: Ctx, tenantId: Id<"tenants">) {
  return await requireTenantMembership(ctx, tenantId, ["super_admin"]);
}

function overridesOf(row: Doc<"stockFinanceShops"> | null) {
  return {
    serviceFeeBps: row?.serviceFeeBps ?? null,
    warehousingFeeBps: row?.warehousingFeeBps ?? null,
    inviteLimit: row?.inviteLimit ?? null
  };
}

/** Stock Finance page (super admin): the settings in force and the defaults beside them. */
export const settings = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { tenant } = await requireSuperAdmin(ctx, args.tenantId);
    const row = await ctx.db.query("stockFinanceSettings").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).unique();
    return {
      settings: await loadSettings(ctx, args.tenantId),
      defaults: DEFAULT_SETTINGS,
      saved: Boolean(row),
      updatedAt: row?.updatedAt ?? null,
      currency: tenant.defaultCurrency
    };
  }
});

export const updateSettings = mutation({
  args: {
    tenantId: v.id("tenants"),
    startingCap: v.number(),
    maxCap: v.number(),
    daysPerLevel: v.number(),
    serviceFeeBps: v.number(),
    warehousingFeeBps: v.number(),
    inviteLimit: v.number(),
    returnWindowDays: v.number(),
    recallNoticeHours: v.number(),
    minTopUpMinor: v.number(),
    topUpCapMinor: v.union(v.number(), v.null()),
    withdrawalWorkingDays: v.number()
  },
  handler: async (ctx, args) => {
    const { profile } = await requireSuperAdmin(ctx, args.tenantId);
    const { tenantId, ...input } = args;
    const next = validateSettings(input);
    const before = await loadSettings(ctx, tenantId);
    const row = await ctx.db.query("stockFinanceSettings").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).unique();
    const fields = { ...next, topUpCapMinor: next.topUpCapMinor ?? undefined, updatedAt: Date.now(), updatedBy: profile.authSubject };
    if (row) await ctx.db.replace(row._id, { tenantId, ...fields });
    else await ctx.db.insert("stockFinanceSettings", { tenantId, ...fields });
    await recordAudit(ctx, profile, {
      tenantId,
      action: "stock_finance.settings_changed",
      entityType: "stockFinanceSettings",
      entityId: row?._id ?? tenantId,
      summary: "Stock Finance settings changed.",
      metadata: { before, after: next }
    });
    return { ok: true };
  }
});

/** Every reseller shop, with whether Stock Finance is on for it and its own rates, if any. */
export const shops = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx, args.tenantId);
    const settings = await loadSettings(ctx, args.tenantId);
    const resellers = await ctx.db
      .query("memberships")
      .withIndex("by_tenant_role", (q) => q.eq("tenantId", args.tenantId).eq("role", "reseller"))
      .collect();
    const out = [];
    for (const m of resellers) {
      const profile = await ctx.db.get(m.userId);
      const row = await shopRow(ctx, args.tenantId, m.userId);
      const financiers = (
        await ctx.db
          .query("memberships")
          .withIndex("by_tenant_manager", (q) => q.eq("tenantId", args.tenantId).eq("managerUserId", m.userId))
          .collect()
      ).filter((f) => f.role === "stock_financier" && f.status === "active").length;
      out.push({
        shopUserId: m.userId,
        name: profile?.displayName ?? "Unknown",
        email: profile?.email ?? "",
        membershipStatus: m.status,
        enabled: Boolean(row?.enabled),
        overrides: overridesOf(row),
        effective: effectiveForShop(settings, row),
        financiers,
        reason: row?.reason ?? "",
        changedAt: row?.changedAt ?? null
      });
    }
    return out.sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name));
  }
});

/** Switches Stock Finance on or off for one reseller shop. A reason is kept with the change. */
export const setShopEnabled = mutation({
  args: { tenantId: v.id("tenants"), shopUserId: v.id("userProfiles"), enabled: v.boolean(), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { profile } = await requireSuperAdmin(ctx, args.tenantId);
    const membership = await resellerMembership(ctx, args.tenantId, args.shopUserId);
    if (!membership) throw new ConvexError("Stock Finance can only be switched on for a reseller shop.");
    if (args.enabled && membership.status !== "active") throw new ConvexError("This reseller's access is not active. Restore it first.");
    const reason = args.reason?.trim().slice(0, REASON_MAX) || undefined;
    const row = await shopRow(ctx, args.tenantId, args.shopUserId);
    if (row?.enabled === args.enabled) return { changed: false };
    const now = Date.now();
    const id = row
      ? (await ctx.db.patch(row._id, { enabled: args.enabled, reason, changedAt: now, changedBy: profile.authSubject }), row._id)
      : await ctx.db.insert("stockFinanceShops", {
          tenantId: args.tenantId, shopUserId: args.shopUserId, enabled: args.enabled, reason, changedAt: now, changedBy: profile.authSubject
        });
    const shop = await ctx.db.get(args.shopUserId);
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: args.enabled ? "stock_finance.enabled" : "stock_finance.disabled",
      entityType: "stockFinanceShops",
      entityId: id,
      summary: `Stock Finance switched ${args.enabled ? "on" : "off"} for ${shop?.displayName ?? "a shop"}${reason ? `: ${reason}` : "."}`,
      metadata: { before: { enabled: Boolean(row?.enabled) }, after: { enabled: args.enabled }, reason }
    });
    return { changed: true };
  }
});

/** One shop's own fee rates and invite limit; null means "use the company setting". */
export const setShopOverrides = mutation({
  args: {
    tenantId: v.id("tenants"),
    shopUserId: v.id("userProfiles"),
    serviceFeeBps: v.union(v.number(), v.null()),
    warehousingFeeBps: v.union(v.number(), v.null()),
    inviteLimit: v.union(v.number(), v.null())
  },
  handler: async (ctx, args) => {
    const { profile } = await requireSuperAdmin(ctx, args.tenantId);
    if (!(await resellerMembership(ctx, args.tenantId, args.shopUserId))) throw new ConvexError("Only a reseller shop has Stock Finance settings.");
    const next = {
      serviceFeeBps: validateShopRate(args.serviceFeeBps, "The service fee"),
      warehousingFeeBps: validateShopRate(args.warehousingFeeBps, "The warehousing fee"),
      inviteLimit: validateShopInviteLimit(args.inviteLimit)
    };
    const row = await shopRow(ctx, args.tenantId, args.shopUserId);
    const before = overridesOf(row);
    const fields = {
      serviceFeeBps: next.serviceFeeBps ?? undefined,
      warehousingFeeBps: next.warehousingFeeBps ?? undefined,
      inviteLimit: next.inviteLimit ?? undefined,
      changedAt: Date.now(),
      changedBy: profile.authSubject
    };
    const id = row
      ? (await ctx.db.patch(row._id, fields), row._id)
      : await ctx.db.insert("stockFinanceShops", { tenantId: args.tenantId, shopUserId: args.shopUserId, enabled: false, ...fields });
    const shop = await ctx.db.get(args.shopUserId);
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "stock_finance.shop_rates_changed",
      entityType: "stockFinanceShops",
      entityId: id,
      summary: `Stock Finance rates for ${shop?.displayName ?? "a shop"} changed.`,
      metadata: { before, after: next }
    });
    return { ok: true };
  }
});

/** Staff the super admin can make finance agents, and who already is one. */
export const financeAgentChoices = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx, args.tenantId);
    const members = await ctx.db.query("memberships").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).collect();
    const out = [];
    for (const m of members) {
      if (m.status !== "active" || m.role === "stock_financier") continue;
      const profile = await ctx.db.get(m.userId);
      out.push({ membershipId: m._id, name: profile?.displayName ?? "Unknown", email: profile?.email ?? "", role: m.role, financeAgent: Boolean(m.financeAgent) });
    }
    return out.sort((a, b) => Number(b.financeAgent) - Number(a.financeAgent) || a.name.localeCompare(b.name));
  }
});

export const setFinanceAgent = mutation({
  args: { membershipId: v.id("memberships"), on: v.boolean() },
  handler: async (ctx, args) => {
    const target = await ctx.db.get(args.membershipId);
    if (!target) throw new ConvexError("Staff member not found.");
    const { profile } = await requireSuperAdmin(ctx, target.tenantId);
    if (target.role === "stock_financier") throw new ConvexError("A stock financier cannot be a finance agent.");
    if (args.on && target.status !== "active") throw new ConvexError("This person's access is not active.");
    if (Boolean(target.financeAgent) === args.on) return { changed: false };
    await ctx.db.patch(target._id, { financeAgent: args.on ? true : undefined });
    const person = await ctx.db.get(target.userId);
    await recordAudit(ctx, profile, {
      tenantId: target.tenantId,
      action: args.on ? "stock_finance.finance_agent_added" : "stock_finance.finance_agent_removed",
      entityType: "memberships",
      entityId: target._id,
      summary: `${person?.displayName ?? "A staff member"} ${args.on ? "is now" : "is no longer"} a finance agent.`,
      metadata: { before: { financeAgent: Boolean(target.financeAgent) }, after: { financeAgent: args.on } }
    });
    return { changed: true };
  }
});

/**
 * For the menu: what of Stock Finance the signed-in member may see. A reseller sees their shop's
 * Stock Finance only when it is switched on.
 */
export const myAccess = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { membership, profile } = await requireTenantMembership(ctx, args.tenantId, APP_ROLES);
    let shopEnabled = false;
    if (membership.role === "reseller") shopEnabled = Boolean((await shopRow(ctx, args.tenantId, profile._id))?.enabled);
    return {
      shopEnabled,
      financier: membership.role === "stock_financier",
      financeAgent: Boolean(membership.financeAgent) && membership.role !== "stock_financier",
      superAdmin: membership.role === "super_admin"
    };
  }
});
