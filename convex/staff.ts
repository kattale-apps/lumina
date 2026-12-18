import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { recordAudit } from "./lib/audit";
import { AuthorizationError, requireTenantMembership } from "./lib/auth";
import {
  brandCovered,
  brandKey,
  DEFAULT_BRANDS,
  isLimitedRole,
  isSupplierRole,
  isTeamRole,
  managersOf,
  scopeFor,
  scopeForMembership,

  validManagerRole
} from "./lib/brandAccess";
import { normaliseEmail } from "./lib/validation";
import { appRole } from "./schema";
import { hiddenShopBrands } from "./shopBrands";

type Ctx = QueryCtx | MutationCtx;

/**
 * Who sees the staff list: the super admin (everyone), or a brand manager (their own team, to
 * look at only: the sales managers, sales agents and technicians the super admin assigned to
 * them). Anyone else is refused. Only the super admin creates, assigns and changes staff.
 */
async function requireStaffViewer(ctx: Ctx, tenantId: Id<"tenants">) {
  const access = await requireTenantMembership(ctx, tenantId);
  const { role } = access.membership;
  // Brand managers and distributors look at their own team.
  if (role !== "super_admin" && !isSupplierRole(role)) {
    throw new AuthorizationError("Your role does not permit this action.");
  }
  return { ...access, isAdmin: role === "super_admin" };
}

/** The team lead (brand manager or distributor) a membership's team belongs to, whatever their status. */
async function teamLeadOf(ctx: Ctx, membership: Doc<"memberships">) {
  if (!isTeamRole(membership.role)) return null;
  for (const manager of await managersOf(ctx, membership)) {
    if (isSupplierRole(manager.role)) return manager.userId;
  }
  return null;
}

/** Only the super admin creates, assigns and changes staff (brand managers included). */
async function requireSuperAdmin(ctx: Ctx, tenantId: Id<"tenants">) {
  return await requireTenantMembership(ctx, tenantId, ["super_admin"]);
}

/**
 * Loads a membership the super admin is changing. They may not edit their own membership; because
 * a super admin can only be changed by another super admin, a company is never left without one.
 */
async function loadManageableMembership(ctx: MutationCtx, membershipId: Id<"memberships">) {
  const target = await ctx.db.get(membershipId);
  if (!target) throw new ConvexError("Staff member not found.");
  const access = await requireSuperAdmin(ctx, target.tenantId);
  if (target.userId === access.profile._id) {
    throw new ConvexError("You cannot change your own access. Ask another super administrator.");
  }
  const targetProfile = await ctx.db.get(target.userId);
  return { ...access, actor: access.profile, target, targetLabel: targetProfile?.email ?? "user" };
}

async function activeMembership(ctx: Ctx, tenantId: Id<"tenants">, userId: Id<"userProfiles">) {
  const m = await ctx.db
    .query("memberships")
    .withIndex("by_user_tenant", (q) => q.eq("userId", userId).eq("tenantId", tenantId))
    .unique();
  return m && m.status === "active" ? m : null;
}

/** Checks the manager someone in `role` would report to (the super admin assigns them). */
async function checkManager(ctx: Ctx, tenantId: Id<"tenants">, role: string, managerUserId: Id<"userProfiles">) {
  const manager = await activeMembership(ctx, tenantId, managerUserId);
  if (!manager || !validManagerRole(role, manager.role)) {
    throw new ConvexError(
      role === "sales_agent"
        ? "A sales agent reports to an active sales manager, brand manager or distributor."
        : "Sales managers and technicians in a team report to an active brand manager or distributor."
    );
  }
  return manager;
}

/** Who is managing staff and what they may do: the Staff page uses it to shape itself. */
export const teamContext = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { membership } = await requireTenantMembership(ctx, args.tenantId);
    const scope = await scopeForMembership(ctx, membership);
    const isAdmin = membership.role === "super_admin";
    return {
      role: membership.role,
      isAdmin,
      // Only the super admin creates, assigns and changes staff; a brand manager looks at their team.
      canManage: isAdmin,
      brands: scope === null ? null : [...scope].sort(),
      roleOptions: isAdmin ? null : []
    };
  }
});

