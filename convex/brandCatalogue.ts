/**
 * The Brand catalogue page: everything a brand team edits about its own products (details, specs,
 * warranty, photos, spec sheets, selling price, on sale or not). Admins see every brand. Cost and
 * margin are never returned here; they stay on the admin Products and Pricing pages.
 */
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { query } from "./_generated/server";
import { inScope, requireCatalogueEditor } from "./lib/brandAccess";
import { currencyExponent } from "./lib/money";
import { productPrice } from "./lib/pricing";

const MAX_PRODUCTS = 1500;

export const myProducts = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { scope, admin, membership, tenant } = await requireCatalogueEditor(ctx, args.tenantId);
    const all = await ctx.db
      .query("products")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .take(MAX_PRODUCTS);
    const mine = all.filter((p) => inScope(scope, p));

    const categories = await ctx.db
      .query("productCategories")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .collect();
    const categoryName = new Map<Id<"productCategories">, string>(categories.map((c) => [c._id, c.name]));

    const products = [];
    for (const p of mine) {
      const price = await productPrice(ctx, p);
      const files = await ctx.db
        .query("productFiles")
        .withIndex("by_product", (q) => q.eq("productId", p._id))
        .collect();
      const image = files.find((f) => f.kind === "image");
      products.push({
        id: p._id,
        categoryId: p.categoryId,
        categoryName: categoryName.get(p.categoryId) ?? "",
        name: p.name,
        brand: p.brand,
        model: p.model,
        sku: p.sku,
        status: p.status,
        warrantyMonths: p.warrantyMonths ?? null,
        description: p.description ?? "",
        specValues: p.specValues,
        // The price set for it, in whole currency units (null: worked out from cost and margin).
        sellingPrice: p.fixedPrice ? p.fixedPrice.amountMinor / 10 ** currencyExponent(p.fixedPrice.currency) : null,
        // What the shop shows now.
        listPriceMinor: price?.listMinor ?? null,
        imageUrl: image ? await ctx.storage.getUrl(image.storageId) : null,
        images: files.filter((f) => f.kind === "image").length,
        datasheets: files.filter((f) => f.kind === "datasheet").length
      });
    }
    return {
      admin,
      role: membership.role,
      brands: scope === null ? null : [...scope].sort(),
      currency: tenant.defaultCurrency,
      exponent: currencyExponent(tenant.defaultCurrency),
      truncated: all.length >= MAX_PRODUCTS,
      categories: categories
        .filter((c) => c.status === "active")
        .map((c) => ({ id: c._id, key: c.key, name: c.name, specFields: c.specFields.filter((f) => !f.retired) })),
      products: products.sort((a, b) => a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name))
    };
  }
});
