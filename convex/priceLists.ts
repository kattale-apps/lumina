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
import { DEYE } from "./lib/priceLists/deye";
import { DYNESS } from "./lib/priceLists/dyness";
import { GOODWE } from "./lib/priceLists/goodwe";
import { SRNE } from "./lib/priceLists/srne";
import { HUAPU } from "./lib/priceLists/huapu";
import { toMinorUnits } from "./lib/money";
import { currentCost } from "./lib/pricing";

const LISTS: Record<string, PriceList> = {
  sako: SAKO,
  genixgreen: GENIXGREEN,
  luxwatt: LUXWATT,
  ttnergy: TTNERGY,
  lcstar: LCSTAR,
  sumry: SUMRY,
  deye: DEYE,
  dyness: DYNESS,
  goodwe: GOODWE,
  srne: SRNE,
  huapu: HUAPU
};

/** A model code for matching: "SUN-5K-SG06LP1-EU" and "sun 5k sg06lp1 eu" are one. */
const modelKey = (s: string | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * For a list that matches by model: list SKU -> SKU of the brand's product already in the catalogue
 * under another SKU (added by hand or by a brand manager) with the same model. A product matches on
 * its model, or on a long model code inside its name or SKU; only one-to-one matches are used, so
 * anything unclear is added as a new product rather than overwriting the wrong one.
 */
async function modelMatches(ctx: QueryCtx, tenantId: Id<"tenants">, list: PriceList) {
  const out = new Map<string, string>();
  if (!list.matchByModel) return out;
  const products = (await ctx.db.query("products").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect()).filter(
    (p) => !p.discontinued && sameBrand(p.brand, list.brand)
  );
  const inCatalogue = new Set(products.map((p) => p.sku));
  const listSkus = new Set(list.items.map((i) => i.sku));
  const keys = list.items.map((i) => modelKey(i.model));
  const claimed = new Set<string>();
  list.items.forEach((item, n) => {
    if (inCatalogue.has(item.sku)) return;
    const key = keys[n];
    if (key.length < 4 || keys.filter((k) => k === key).length > 1) return;
    // Longer model codes in the list that contain this one ("...-P" and "...-P (3Ph)") belong to them.
    const longer = keys.filter((k) => k !== key && k.includes(key));
    const free = products.filter((p) => !listSkus.has(p.sku) && !claimed.has(p.sku));
    let found = free.filter((p) => modelKey(p.model) === key);
    if (found.length === 0 && key.length >= 8) {
      found = free.filter((p) => {
        const text = `${modelKey(p.model)} ${modelKey(p.name)} ${modelKey(p.sku)}`;
        return text.includes(key) && !longer.some((k) => text.includes(k));
      });
    }
    if (found.length !== 1) return;
    claimed.add(found[0].sku);
    out.set(item.sku, found[0].sku);
  });
  return out;
}

/** The list with matched items carrying the catalogue product's SKU. */
function withMatches(list: PriceList, matches: Map<string, string>): PriceList {
  if (matches.size === 0) return list;
  const sku = (s: string) => matches.get(s) ?? s;
  return { ...list, items: list.items.map((i) => ({ ...i, sku: sku(i.sku) })), images: list.images.map((m) => ({ ...m, sku: sku(m.sku) })) };
}

export const modelMatchesFor = internalQuery({
  args: { tenantId: v.id("tenants"), key: v.string() },
  handler: async (ctx, args) => {
    await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    const list = LISTS[args.key];
    if (!list) throw new ConvexError("Unknown price list.");
    return [...(await modelMatches(ctx, args.tenantId, list))];
  }
});

// The app's own sites, where the bundled photos are served from.
const SITE = /^https:\/\/([a-z0-9-]+\.)*(solarswitchapp\.com|vercel\.app)$|^http:\/\/localhost(:\d+)?$/;

export const bundled = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { tenant } = await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    const memberships = await ctx.db.query("memberships").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).collect();
    const out = [];
    for (const [key, original] of Object.entries(LISTS)) {
      const matches = await modelMatches(ctx, args.tenantId, original);
      const list = withMatches(original, matches);
      const brandManagers = memberships.filter(
        (m) => m.status === "active" && m.role === "brand_manager" && (m.allowedBrands ?? []).some((b) => sameBrand(b, list.brand) || brandCovered([b], list.brand))
      );
      // For a list whose prices replace what is there: products in the catalogue whose company cost
      // or brand manager's price is not the list's yet.
      let pricesToUpdate = 0;
      // Products in the catalogue whose brand is written differently from the list's ("Deye", "DEYE").
      let brandToUpdate = 0;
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
          if (!found.discontinued && found.brand !== item.brand) brandToUpdate++;
          if (list.updatesDistribution && item.cost !== undefined && !found.discontinued) {
            const amountMinor = toMinorUnits(item.cost, tenant.defaultCurrency);
            const cost = await currentCost(ctx, found._id);
            let outdated = !cost || cost.amountMinor !== amountMinor || cost.currency !== tenant.defaultCurrency;
            for (const m of brandManagers) {
              if (outdated) break;
              const theirs = await ctx.db
                .query("supplierCosts")
                .withIndex("by_product_supplier", (q) => q.eq("productId", found._id).eq("supplierUserId", m.userId))
                .unique();
              outdated = !theirs || theirs.amountMinor !== amountMinor || theirs.currency !== tenant.defaultCurrency;
            }
            if (outdated) pricesToUpdate++;
          }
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
        managers = brandManagers.length;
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
        managers,
        hasLogo: Boolean(list.logo),
        updatesDistribution: Boolean(list.updatesDistribution),
        // Brand products already in the shop under their own SKU that this list updates.
        matched: matches.size,
        pricesToUpdate,
        brandToUpdate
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
    const matches: [string, string][] = await ctx.runQuery(internal.priceLists.modelMatchesFor, { tenantId: args.tenantId, key: args.key });
    const list = withMatches(LISTS[args.key], new Map(matches));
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
            overwrite: Boolean(list.updatesDistribution),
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
    const res = list.logo ? await fetch(`${origin}/price-lists/${list.key}/${list.logo}`) : null;
    if (res?.ok) {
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