export const listStaff = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { profile, isAdmin } = await requireStaffViewer(ctx, args.tenantId);

    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .collect();

    const byUser = new Map(memberships.map((m) => [m.userId, m]));
    const above = (m: Doc<"memberships">) => {
      const parent = m.managerUserId ? byUser.get(m.managerUserId) ?? null : null;
      const grand = parent?.managerUserId ? byUser.get(parent.managerUserId) ?? null : null;
      return [parent, grand] as const;
    };
    const lead = (m: Doc<"memberships">) => {
      if (!isTeamRole(m.role)) return null;
      return above(m).find((x) => x && isSupplierRole(x.role))?.userId ?? null;
    };

    const staff = [];
    for (const membership of memberships) {
      const teamLead = lead(membership);
      // A brand manager or distributor sees themselves and their own team only.
      if (!isAdmin && membership.userId !== profile._id && teamLead !== profile._id) continue;
      const person = await ctx.db.get(membership.userId);
      const scope = scopeFor(membership, ...above(membership));
      staff.push({
        membershipId: membership._id,
        email: person?.email ?? "",
        displayName: person?.displayName ?? "Unknown user",
        userId: membership.userId,
        role: membership.role,
        status: membership.status,
        // Who they report to, and the brand manager whose team they are in.
        managerUserId: membership.managerUserId ?? null,
        teamLeadUserId: teamLead,
        // Product brands: what was chosen for them (null = the default), and what they see now
        // (null = every brand).
        brands: isLimitedRole(membership.role)
          ? { chosen: membership.allowedBrands ?? null, effective: scope ? [...scope].sort() : null }
          : null,
        canEditCatalogue: isSupplierRole(membership.role) || Boolean(membership.canEditCatalogue && teamLead),
        isSelf: membership.userId === profile._id
      });
    }
    return staff.sort((a, b) => a.displayName.localeCompare(b.displayName));
  }
});

/**
 * Gives an already-registered user access to the company, or invites the address. Super admin
 * only. Sales managers, sales agents and technicians can be assigned to a brand manager's team
 * (an agent can also report to a sales manager), and then see that brand manager's brands.
 */
export const grantAccess = mutation({
  args: {
    tenantId: v.id("tenants"),
    // Who gets access: an email address, or (for accounts made with a phone number only) the
    // account itself, as listed on the Users page.
    email: v.optional(v.string()),
    userId: v.optional(v.id("userProfiles")),
    role: appRole,
    managerUserId: v.optional(v.id("userProfiles"))
  },
  handler: async (ctx, args) => {
    const { profile: actor } = await requireSuperAdmin(ctx, args.tenantId);

    const byAccount = args.userId ? await ctx.db.get(args.userId) : null;
    if (args.userId && !byAccount) throw new ConvexError("That account no longer exists.");
    const email = byAccount ? (byAccount.email ?? "") : normaliseEmail(args.email ?? "");
    if (!byAccount && !email) throw new ConvexError("Email is required.");
    // How the person is named in the activity log and in messages.
    const label = byAccount ? byAccount.email || byAccount.phone || byAccount.displayName : email;

    const managerUserId = args.managerUserId;
    if (managerUserId) {
      if (!isTeamRole(args.role)) throw new ConvexError("Only sales managers, sales agents and technicians report to a manager.");
      await checkManager(ctx, args.tenantId, args.role, managerUserId);
    }

    const matches = byAccount
      ? [byAccount]
      : await ctx.db
          .query("userProfiles")
          .withIndex("by_email", (q) => q.eq("email", email))
          .take(2);
    if (matches.length === 0) {
      // No account yet: invite the address. Signing up with it gives this access straight away.
      const pending = (
        await ctx.db.query("staffInvites").withIndex("by_email", (q) => q.eq("email", email)).collect()
      ).find((i) => i.tenantId === args.tenantId && !i.acceptedAt);
      const inviteId = pending
        ? (await ctx.db.patch(pending._id, { role: args.role, managerUserId }), pending._id)
        : await ctx.db.insert("staffInvites", {
            tenantId: args.tenantId, email, role: args.role, managerUserId, createdAt: Date.now(), createdBy: actor.authSubject
          });
      await recordAudit(ctx, actor, {
        tenantId: args.tenantId,
        action: "membership.invited",
        entityType: "staffInvites",
        entityId: inviteId,
        summary: `${email} invited as ${args.role}.`
      });
      return { invited: true as const };
    }
    if (matches.length > 1) {
      throw new ConvexError(`More than one account uses ${label}; contact support.`);
    }
    const person = matches[0];
    if (person.status !== "active") {
      throw new ConvexError(`The account for ${label} is disabled.`);
    }

    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_user_tenant", (q) => q.eq("userId", person._id).eq("tenantId", args.tenantId))
      .unique();

    if (existing?.status === "active") {
      throw new ConvexError(`${label} already has access. Change their role from the staff list.`);
    }

    if (existing) {
      const before = { role: existing.role, status: existing.status, managerUserId: existing.managerUserId ?? null };
      await ctx.db.patch(existing._id, { role: args.role, status: "active", managerUserId });
      await recordAudit(ctx, actor, {
        tenantId: args.tenantId,
        action: "membership.reactivated",
        entityType: "memberships",
        entityId: existing._id,
        summary: `${label} given access as ${args.role}.`,
        metadata: { before, after: { role: args.role, status: "active", managerUserId: managerUserId ?? null } }
      });
      return { membershipId: existing._id };
    }

    const membershipId = await ctx.db.insert("memberships", {
      tenantId: args.tenantId,
      userId: person._id,
      role: args.role,
      status: "active",
      managerUserId,
      createdAt: Date.now(),
      createdBy: actor.authSubject
    });
    await recordAudit(ctx, actor, {
      tenantId: args.tenantId,
      action: "membership.granted",
      entityType: "memberships",
      entityId: membershipId,
      summary: `${label} granted ${args.role}.`,
      metadata: { after: { userId: person._id, role: args.role, status: "active", managerUserId: managerUserId ?? null } }
    });
    return { membershipId };
  }
});

