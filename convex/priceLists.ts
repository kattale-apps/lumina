/**
 * Price lists bundled with the app, loaded by the super admin with one tap (Products page). Used
 * for a brand that has no brand manager yet: its products, specs, photos and logo go in, and its
 * prices go in as the earlier price-list cost (the fallback a brand manager's own cost replaces).
 * Loading again is safe: products are matched by SKU and photos by file name.
 */
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalQuery, query, type QueryCtx } from "./_generated/server";
import { requireTenantMembership } from "./lib/auth";
import { brandCovered, brandKey } from "./lib/brands";
import { sameBrand } from "./catalogueImport";
import { GENIXGREEN } from "./lib/priceLists/genixgreen";
import { LCSTAR } from "./lib/priceLists/lcstar";
import { SUMRY } from "./lib/priceLists/sumry";
import { LUXWATT } from "./lib/priceLists/luxwatt";
import { SAKO, type PriceList } from "./lib/priceLists/sako";
import { TTNERGY } from "./lib/priceLists/ttnergy";

const LISTS: Record<string, PriceList> = { sako: SAKO, genixgreen: GENIXGREEN, luxwatt: LUXWATT, ttnergy: TTNERGY, lcstar: LCSTAR, sumry: SUMRY };

// The app's own sites, where the bundled photos are served from.
const SITE = /^https:\/\/([a-z0-9-]+\.)*(solarswitchapp\.com|vercel\.app)$|^http:\/\/localhost(:\d+)?$/;

export const bundled = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    const out = [];
    for (const [key, list] of Object.entries(LISTS)) {
      let present = 0;
      const bySku = new Map<string, Id<"products">>();
      for (const item of list.items) {
        const found = await ctx.db
          .query("products")
          .withIndex("by_tenant_sku", (q) => q.eq("tenantId", args.tenantId).eq("sku", item.sku))
          .unique();
        if (found) {
          present++;
          bySku.set(item.sku, found._id);
        }
      }
      // Photos in the list that a product already in the catalogue does not have yet.
      let photosMissing = 0;
      const names = new Map<Id<"products">, Set<string>>();
      for (const image of list.images) {
        const productId = bySku.get(image.sku);
        if (!productId) continue;
        let have = names.get(productId);
        if (!have) {
          const files = await ctx.db.query("productFiles").withIndex("by_product", (q) => q.eq("productId", productId)).collect();
          have = new Set(files.filter((f) => f.kind === "image").map((f) => f.fileName));
          names.set(productId, have);
        }
        if (!have.has(image.file)) photosMissing++;
      }
      // A list that replaces its brand's range: the brand's products not in it, and its brand managers.
      let toReplace = 0;
      let managers = 0;
      if (list.replacesBrand || list.distribution) {
        const skus = new Set(list.items.map((i) => i.sku));
        for (const p of await ctx.db.query("products").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).collect()) {
          if (list.replacesBrand && !skus.has(p.sku) && !p.discontinued && sameBrand(p.brand, list.brand)) toReplace++;
        }
        managers = (await ctx.db.query("memberships").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).collect()).filter(
          (m) => m.status === "active" && m.role === "brand_manager" && (m.allowedBrands ?? []).some((b) => sameBrand(b, list.brand) || brandCovered([b], list.brand))
        ).length;
      }
      out.push({
        key,
        title: list.title,
        brand: list.brand,
        products: list.items.length,
        photos: list.images.length,
        present,
        photosMissing,
        replacesBrand: Boolean(list.replacesBrand),
        distribution: Boolean(list.replacesBrand || list.distribution),
        toReplace,
        managers
      });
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
  // photosOnly: for a list already loaded, add its new photos and its logo, and leave the products'
  // details (which may have been edited since) as they are.
  args: { tenantId: v.id("tenants"), key: v.string(), origin: v.string(), photosOnly: v.optional(v.boolean()) },
  handler: async (
    ctx,
    args
  ): Promise<{ created: number; updated: number; costsSet: number; photos: number; logo: boolean; discontinued: number; distribution: number }> => {
    const slug: string = await ctx.runQuery(internal.priceLists.companySlug, { tenantId: args.tenantId });
    if (!(args.key in LISTS)) throw new ConvexError("Unknown price list.");
    const list = LISTS[args.key];
    const origin = args.origin.replace(/\/+$/, "");
    if (!SITE.test(origin)) throw new ConvexError("Open the app from its own address to load a price list.");

    const counts = args.photosOnly
      ? { created: 0, updated: 0, costsSet: 0 }
      : await ctx.runMutation(internal.catalogueImport.importProducts, {
          tenantSlug: slug,
          source: list.source,
          items: list.items
        });

    const replaced =
      list.replacesBrand || list.distribution
        ? await ctx.runMutation(internal.catalogueImport.replaceBrandProducts, {
            tenantSlug: slug,
            brand: list.brand,
            replace: Boolean(list.replacesBrand),
            items: list.items.map((i) => ({ sku: i.sku, cost: i.cost }))
          })
        : { discontinued: 0, distribution: 0 };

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
    return {
      created: counts.created,
      updated: counts.updated,
      costsSet: counts.costsSet,
      photos: attached.attached,
      logo,
      discontinued: replaced.discontinued,
      distribution: replaced.distribution
    };
  }
});

