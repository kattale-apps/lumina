/**
 * The pure rules for which product brands a member of staff may see (no database access,
 * so they are tested directly). See brandAccess.ts for how they are applied.
 */
import type { Doc } from "../_generated/dataModel";

/**
 * Roles whose brands are limited. A brand manager sees exactly the brands the super admin gave
 * them. Their team (sales managers and technicians under them, and agents under those managers or
 * directly under them) inherits those brands and can only be narrowed. Company sales managers and
 * agents outside a brand team see Lumina until brands are chosen; company technicians see all.
 */
export const LIMITED_ROLES = ["brand_manager", "distributor", "reseller", "sales_manager", "sales_agent", "technician"] as const;
/** Roles that supply products to the app: their own cost prices, stock and warehouses or shops. */
export const SUPPLIER_ROLES = ["brand_manager", "distributor", "reseller"] as const;

export function isSupplierRole(role: string) {
  return (SUPPLIER_ROLES as readonly string[]).includes(role);
}
/** The roles a brand manager may give the people in their team. */
export const TEAM_ROLES = ["sales_manager", "sales_agent", "technician"] as const;
/** What a company manager, or an agent without a manager, sees until the super admin chooses. */
export const DEFAULT_BRANDS = ["lumina"];

export function brandKey(brand: string) {
  return brand.trim().replace(/\s+/g, " ").toLowerCase();
}

export function isLimitedRole(role: string) {
  return (LIMITED_ROLES as readonly string[]).includes(role);
}

export function isTeamRole(role: string) {
  return (TEAM_ROLES as readonly string[]).includes(role);
}

/**
 * Who someone in a role may report to. A team is led by a brand manager or a distributor (the
 * super admin can give a distributor staff too): sales managers and technicians report to the
 * team lead, sales agents to the team lead or one of its sales managers.
 */
export function validManagerRole(role: string, managerRole: string) {
  if (role === "sales_agent") return managerRole === "sales_manager" || isSupplierRole(managerRole);
  if (role === "sales_manager" || role === "technician") return isSupplierRole(managerRole);
  return false;
}

/** A set of brand keys, or null for "every brand". */
export type BrandScope = Set<string> | null;

type Member = Pick<Doc<"memberships">, "role" | "allowedBrands"> & { status?: Doc<"memberships">["status"] };

/**
 * Pure rule, so it can be tested: the brands a membership may see, given the people above it
 * (its manager, then that manager's manager). A suspended or wrong-role manager is ignored.
 */
export function scopeFor(membership: Member, ...managers: (Member | null | undefined)[]): BrandScope {
  const { role } = membership;
  // Brand managers and distributors see exactly the brands the super admin gave them.
  if (isSupplierRole(role)) return new Set(membership.allowedBrands ?? []);
  if (!isTeamRole(role)) return null;
  const [manager, ...above] = managers;
  if (manager && (manager.status ?? "active") === "active" && validManagerRole(role, manager.role)) {
    const managerScope = scopeFor(manager, ...above);
    if (managerScope) {
      if (!membership.allowedBrands) return managerScope;
      return new Set(membership.allowedBrands.filter((b) => brandCovered(managerScope, b)));
    }
  }
  // Outside a brand team: company technicians see every brand, sales staff Lumina by default.
  if (role === "technician") return null;
  return new Set(membership.allowedBrands ?? DEFAULT_BRANDS);
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Whether a product's brand is covered by the chosen brands. A chosen brand covers any brand
 * name that contains it as a whole word, so "Lumina" also covers "Lumina Solar" and
 * "LUMINA-TECH", and "Star" covers "LC Star", but "Star" does not cover "Starlink".
 */
export function brandCovered(chosen: Iterable<string>, brand: string) {
  const key = brandKey(brand);
  for (const c of chosen) {
    if (!c) continue;
    if (key === c || new RegExp(`(^|[^a-z0-9])${escapeRegExp(c)}($|[^a-z0-9])`).test(key)) return true;
  }
  return false;
}

export function inScope(scope: BrandScope, product: { brand: string }) {
  return scope === null || brandCovered(scope, product.brand);
}