export const changeRole = mutation({
  args: { membershipId: v.id("memberships"), role: appRole },
  handler: async (ctx, args) => {
    const { actor, target, targetLabel } = await loadManageableMembership(ctx, args.membershipId);
    if (target.role === args.role) return { changed: false };

    // Keep the manager only where the new role may report to them. In a brand team, people who
    // can no longer report to their sales manager move up to the brand manager.
    let managerUserId = target.managerUserId;
    if (managerUserId) {
      const manager = await activeMembership(ctx, target.tenantId, managerUserId);
      if (!manager || !validManagerRole(args.role, manager.role)) {
        const lead = await teamLeadOf(ctx, target);
        managerUserId = lead && isTeamRole(args.role) ? lead : undefined;
      }
    }
    const salesRole = args.role === "sales_manager" || args.role === "sales_agent";

    await ctx.db.patch(target._id, {
      role: args.role,
      managerUserId,
      ...(!isLimitedRole(args.role) ? { allowedBrands: undefined } : {}),
      ...(!salesRole ? { canEditCatalogue: undefined } : {})
    });
    await recordAudit(ctx, actor, {
      tenantId: target.tenantId,
      action: "membership.role_changed",
      entityType: "memberships",
      entityId: target._id,
      summary: `${targetLabel} changed from ${target.role} to ${args.role}.`,
      metadata: { before: { role: target.role }, after: { role: args.role } }
    });
    return { changed: true };
  }
});

/**
 * Who someone reports to. A sales agent reports to a sales manager or brand manager; a sales
 * manager or technician in a brand team to their brand manager (or nobody, for company staff).
 */
export const setManager = mutation({
  args: { membershipId: v.id("memberships"), managerUserId: v.union(v.id("userProfiles"), v.null()) },
  handler: async (ctx, args) => {
    const { actor, target, targetLabel } = await loadManageableMembership(ctx, args.membershipId);
    if (!isTeamRole(target.role)) {
      throw new ConvexError("Only sales agents, sales managers and technicians report to a manager.");
    }
    let managerLabel = "no manager";
    if (args.managerUserId) {
      const manager = await checkManager(ctx, target.tenantId, target.role, args.managerUserId);
      managerLabel = (await ctx.db.get(manager.userId))?.email ?? "manager";
    }
    const next = args.managerUserId ?? undefined;
    if (target.managerUserId === next) return { changed: false };
    await ctx.db.patch(target._id, { managerUserId: next });
    await recordAudit(ctx, actor, {
      tenantId: target.tenantId,
      action: "membership.manager_set",
      entityType: "memberships",
      entityId: target._id,
      summary: `${targetLabel} now reports to ${managerLabel}.`,
      metadata: { before: { managerUserId: target.managerUserId ?? null }, after: { managerUserId: next ?? null } }
    });
    return { changed: true };
  }
});