/**
 * Logos bundled with the app for brands already in the catalogue (files in public/brand-logos/).
 * Each has an id, so once added it is not offered again; give a new id to offer a newer logo.
 */
const BUNDLED_LOGOS: { id: string; brand: string; file: string }[] = [
  { id: "felicity-2026-12-09", brand: "Felicity", file: "felicity-logo.png" },
  { id: "deye-2026-12-09-white", brand: "Deye", file: "deye-logo.png" },
  { id: "alltop-2026-12-09", brand: "Alltop", file: "alltop-logo.png" },
  { id: "srne-2026-12-09", brand: "SRNE", file: "srne-logo.png" },
  { id: "yachu-2026-12-09", brand: "Yachu", file: "yachu-logo.png" },
  { id: "solarthon-2026-12-09", brand: "Solarthon", file: "solarthon-logo.png" },
  { id: "lcstar-2026-12-09", brand: "LC Star", file: "lcstar-logo.png" },
  { id: "sumry-2026-12-14", brand: "SUMRY", file: "sumry-logo.png" }
];

/** The catalogue's own spelling of a brand ("Felicity", "FELICITY SOLAR"), most products first. */
async function catalogueBrand(ctx: QueryCtx, tenantId: Id<"tenants">, brand: string) {
  const counts = new Map<string, { name: string; n: number }>();
  for (const p of await ctx.db.query("products").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect()) {
    if (p.discontinued || !brandCovered([brandKey(brand)], p.brand)) continue;
    const key = brandKey(p.brand);
    const row = counts.get(key) ?? { name: p.brand.trim(), n: 0 };
    row.n++;
    counts.set(key, row);
  }
  return [...counts.values()].sort((a, b) => b.n - a.n)[0] ?? null;
}

/** For the super admin: bundled logos not yet added, with the brand they will go on. */
export const bundledLogos = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    const out = [];
    for (const logo of BUNDLED_LOGOS) {
      const target = await catalogueBrand(ctx, args.tenantId, logo.brand);
      const name = target?.name ?? logo.brand;
      const current = await ctx.db
        .query("brandLogos")
        .withIndex("by_tenant_key", (q) => q.eq("tenantId", args.tenantId).eq("key", brandKey(name)))
        .unique();
      if (current?.source === logo.id) continue;
      out.push({ id: logo.id, brand: name, products: target?.n ?? 0, hasLogo: current !== null });
    }
    return out;
  }
});

export const logoTarget = internalQuery({
  args: { tenantId: v.id("tenants"), brand: v.string() },
  handler: async (ctx, args) => {
    await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    return (await catalogueBrand(ctx, args.tenantId, args.brand))?.name ?? args.brand;
  }
});

/** Puts a bundled logo on its brand, replacing the brand's current logo. */
export const loadLogo = action({
  args: { tenantId: v.id("tenants"), id: v.string(), origin: v.string() },
  handler: async (ctx, args): Promise<{ brand: string }> => {
    const logo = BUNDLED_LOGOS.find((l) => l.id === args.id);
    if (!logo) throw new ConvexError("Unknown logo.");
    const origin = args.origin.replace(/\/+$/, "");
    if (!SITE.test(origin)) throw new ConvexError("Open the app from its own address to add a logo.");
    const brand: string = await ctx.runQuery(internal.priceLists.logoTarget, { tenantId: args.tenantId, brand: logo.brand });
    const res = await fetch(`${origin}/brand-logos/${logo.file}`);
    if (!res.ok) throw new ConvexError("The logo file could not be read. Please try again.");
    const blob = await res.blob();
    if (!blob.type.startsWith("image/")) throw new ConvexError("The logo file is not an image.");
    const storageId = await ctx.storage.store(blob);
    try {
      await ctx.runMutation(internal.brandLogos.recordLogo, { tenantId: args.tenantId, brand, storageId, contentType: blob.type, source: logo.id });
    } catch (error) {
      await ctx.storage.delete(storageId);
      throw error;
    }
    return { brand };
  }
});
