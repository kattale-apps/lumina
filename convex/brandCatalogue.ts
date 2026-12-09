/**
 * The Brand catalogue page. A brand manager (and their allowed staff) owns their brands' products:
 * details, specs, warranty, photos, spec sheets, on sale or not. A distributor picks from the same
 * products and gives only their own cost price, stock and warehouses or shops. Every supplier sees
 * their own cost and stock. Admins see every brand and
 * set the shop price. Other suppliers' costs and the company's cost are never returned here.
 */
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { query } from "./_generated/server";
import { inScope, requireCatalogueEditor } from "./lib/brandAccess";
import { currencyExponent } from "./lib/money";
import { isPricingAdmin, productPrice } from "./lib/pricing";
import { getBalance } from "./lib/stock";
import { locationView, locationsOf, supplierFor } from "./suppliers";
import { orderedImages } from "./lib/photoOrder";

const MAX_PRODUCTS = 1500;

export const myProducts = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { scope, admin, membership, tenant, editsDetails } = await requireCatalogueEditor(ctx, args.tenantId);
    const all = await ctx.db
      .query("products")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .take(MAX_PRODUCTS);
    // A product a brand manager deleted is gone from every brand view; admins still see it.
    const mine = all.filter((p) => inScope(scope, p) && (admin || !p.discontinued));

    const categories = await ctx.db
      .query("productCategories")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .collect();
    const categoryName = new Map<Id<"productCategories">, string>(categories.map((c) => [c._id, c.name]));

    // A supplier (or a team member working for their brand manager): their own cost and stock.
    const supplier = await supplierFor(ctx, membership);
    const locations = supplier ? await locationsOf(ctx, args.tenantId, supplier.userId) : [];
    const myCosts = new Map<string, number>();
    if (supplier) {
      const rows = await ctx.db
        .query("supplierCosts")
        .withIndex("by_tenant_supplier", (q) => q.eq("tenantId", args.tenantId).eq("supplierUserId", supplier.userId))
        .collect();
      for (const r of rows) myCosts.set(r.productId, r.amountMinor);
    }

    const products = [];
    for (const p of mine) {
      const price = await productPrice(ctx, p);
      const files = await ctx.db
        .query("productFiles")
        .withIndex("by_product", (q) => q.eq("productId", p._id))
        .collect();
      const [image] = await orderedImages(ctx, args.tenantId, files);
      const balances = await Promise.all(locations.map(async (l) => [l._id as string, await getBalance(ctx, p._id, l._id)] as const));
      products.push({
        id: p._id,
        categoryId: p.categoryId,
        categoryName: categoryName.get(p.categoryId) ?? "",
        name: p.name,
        brand: p.brand,
        model: p.model,
        sku: p.sku,
        status: p.status,
        discontinued: p.discontinued ? { at: p.discontinued.at, byName: p.discontinued.byName } : null,
        warrantyMonths: p.warrantyMonths ?? null,
        description: p.description ?? "",
        specValues: p.specValues,
        // The price set for it, in whole currency units (null: worked out from cost and margin).
        sellingPrice: p.fixedPrice ? p.fixedPrice.amountMinor / 10 ** currencyExponent(p.fixedPrice.currency) : null,
        // What the shop shows now.
        listPriceMinor: price?.listMinor ?? null,
        // The supplier's own cost price (minor units) and pieces at each of their locations.
        myCostMinor: myCosts.get(p._id) ?? null,
        myStock: Object.fromEntries(balances.map(([id, b]) => [id, b?.onHand ?? 0])) as Record<string, number>,
        // Locations where it is in stock but how many was not given.
        myUncounted: balances.filter(([, b]) => b?.uncounted).map(([id]) => id),
        imageUrl: image ? await ctx.storage.getUrl(image.storageId) : null,
        images: files.filter((f) => f.kind === "image").length,
        datasheets: files.filter((f) => f.kind === "datasheet").length
      });
    }
    return {
      admin,
      role: membership.role,
      // False for distributors: they only give their own cost, stock and locations.
      editsDetails,
      // Only the super admin (and pricing administrator) sets the shop price.
      setsShopPrice: isPricingAdmin(membership.role),
      // name: who a team member enters costs and stock for (null when it is the viewer's own).
      supplier: supplier
        ? {
            name: supplier.userId === membership.userId ? null : (await ctx.db.get(supplier.userId))?.displayName || "your team lead",
            locations: locations.map(locationView)
          }
        : null,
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
