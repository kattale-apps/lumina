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
  isTeamRole,
  managersOf,
  scopeFor,
  scopeForMembership,
  TEAM_ROLES,
  validManagerRole
} from "./lib/brandAccess";
import { normaliseEmail } from "./lib/validation";
import { appRole } from "./schema";

type Ctx = QueryCtx | MutationCtx;

/**
 * Who manages staff: the super admin (everyone), or a brand manager (only their own team: the
 * sales managers, sales agents and technicians who report to them, directly or through one of
 * their sales managers). Anyone else is refused.
 */
async function requireStaffManager(ctx: Ctx, tenantId: Id<"tenants">) {
  const access = await requireTenantMembership(ctx, tenantId);
  const { role } = access.membership;
  if (role !== "super_admin" && role !== "brand_manager") {
    throw new AuthorizationError("Your role does not permit this action.");
  }
  return { ...access, isAdmin: role === "super_admin" };
}

/** The brand manager a membership's team belongs to (whatever their status), if any. */
async function teamLeadOf(ctx: Ctx, membership: Doc<"memberships">) {
  if (!isTeamRole(membership.role)) return null;
  for (const manager of await managersOf(ctx, membership)) {
    if (manager.role === "brand_manager") return manager.userId;
  }
  return null;
}

/**
 * Loads a membership the caller may change. Callers may not edit their own membership; because
 * a super admin can only be changed by another super admin, a company is never left without one.
 */
async function loadManageableMembership(ctx: MutationCtx, membershipId: Id<"memberships">) {
  const target = await ctx.db.get(membershipId);
  if (!target) throw new ConvexError("Staff member not found.");
  const access = await requireStaffManager(ctx, target.tenantId);
  if (target.userId === access.profile._id) {
    throw new ConvexError("You cannot change your own access. Ask another super administrator.");
  }
  if (!access.isAdmin && (await teamLeadOf(ctx, target)) !== access.profile._id) {
    throw new ConvexError("You can only manage people in your own team.");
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

/**
 * Checks the manager someone in `role` would report to. A brand manager may only place people
 * under themselves or under a sales manager in their own team.
 */
async function checkManager(
  ctx: Ctx,
  tenantId: Id<"tenants">,
  role: string,
  managerUserId: Id<"userProfiles">,
  actor: { profileId: Id<"userProfiles">; isAdmin: boolean }
) {
  const manager = await activeMembership(ctx, tenantId, managerUserId);
  if (!manager || !validManagerRole(role, manager.role)) {
    throw new ConvexError(
      role === "sales_agent"
        ? "A sales agent reports to an active sales manager or brand manager."
        : "Sales managers and technicians in a brand team report to an active brand manager."
    );
  }
  if (!actor.isAdmin && manager.userId !== actor.profileId && (await teamLeadOf(ctx, manager)) !== actor.profileId) {
    throw new ConvexError("Choose yourself or a sales manager in your team.");
  }
  return manager;
}

/** Who is managing staff and what they may do: the Staff page uses it to shape itself. */
export const teamContext = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { membership } = await requireTenantMembership(ctx, args.tenantId);
    const scope = await scopeForMembership(ctx, membership);
    const canManage = membership.role === "super_admin" || membership.role === "brand_manager";
    return {
      role: membership.role,
      isAdmin: membership.role === "super_admin",
      canManage,
      brands: scope === null ? null : [...scope].sort(),
      roleOptions: membership.role === "super_admin" ? null : canManage ? [...TEAM_ROLES] : []
    };
  }
});

export const listStaff = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { profile, isAdmin } = await requireStaffManager(ctx, args.tenantId);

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
      return above(m).find((x) => x?.role === "brand_manager")?.userId ?? null;
    };

    const staff = [];
    for (const membership of memberships) {
      const teamLead = lead(membership);
      // A brand manager sees themselves and their own team only.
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
        canEditCatalogue: membership.role === "brand_manager" || Boolean(membership.canEditCatalogue && teamLead),
        isSelf: membership.userId === profile._id
      });
    }
    return staff.sort((a, b) => a.displayName.localeCompare(b.displayName));
  }
});

/**
 * Gives an already-registered user access to the company, or invites the address. A brand
 * manager adds people to their own team (sales managers, sales agents, technicians), reporting to
 * themselves or, for an agent, to one of their sales managers.
 */
