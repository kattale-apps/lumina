/**
 * Brand logos for the shop: on each brand's button, its store header and product details.
 * The super admin sets any brand's logo; a brand manager sets the logos of their own brands.
 */
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalMutation, internalQuery, mutation, query, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { requireTenantMembership } from "./lib/auth";
import { brandKey, inScope, scopeForMembership } from "./lib/brandAccess";
import { sniffFile } from "./lib/files";
import { hiddenShopBrands } from "./shopBrands";

const MAX_LOGO_BYTES = 2 * 1024 * 1024;

/** The super admin, or the brand manager whose brands include this one. */
async function requireLogoEditor(ctx: QueryCtx, tenantId: Id<"tenants">, brand: string) {
  const access = await requireTenantMembership(ctx, tenantId, ["super_admin", "brand_manager"]);
  const key = brandKey(brand);
  if (!key) throw new ConvexError("Choose a brand.");
  if (access.membership.role === "brand_manager" && !inScope(await scopeForMembership(ctx, access.membership), { brand: key })) {
    throw new ConvexError("You can only set logos for your own brands.");
  }
  return { ...access, key };
}

/** The open company's brand logos, by brand key. Public: the shop shows them to everyone. */
export const shopLogos = query({
  args: {},
  handler: async (ctx) => {
    const settings = await ctx.db
      .query("publicEstimatorSettings")
      .withIndex("by_enabled", (q) => q.eq("enabled", true))
      .first();
    if (!settings) return {};
    const rows = await ctx.db.query("brandLogos").withIndex("by_tenant", (q) => q.eq("tenantId", settings.tenantId)).collect();
    const out: Record<string, string> = {};
    for (const r of rows) {
      const url = await ctx.storage.getUrl(r.storageId);
      if (url) out[r.key] = url;
    }
    return out;
  }
});

/** The brands the caller may give logos to (every brand for the super admin), with their logos. */
export const editableBrands = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { membership } = await requireTenantMembership(ctx, args.tenantId, ["super_admin", "brand_manager"]);
    const scope = membership.role === "super_admin" ? null : await scopeForMembership(ctx, membership);
    const products = await ctx.db.query("products").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).collect();
    const brands = new Map<string, { key: string; name: string; products: number }>();
    for (const p of products) {
      if (!p.brand.trim() || !inScope(scope, p)) continue;
      const key = brandKey(p.brand);
      const row = brands.get(key) ?? { key, name: p.brand.trim(), products: 0 };
      row.products += 1;
      brands.set(key, row);
    }
    const logos = await ctx.db.query("brandLogos").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).collect();
    const hidden = await hiddenShopBrands(ctx, args.tenantId);
    const out = [];
    for (const b of [...brands.values()].sort((x, y) => x.name.localeCompare(y.name))) {
      const logo = logos.find((l) => l.key === b.key);
      out.push({ ...b, logoUrl: logo ? await ctx.storage.getUrl(logo.storageId) : null, inShop: !hidden.has(b.key) });
    }
    return out;
  }
});

/** Step 1 of setting a logo: a short-lived URL the browser can POST the image to. */
export const logoUploadUrl = mutation({
  args: { tenantId: v.id("tenants"), brand: v.string() },
  handler: async (ctx, args) => {
    await requireLogoEditor(ctx, args.tenantId, args.brand);
    return await ctx.storage.generateUploadUrl();
  }
});

export const authorizeLogo = internalQuery({
  args: { tenantId: v.id("tenants"), brand: v.string() },
  handler: async (ctx, args) => {
    await requireLogoEditor(ctx, args.tenantId, args.brand);
    return true;
  }
});

export const recordLogo = internalMutation({
  args: { tenantId: v.id("tenants"), brand: v.string(), storageId: v.id("_storage"), contentType: v.string(), source: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { profile, key } = await requireLogoEditor(ctx, args.tenantId, args.brand);
    const existing = await ctx.db
      .query("brandLogos")
      .withIndex("by_tenant_key", (q) => q.eq("tenantId", args.tenantId).eq("key", key))
      .unique();
    const fields = { storageId: args.storageId, contentType: args.contentType, source: args.source, updatedAt: Date.now(), updatedBy: profile.authSubject };
    if (existing) {
      await ctx.storage.delete(existing.storageId);
      await ctx.db.patch(existing._id, fields);
    } else {
      await ctx.db.insert("brandLogos", { tenantId: args.tenantId, key, ...fields });
    }
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "brand.logo_set",
      entityType: "brandLogos",
      entityId: key,
      summary: `Logo set for ${args.brand.trim()}.`
    });
    return { ok: true };
  }
});

/** Step 2: checks the uploaded file really is a PNG, JPEG or WebP image of at most 2 MB, then uses it. */
export const setLogo = action({
  args: { tenantId: v.id("tenants"), brand: v.string(), storageId: v.id("_storage") },
  handler: async (ctx, args): Promise<{ ok: true }> => {
    await ctx.runQuery(internal.brandLogos.authorizeLogo, { tenantId: args.tenantId, brand: args.brand });
    const blob = await ctx.storage.get(args.storageId);
    if (!blob) throw new ConvexError("The upload was not found. Please try again.");
    const sniffed = sniffFile(new Uint8Array(await blob.slice(0, 16).arrayBuffer()));
    if (!sniffed || sniffed.kind !== "image") {
      await ctx.storage.delete(args.storageId);
      throw new ConvexError("A logo must be a PNG, JPEG or WebP image.");
    }
    if (blob.size > MAX_LOGO_BYTES) {
      await ctx.storage.delete(args.storageId);
      throw new ConvexError("A logo can be at most 2 MB.");
    }
    try {
      await ctx.runMutation(internal.brandLogos.recordLogo, {
        tenantId: args.tenantId, brand: args.brand, storageId: args.storageId, contentType: sniffed.contentType
      });
    } catch (error) {
      await ctx.storage.delete(args.storageId);
      throw error;
    }
    return { ok: true };
  }
});

export const removeLogo = mutation({
  args: { tenantId: v.id("tenants"), brand: v.string() },
  handler: async (ctx, args) => {
    const { profile, key } = await requireLogoEditor(ctx, args.tenantId, args.brand);
    const existing = await ctx.db
      .query("brandLogos")
      .withIndex("by_tenant_key", (q) => q.eq("tenantId", args.tenantId).eq("key", key))
      .unique();
    if (!existing) return { removed: false };
    await ctx.storage.delete(existing.storageId);
    await ctx.db.delete(existing._id);
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "brand.logo_removed",
      entityType: "brandLogos",
      entityId: key,
      summary: `Logo removed for ${args.brand.trim()}.`
    });
    return { removed: true };
  }
});
