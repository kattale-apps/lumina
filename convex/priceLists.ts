/**
 * Price lists bundled with the app, loaded by the super admin with one tap (Products page). Used
 * for a brand that has no brand manager yet: its products, specs, photos and logo go in, and its
 * prices go in as the earlier price-list cost (the fallback a brand manager's own cost replaces).
 * Loading again is safe: products are matched by SKU and photos by file name.
 */
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalQuery, query } from "./_generated/server";
import { requireTenantMembership } from "./lib/auth";
import { GENIXGREEN } from "./lib/priceLists/genixgreen";
import { LUXWATT } from "./lib/priceLists/luxwatt";
import { SAKO, type PriceList } from "./lib/priceLists/sako";
import { TTNERGY } from "./lib/priceLists/ttnergy";

const LISTS: Record<string, PriceList> = { sako: SAKO, genixgreen: GENIXGREEN, luxwatt: LUXWATT, ttnergy: TTNERGY };

// The app's own sites, where the bundled photos are served from.
const SITE = /^https:\/\/([a-z0-9-]+\.)*(solarswitchapp\.com|vercel\.app)$|^http:\/\/localhost(:\d+)?$/;

export const bundled = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    const out = [];
    for (const [key, list] of Object.entries(LISTS)) {
      let present = 0;
      for (const item of list.items) {
        const found = await ctx.db
          .query("products")
          .withIndex("by_tenant_sku", (q) => q.eq("tenantId", args.tenantId).eq("sku", item.sku))
          .unique();
        if (found) present++;
      }
      out.push({ key, title: list.title, brand: list.brand, products: list.items.length, photos: list.images.length, present });
    }
    return out;
  }
});

export const companySlug = internalQuery({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { tenant } = await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    return tenant.slug;
  }
});

export const loadBundled = action({
  args: { tenantId: v.id("tenants"), key: v.string(), origin: v.string() },
  handler: async (ctx, args): Promise<{ created: number; updated: number; costsSet: number; photos: number; logo: boolean }> => {
    const slug: string = await ctx.runQuery(internal.priceLists.companySlug, { tenantId: args.tenantId });
    if (!(args.key in LISTS)) throw new ConvexError("Unknown price list.");
    const list = LISTS[args.key];
    const origin = args.origin.replace(/\/+$/, "");
    if (!SITE.test(origin)) throw new ConvexError("Open the app from its own address to load a price list.");

    const counts = await ctx.runMutation(internal.catalogueImport.importProducts, {
      tenantSlug: slug,
      source: list.source,
      items: list.items
    });

    // Photos: fetched from the app's own site, stored, then attached (skipped when already there).
    const images = [];
    for (const image of list.images) {
      const res = await fetch(`${origin}/price-lists/${list.key}/${image.file}`);
      if (!res.ok) continue;
      const blob = await res.blob();
      if (!blob.type.startsWith("image/")) continue;
      images.push({ sku: image.sku, storageId: await ctx.storage.store(blob), fileName: image.file });
    }
    const attached = images.length
      ? await ctx.runMutation(internal.catalogueImport.attachImages, { tenantSlug: slug, images })
      : { attached: 0 };

    let logo = false;
    const res = await fetch(`${origin}/price-lists/${list.key}/${list.logo}`);
    if (res.ok) {
      const blob = await res.blob();
      if (blob.type.startsWith("image/")) {
        const storageId = await ctx.storage.store(blob);
        try {
          await ctx.runMutation(internal.brandLogos.recordLogo, { tenantId: args.tenantId, brand: list.brand, storageId, contentType: blob.type });
          logo = true;
        } catch {
          // The products are in; the logo can be added on the Brand catalogue page.
          await ctx.storage.delete(storageId);
        }
      }
    }
    return { created: counts.created, updated: counts.updated, costsSet: counts.costsSet, photos: attached.attached, logo };
  }
});