export const grantAccess = mutation({
  args: {
    tenantId: v.id("tenants"),
    email: v.string(),
    role: appRole,
    managerUserId: v.optional(v.id("userProfiles"))
  },
  handler: async (ctx, args) => {
    const { profile: actor, isAdmin } = await requireStaffManager(ctx, args.tenantId);

    const email = normaliseEmail(args.email);
    if (!email) throw new ConvexError("Email is required.");

    let managerUserId = args.managerUserId;
    if (!isAdmin) {
      if (!isTeamRole(args.role)) throw new ConvexError("You can add sales managers, sales agents and technicians.");
      managerUserId = managerUserId ?? actor._id;
    }
    if (managerUserId) {
      if (!isTeamRole(args.role)) throw new ConvexError("Only sales managers, sales agents and technicians report to a manager.");
      await checkManager(ctx, args.tenantId, args.role, managerUserId, { profileId: actor._id, isAdmin });
    }

    const matches = await ctx.db
      .query("userProfiles")
      .withIndex("by_email", (q) => q.eq("email", email))
      .take(2);
    if (matches.length === 0) {
      // No account yet: invite the address. Signing up with it gives this access straight away.
      const pending = (
        await ctx.db.query("staffInvites").withIndex("by_email", (q) => q.eq("email", email)).collect()
      ).find((i) => i.tenantId === args.tenantId && !i.acceptedAt);
      if (pending && !isAdmin && pending.managerUserId !== managerUserId) {
        const pendingLead = pending.managerUserId ? await activeMembership(ctx, args.tenantId, pending.managerUserId) : null;
        if (!pendingLead || (pendingLead.userId !== actor._id && (await teamLeadOf(ctx, pendingLead)) !== actor._id)) {
          throw new ConvexError(`${email} is already invited by someone else. Ask your administrator.`);
        }
      }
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
      throw new ConvexError(`More than one account uses ${email}; contact support.`);
    }
    const person = matches[0];
    if (person.status !== "active") {
      throw new ConvexError(`The account for ${email} is disabled.`);
    }

    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_user_tenant", (q) => q.eq("userId", person._id).eq("tenantId", args.tenantId))
      .unique();

    if (existing?.status === "active") {
      throw new ConvexError(`${email} already has access. Change their role from the staff list.`);
    }

    if (existing) {
      // A brand manager may only bring back someone who was in their own team.
      if (!isAdmin && (await teamLeadOf(ctx, existing)) !== actor._id) {
        throw new ConvexError(`${email} used to work with another team. Ask your administrator to move them.`);
      }
      const before = { role: existing.role, status: existing.status, managerUserId: existing.managerUserId ?? null };
      await ctx.db.patch(existing._id, { role: args.role, status: "active", managerUserId });
      await recordAudit(ctx, actor, {
        tenantId: args.tenantId,
        action: "membership.reactivated",
        entityType: "memberships",
        entityId: existing._id,
        summary: `${email} given access as ${args.role}.`,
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
      summary: `${email} granted ${args.role}.`,
      metadata: { after: { userId: person._id, role: args.role, status: "active", managerUserId: managerUserId ?? null } }
    });
    return { membershipId };
  }
});

export const changeRole = mutation({
  args: { membershipId: v.id("memberships"), role: appRole },
  handler: async (ctx, args) => {
    const { actor, isAdmin, target, targetLabel } = await loadManageableMembership(ctx, args.membershipId);
    if (target.role === args.role) return { changed: false };
    if (!isAdmin && !isTeamRole(args.role)) {
      throw new ConvexError("You can make people sales managers, sales agents or technicians.");
    }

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
    if (!isAdmin) managerUserId = managerUserId ?? actor._id;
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
    const { actor, isAdmin, target, targetLabel } = await loadManageableMembership(ctx, args.membershipId);
    if (!isTeamRole(target.role)) {
      throw new ConvexError("Only sales agents, sales managers and technicians report to a manager.");
    }
    let managerLabel = "no manager";
    if (args.managerUserId) {
      const manager = await checkManager(ctx, target.tenantId, target.role, args.managerUserId, { profileId: actor._id, isAdmin });
      managerLabel = (await ctx.db.get(manager.userId))?.email ?? "manager";
    } else if (!isAdmin) {
      throw new ConvexError("Everyone in your team reports to you or one of your sales managers.");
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
 * only in capitals or spacing ("LUMINA", "Lumina") are one brand. A brand manager only gets
 * their own brands to choose from.
 */
export const brandChoices = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { membership, isAdmin } = await requireStaffManager(ctx, args.tenantId);
    const own = isAdmin ? null : await scopeForMembership(ctx, membership);
    const products = await ctx.db
      .query("products")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .collect();
    const brands = new Map<string, { key: string; spellings: Map<string, number>; products: number }>();
    for (const p of products) {
      if (p.status !== "active" || !p.brand.trim()) continue;
      if (own && !brandCovered(own, p.brand)) continue;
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
      throw new ConvexError("Only brand managers, sales managers, sales agents and brand technicians are limited to brands. Everyone else sees every brand.");
    }
    const managers = await managersOf(ctx, target);
    const inTeam = Boolean(await teamLeadOf(ctx, target));
    if (target.role === "technician" && !inTeam) {
      throw new ConvexError("Company technicians see every brand. Put them in a brand manager's team to limit them.");
    }
    if (target.role === "brand_manager" && args.brands === null) {
      throw new ConvexError("Choose the brands this brand manager runs.");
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
 * photos, spec sheets, selling price), or takes that away. Their brand manager or the super admin.
 */
export const setCatalogueEditor = mutation({
  args: { membershipId: v.id("memberships"), canEdit: v.boolean() },
  handler: async (ctx, args) => {
    const { actor, target, targetLabel } = await loadManageableMembership(ctx, args.membershipId);
    if (target.role !== "sales_manager" && target.role !== "sales_agent") {
      throw new ConvexError("Only sales managers and sales agents are given product editing.");
    }
    if (!(await teamLeadOf(ctx, target))) {
      throw new ConvexError("Product editing is for sales staff in a brand manager's team.");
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