export const setAccess = mutation({
  args: {
    membershipId: v.id("memberships"),
    status: v.union(v.literal("active"), v.literal("suspended"))
  },
  handler: async (ctx, args) => {
    const { actor, target, targetLabel } = await loadManageableMembership(ctx, args.membershipId);
    if (target.status === args.status) return { changed: false };

    await ctx.db.patch(target._id, { status: args.status });
    await recordAudit(ctx, actor, {
      tenantId: target.tenantId,
      action: args.status === "active" ? "membership.reactivated" : "membership.suspended",
      entityType: "memberships",
      entityId: target._id,
      summary: `${targetLabel} ${args.status === "active" ? "reactivated" : "suspended"}.`,
      metadata: { before: { status: target.status }, after: { status: args.status } }
    });
    return { changed: true };
  }
});

/**
 * Every product brand in the catalogue, for choosing what someone may see. Brands that differ
 * only in capitals or spacing ("LUMINA", "Lumina") are one brand. Super admin only.
 */
/** Every brand in the catalogue, by its most used spelling, with how many products it has on sale. */
async function catalogueBrands(ctx: QueryCtx, tenantId: Id<"tenants">) {
  const products = await ctx.db
    .query("products")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .collect();
  const brands = new Map<string, { key: string; spellings: Map<string, number>; products: number }>();
  for (const p of products) {
    if (p.status !== "active" || !p.brand.trim()) continue;
    const key = brandKey(p.brand);
    const row = brands.get(key) ?? { key, spellings: new Map(), products: 0 };
    row.products += 1;
    row.spellings.set(p.brand.trim(), (row.spellings.get(p.brand.trim()) ?? 0) + 1);
    brands.set(key, row);
  }
  return [...brands.values()]
    .map((b) => ({
      key: b.key,
      name: [...b.spellings.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0][0],
      products: b.products
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A distributor's own brands, and every brand they could pick from. */
export const myBrandChoices = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { membership } = await requireTenantMembership(ctx, args.tenantId, ["distributor", "reseller"]);
    // Inactive brands (out of the shop) are not offered to distributors.
    const inactive = await hiddenShopBrands(ctx, args.tenantId);
    return { chosen: membership.allowedBrands ?? [], brands: (await catalogueBrands(ctx, args.tenantId)).filter((b) => !inactive.has(b.key)) };
  }
});

/**
 * A distributor picks the brands they distribute (the super admin can too, on Staff). Their team
 * follows: anyone below them keeps only brands the distributor still has.
 */
export const setMyBrands = mutation({
  args: { tenantId: v.id("tenants"), brands: v.array(v.string()) },
  handler: async (ctx, args) => {
    const { membership, profile } = await requireTenantMembership(ctx, args.tenantId, ["distributor", "reseller"]);
    const known = new Set((await catalogueBrands(ctx, args.tenantId)).map((b) => b.key));
    const next = [...new Set(args.brands.map(brandKey).filter(Boolean))].sort();
    if (next.length === 0) throw new ConvexError("Choose at least one brand.");
    if (next.length > 100) throw new ConvexError("Choose at most 100 brands.");
    const unknown = next.filter((b) => !known.has(b));
    if (unknown.length) throw new ConvexError(`Not in the catalogue yet: ${unknown.join(", ")}. Ask the brand manager to add their products first.`);
    const before = membership.allowedBrands ?? null;
    if (JSON.stringify(before) === JSON.stringify(next)) return { changed: false };
    await ctx.db.patch(membership._id, { allowedBrands: next });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "membership.brands_set",
      entityType: "memberships",
      entityId: membership._id,
      summary: `${profile.displayName || profile.email || "A distributor"} chose their brands: ${next.join(", ")}.`,
      metadata: { before: { allowedBrands: before }, after: { allowedBrands: next } }
    });
    return { changed: true };
  }
});

export const brandChoices = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requireSuperAdmin(ctx, args.tenantId);
    const products = await ctx.db
      .query("products")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .collect();
    const brands = new Map<string, { key: string; spellings: Map<string, number>; products: number }>();
    for (const p of products) {
      if (p.status !== "active" || !p.brand.trim()) continue;
      const key = brandKey(p.brand);
      const row = brands.get(key) ?? { key, spellings: new Map(), products: 0 };
      row.products += 1;
      row.spellings.set(p.brand.trim(), (row.spellings.get(p.brand.trim()) ?? 0) + 1);
      brands.set(key, row);
    }
    return {
      defaultBrands: DEFAULT_BRANDS,
      brands: [...brands.values()]
        .map((b) => ({
          key: b.key,
          // The spelling used most often in the catalogue.
          name: [...b.spellings.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0][0],
          products: b.products
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
    };
  }
});

