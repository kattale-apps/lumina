/**
 * Which brands the public shop shows. The super admin takes a brand out of the shop or puts it
 * back; every brand is shown until then. Hidden brands' products stay in the catalogue for staff,
 * quotes and past orders, but customers cannot see or order them in the shop.
 */
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { requireTenantMembership } from "./lib/auth";
import { brandKey } from "./lib/brandAccess";

/** Keys of the brands taken out of this company's shop. */
export async function hiddenShopBrands(ctx: QueryCtx, tenantId: Id<"tenants">) {
  const rows = await ctx.db.query("shopHiddenBrands").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect();
  return new Set(rows.map((r) => r.key));
}

/** Whether a product's brand is shown in the shop, given the hidden brands. */
export function shownInShop(hidden: Set<string>, product: { brand: string }) {
  return !hidden.has(brandKey(product.brand));
}

/** Super admin: shows a brand in the public shop or takes it out. */
export const setBrandInShop = mutation({
  args: { tenantId: v.id("tenants"), brand: v.string(), shown: v.boolean() },
  handler: async (ctx, args) => {
    const { profile } = await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    const key = brandKey(args.brand);
    if (!key) throw new ConvexError("Choose a brand.");
    const existing = await ctx.db
      .query("shopHiddenBrands")
      .withIndex("by_tenant_key", (q) => q.eq("tenantId", args.tenantId).eq("key", key))
      .unique();
    if (args.shown === !existing) return { changed: false };
    if (args.shown) await ctx.db.delete(existing!._id);
    else await ctx.db.insert("shopHiddenBrands", { tenantId: args.tenantId, key, hiddenAt: Date.now(), hiddenBy: profile.authSubject });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: args.shown ? "brand.shown_in_shop" : "brand.hidden_from_shop",
      entityType: "shopHiddenBrands",
      entityId: key,
      summary: args.shown ? `${args.brand.trim()} is shown in the shop again.` : `${args.brand.trim()} was taken out of the shop.`
    });
    return { changed: true };
  }
});
