/**
 * Which product brands a member of staff may see, and who may edit which products.
 *
 *  - A brand manager sees exactly the brands the super admin gave them (nothing until chosen).
 *  - Their team inherits those brands: sales managers and technicians reporting to them, and
 *    sales agents reporting to them or to one of those sales managers. A team member can be
 *    narrowed but never given more than their brand manager.
 *  - Outside a brand team, sales managers see the brands set on their membership, or Lumina only
 *    while nothing has been set; an agent follows their sales manager; technicians see everything.
 *  - Everyone else (super admin, inventory admin) and the public see every brand.
 *
 * Brands are compared by a key (trimmed, single-spaced, lower case), so "LUMINA" and "Lumina" are
 * the same brand, and a chosen brand also covers longer names containing it as a word ("Lumina"
 * covers "Lumina Solar").
 */
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { findViewerProfile, requireTenantMembership } from "./auth";
import { inScope, isLimitedRole, isSupplierRole, scopeFor, type BrandScope } from "./brands";

export {
  brandCovered,
  brandKey,
  DEFAULT_BRANDS,
  inScope,
  isLimitedRole,
  isSupplierRole,
  isTeamRole,
  LIMITED_ROLES,
  SUPPLIER_ROLES,
  scopeFor,
  TEAM_ROLES,
  validManagerRole,
  type BrandScope
} from "./brands";

type Ctx = QueryCtx | MutationCtx;

/** Super admin and inventory admin edit every product; brand teams only their own brands. */
export const CATALOGUE_ADMINS = ["super_admin", "inventory_admin"] as const;

async function membershipOf(ctx: Ctx, tenantId: Id<"tenants">, userId: Id<"userProfiles">) {
  return await ctx.db
    .query("memberships")
    .withIndex("by_user_tenant", (q) => q.eq("userId", userId).eq("tenantId", tenantId))
    .unique();
}

/** The people above a membership: its manager, then that manager's manager (when set). */
export async function managersOf(ctx: Ctx, membership: Doc<"memberships">) {
  const chain: Doc<"memberships">[] = [];
  let current = membership;
  for (let i = 0; i < 2 && current.managerUserId; i++) {
    const next = await membershipOf(ctx, membership.tenantId, current.managerUserId);
    if (!next) break;
    chain.push(next);
    current = next;
  }
  return chain;
}

/** The brands a membership may see. */
export async function scopeForMembership(ctx: Ctx, membership: Doc<"memberships">): Promise<BrandScope> {
  if (!isLimitedRole(membership.role)) return null;
  return scopeFor(membership, ...(await managersOf(ctx, membership)));
}

/**
 * The active team lead (a brand manager or a distributor) whose team this membership is in,
 * directly or through a sales manager, if any.
 */
export async function brandManagerAbove(ctx: Ctx, membership: Doc<"memberships">) {
  for (const manager of await managersOf(ctx, membership)) {
    if (manager.status !== "active") return null;
    if (isSupplierRole(manager.role)) return manager;
  }
  return null;
}

/** The brands the signed-in viewer may see in this company; null for every brand (and for the public). */
export async function viewerBrandScope(ctx: Ctx, tenantId: Id<"tenants">): Promise<BrandScope> {
  const viewer = await findViewerProfile(ctx);
  if (!viewer?.profile) return null;
  const membership = await membershipOf(ctx, tenantId, viewer.profile._id);
  if (!membership || membership.status !== "active") return null;
  return await scopeForMembership(ctx, membership);
}

/** Keeps only the products the viewer may see. */
export async function filterForViewer<T extends { brand: string }>(ctx: Ctx, tenantId: Id<"tenants">, products: T[]) {
  const scope = await viewerBrandScope(ctx, tenantId);
  return scope === null ? products : products.filter((p) => inScope(scope, p));
}

/**
 * The brands a membership may open in the brand catalogue (null: all), or false. Changing a product
 * itself also needs editsProductDetails: distributors see their brands here but only give cost and stock.
 */
export async function catalogueEditScope(ctx: Ctx, membership: Doc<"memberships">): Promise<BrandScope | false> {
  if ((CATALOGUE_ADMINS as readonly string[]).includes(membership.role)) return null;
  // Brand managers and distributors work on every product of their brands.
  if (isSupplierRole(membership.role)) return await scopeForMembership(ctx, membership);
  // A brand manager or distributor's sales staff can be allowed to edit their brands' products.
  if (membership.canEditCatalogue && (await brandManagerAbove(ctx, membership))) {
    return await scopeForMembership(ctx, membership);
  }
  return false;
}

/**
 * Whether a membership may change a product itself (add products; name, specs, warranty, photos,
 * spec sheets, on sale). The brand manager owns their brand's products: admins, brand managers and
 * a brand manager's staff the super admin allowed. Distributors (and their staff) only give their
 * own cost price, stock and locations for the items they carry.
 */
export async function editsProductDetails(ctx: Ctx, membership: Doc<"memberships">) {
  if ((CATALOGUE_ADMINS as readonly string[]).includes(membership.role)) return true;
  if (membership.role === "brand_manager") return true;
  if (membership.role === "distributor" || membership.role === "reseller") return false;
  if (!membership.canEditCatalogue) return false;
  return (await brandManagerAbove(ctx, membership))?.role === "brand_manager";
}

export const DISTRIBUTOR_LIMIT =
  "Distributors set only their own cost price, stock and locations. The brand manager keeps the product details, specs and warranty.";

/**
 * The signed-in member, if they may open the brand catalogue, with the brands they may see there
 * (null: all) and whether they may change product details. Throws otherwise.
 */
export async function requireCatalogueEditor(ctx: Ctx, tenantId: Id<"tenants">) {
  const access = await requireTenantMembership(ctx, tenantId);
  const scope = await catalogueEditScope(ctx, access.membership);
  if (scope === false) throw new ConvexError("Your role does not permit editing products.");
  return { ...access, scope, admin: scope === null, editsDetails: await editsProductDetails(ctx, access.membership) };
}

/** As requireCatalogueEditor, for changing products themselves: never a distributor. */
export async function requireDetailEditor(ctx: Ctx, tenantId: Id<"tenants">) {
  const access = await requireCatalogueEditor(ctx, tenantId);
  if (!access.editsDetails) throw new ConvexError(DISTRIBUTOR_LIMIT);
  return access;
}

/** The signed-in member may change this product (their brand, or every brand for admins). */
export async function requireProductEditor(ctx: Ctx, product: Doc<"products">) {
  const access = await requireDetailEditor(ctx, product.tenantId);
  if (!inScope(access.scope, product)) throw new ConvexError("This product is not one of your brands.");
  // A product a brand manager deleted is the admins' alone until one restores it.
  if (product.discontinued && !access.admin) throw new ConvexError("This product was deleted from the brand catalogue.");
  return access;
}