/**
 * Chooses the product brands someone may see; null goes back to the default (Lumina only for a
 * company sales manager; a team member follows their manager). Brand managers are given their
 * brands by the super admin. A team member can be narrowed within their manager's brands but never
 * given more.
 */
export const setBrands = mutation({
  args: { membershipId: v.id("memberships"), brands: v.union(v.array(v.string()), v.null()) },
  handler: async (ctx, args) => {
    const { actor, target, targetLabel } = await loadManageableMembership(ctx, args.membershipId);
    if (!isLimitedRole(target.role)) {
      throw new ConvexError("Only brand managers, distributors, sales managers, sales agents and brand technicians are limited to brands. Everyone else sees every brand.");
    }
    const managers = await managersOf(ctx, target);
    const inTeam = Boolean(await teamLeadOf(ctx, target));
    if (target.role === "technician" && !inTeam) {
      throw new ConvexError("Company technicians see every brand. Put them in a brand manager's or distributor's team to limit them.");
    }
    if (target.role === "brand_manager" && args.brands === null) {
      throw new ConvexError("Choose the brands this brand manager runs.");
    }
    if ((target.role === "distributor" || target.role === "reseller") && args.brands === null) {
      throw new ConvexError(`Choose the brands this ${target.role} supplies.`);
    }
    let next: string[] | undefined;
    if (args.brands !== null) {
      next = [...new Set(args.brands.map(brandKey).filter(Boolean))].sort();
      if (next.length === 0) throw new ConvexError("Choose at least one brand.");
      if (next.length > 100) throw new ConvexError("Choose at most 100 brands.");
      const [manager, ...above] = managers;
      if (manager && manager.status === "active" && validManagerRole(target.role, manager.role)) {
        const managerScope = scopeFor(manager, ...above);
        const outside = managerScope ? next.filter((b) => !brandCovered(managerScope, b)) : [];
        if (outside.length > 0) {
          throw new ConvexError(
            `${target.role === "sales_agent" ? "This agent's" : "Their"} manager does not have ${outside.join(", ")}. Give the manager those brands first, or choose fewer.`
          );
        }
      }
    }
    const before = target.allowedBrands ?? null;
    if (JSON.stringify(before) === JSON.stringify(next ?? null)) return { changed: false };
    await ctx.db.patch(target._id, { allowedBrands: next });
    await recordAudit(ctx, actor, {
      tenantId: target.tenantId,
      action: "membership.brands_set",
      entityType: "memberships",
      entityId: target._id,
      summary: next
        ? `${targetLabel} may now see: ${next.join(", ")}.`
        : `${targetLabel} back to the default brands.`,
      metadata: { before: { allowedBrands: before }, after: { allowedBrands: next ?? null } }
    });
    return { changed: true };
  }
});

/**
 * Lets a sales manager or agent in a brand team edit their brands' products (details, specs,
 * photos, spec sheets, selling price), or takes that away. Super admin only.
 */
export const setCatalogueEditor = mutation({
  args: { membershipId: v.id("memberships"), canEdit: v.boolean() },
  handler: async (ctx, args) => {
    const { actor, target, targetLabel } = await loadManageableMembership(ctx, args.membershipId);
    if (target.role !== "sales_manager" && target.role !== "sales_agent") {
      throw new ConvexError("Only sales managers and sales agents are given product editing.");
    }
    if (!(await teamLeadOf(ctx, target))) {
      throw new ConvexError("Product editing is for sales staff in a brand manager's or distributor's team.");
    }
    if (Boolean(target.canEditCatalogue) === args.canEdit) return { changed: false };
    await ctx.db.patch(target._id, { canEditCatalogue: args.canEdit || undefined });
    await recordAudit(ctx, actor, {
      tenantId: target.tenantId,
      action: args.canEdit ? "membership.catalogue_granted" : "membership.catalogue_removed",
      entityType: "memberships",
      entityId: target._id,
      summary: `${targetLabel} ${args.canEdit ? "may now edit" : "may no longer edit"} their brands' products.`
    });
    return { changed: true };
  }
});
