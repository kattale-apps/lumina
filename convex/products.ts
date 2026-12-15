import { ConvexError, v } from "convex/values";
import { watchPrices } from "./lib/priceHistory";
import { batteryRatings, ratingRows, specSearchText } from "./lib/batteryRatings";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { requireTenantMembership } from "./lib/auth";
import { filterForViewer, inScope, requireDetailEditor, requireProductEditor } from "./lib/brandAccess";
import { currencyExponent, formatMinorUnits, toMinorUnits } from "./lib/money";
import {
  PRICING_ADMINS,
  currentCost,
  isPricingAdmin,
  productPrice,
  resolveMarginRule,
  unitCost,
  type UnitCost
} from "./lib/pricing";
import { missingCritical, validateSpecValues, type SpecValues } from "./lib/specValues";
import { requireText, validateCurrency } from "./lib/validation";
import { hiddenShopBrands, shownInShop } from "./shopBrands";

const specValuesArg = v.record(v.string(), v.union(v.number(), v.string(), v.boolean()));
// Full records per page, and light index rows in one go (one cost lookup each for admins).
const PAGE_DEFAULT = 200;
const PAGE_MAX = 200;
const MAX_INDEXED = 3000;
const MAX_FUTURE_MS = 366 * 24 * 60 * 60 * 1000;

/**
 * A SKU as typed, made valid instead of refused: upper case, spaces to hyphens, other characters
 * dropped. Empty when nothing usable was typed (a SKU is then made with {@link skuFor}).
 */
export function normaliseSku(raw: string) {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "-")
    .replace(/[^A-Z0-9._/-]/g, "")
    .replace(/^[^A-Z0-9]+/, "")
    .slice(0, 40);
}

/** Free text that may be left empty; only too long is refused. */
function optionalText(raw: string | undefined, label: string, maxLength: number) {
  const text = (raw ?? "").trim();
  if (text.length > maxLength) throw new ConvexError(`${label} must be ${maxLength} characters or fewer.`);
  return text;
}

/** Brand used when none is typed and the person has no brand of their own to fall back on. */
export const NO_BRAND = "Unbranded";

function validateWarranty(months: number | undefined) {
  if (months === undefined) return undefined;
  if (!Number.isInteger(months) || months < 0 || months > 600) {
    throw new ConvexError("Warranty must be a whole number of months between 0 and 600.");
  }
  return months;
}

async function assertSkuFree(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  sku: string,
  exceptId?: Id<"products">
) {
  const clash = await ctx.db
    .query("products")
    .withIndex("by_tenant_sku", (q) => q.eq("tenantId", tenantId).eq("sku", sku))
    .unique();
  if (clash && clash._id !== exceptId) {
    throw new ConvexError(`A product with SKU "${sku}" already exists.`);
  }
}

/**
 * A product's details, cleaned. Nothing is required (decided 2026-12-09): a blank brand becomes
 * `fallback.brand` (or "Unbranded"), a blank name is made from the brand and model, and a blank
 * SKU comes back empty for {@link skuFor} to make one.
 */
export function productFields(
  args: {
    name: string;
    brand: string;
    supplier?: string;
    model: string;
    sku: string;
    warrantyMonths?: number;
    description?: string;
  },
  fallback: { brand?: string } = {}
) {
  const brand = optionalText(args.brand, "Brand", 60) || fallback.brand || NO_BRAND;
  const model = optionalText(args.model, "Model", 60);
  const name =
    optionalText(args.name, "Product name", 120) ||
    [brand === NO_BRAND ? "" : brand, model].filter(Boolean).join(" ").slice(0, 120) ||
    "Unnamed product";
  const supplier = optionalText(args.supplier, "Supplier", 60);
  const description = optionalText(args.description, "Description", 500);
  return {
    name,
    brand,
    supplier: supplier || undefined,
    model,
    sku: normaliseSku(args.sku),
    warrantyMonths: validateWarranty(args.warrantyMonths),
    description: description || undefined
  };
}

/** The product's SKU: the one typed, or, when left blank, a free one made from its brand and model. */
export async function skuFor(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  fields: { sku: string; brand: string; model: string }
) {
  if (fields.sku) return fields.sku;
  const base =
    normaliseSku([fields.brand === NO_BRAND ? "" : fields.brand, fields.model || "ITEM"].filter(Boolean).join("-")).slice(0, 34) ||
    "ITEM";
  const taken = async (sku: string) =>
    (await ctx.db
      .query("products")
      .withIndex("by_tenant_sku", (q) => q.eq("tenantId", tenantId).eq("sku", sku))
      .unique()) !== null;
  if (!(await taken(base))) return base;
  for (let n = 2; n < 100; n++) {
    if (!(await taken(`${base}-${n}`))) return `${base}-${n}`;
  }
  return `${base.slice(0, 26)}-${Date.now().toString(36).toUpperCase()}`;
}

/** The brand to use when none is typed: the person's own when they have one. */
export function defaultBrand(scope: Set<string> | null) {
  return scope && scope.size ? [...scope].sort()[0] : undefined;
}

/** Everything a product card shows. Cost, margin and supplier only for pricing administrators. */
/** A unit cost as the Products page shows it: amount, whose it is and since when. */
async function costView(ctx: QueryCtx, cost: UnitCost) {
  const supplier = cost.supplierUserId ? await ctx.db.get(cost.supplierUserId) : null;
  return {
    currency: cost.currency,
    amount: formatMinorUnits(cost.amountMinor, cost.currency),
    amountMinor: cost.amountMinor,
    exponent: currencyExponent(cost.currency),
    since: cost.since,
    from: cost.source,
    supplierName: supplier ? supplier.displayName || supplier.email || "Supplier" : null,
    // Kept under its old name: the note of a company cost (its price list or bulk update).
    source: cost.note
  };
}

async function productView(
  ctx: QueryCtx,
  product: Doc<"products">,
  category: Doc<"productCategories">,
  admin: boolean
) {
  const cost = admin ? await unitCost(ctx, product) : null;
  const resolved = await resolveMarginRule(ctx, product);
  const price = await productPrice(ctx, product);
  return {
    id: product._id,
    categoryId: category._id,
    categoryName: category.name,
    name: product.name,
    brand: product.brand,
    // Who the company buys from is commercial information, like cost.
    supplier: admin ? (product.supplier ?? "") : "",
    model: product.model,
    sku: product.sku,
    warrantyMonths: product.warrantyMonths ?? null,
    description: product.description ?? "",
    status: product.status,
    // Deleted by a brand manager (admins only see these).
    discontinued: product.discontinued ? { at: product.discontinued.at, byName: product.discontinued.byName } : null,
    specValues: product.specValues as SpecValues,
    // Battery energy in Wh and kWh (and discharge power in W and kW), shown with the specs.
    ratings: ratingRows(batteryRatings({ ...product, categoryKey: category.key, categoryName: category.name })),
    specSchemaVersion: product.specSchemaVersion,
    addedAt: product.createdAt,
    // Spec definition has moved on since these values were entered.
    specsOutOfDate: product.specSchemaVersion !== category.schemaVersion,
    missingCritical: missingCritical(category, product.specValues as SpecValues),
    listPrice: price ? { currency: price.currency, amount: price.list } : null,
    pricing: admin
      ? {
          cost: cost ? await costView(ctx, cost) : null,
          // The shop price as cost plus margin, even when a fixed price is set instead.
          fixedPrice: price?.fixed ?? false,
          marginPercent: resolved ? resolved.rule.marginBps / 100 : null,
          floorMarginPercent: resolved ? resolved.rule.floorMarginBps / 100 : null,
          floorPrice: price ? { currency: price.currency, amount: price.floor } : null,
          ruleSource: resolved?.source ?? null
        }
      : null
  };
}

/** Loads categories once each and drops products the viewer may not see. */
function categoryCache(ctx: QueryCtx) {
  const cache = new Map<Id<"productCategories">, Doc<"productCategories"> | null>();
  return async (id: Id<"productCategories">) => {
    if (!cache.has(id)) cache.set(id, await ctx.db.get(id));
    return cache.get(id) ?? null;
  };
}

function visible(product: Doc<"products">, category: Doc<"productCategories"> | null, tenantId: Id<"tenants">, admin: boolean) {
  if (product.tenantId !== tenantId || !category) return false;
  return admin || (product.status === "active" && category.status === "active");
}

/**
 * Full product records, one page at a time (by creation order). Used to sync the offline
 * catalogue; screens use productIndex + productDetails instead.
 */
export const listProducts = query({
  args: {
    tenantId: v.id("tenants"),
    categoryId: v.optional(v.id("productCategories")),
    cursor: v.optional(v.union(v.string(), v.null())),
    pageSize: v.optional(v.number())
  },
  handler: async (ctx, args) => {
    const { membership } = await requireTenantMembership(ctx, args.tenantId);
    const admin = isPricingAdmin(membership.role);
    const numItems = Math.min(Math.max(Math.floor(args.pageSize ?? PAGE_DEFAULT), 1), PAGE_MAX);

    const { categoryId } = args;
    const base = categoryId
      ? ctx.db.query("products").withIndex("by_category", (q) => q.eq("categoryId", categoryId))
      : ctx.db.query("products").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId));
    const page = await base.paginate({ cursor: args.cursor ?? null, numItems });

    const categoryOf = categoryCache(ctx);
    const items = [];
    for (const product of await filterForViewer(ctx, args.tenantId, page.page)) {
      const category = await categoryOf(product.categoryId);
      if (!visible(product, category, args.tenantId, admin)) continue;
      items.push(await productView(ctx, product, category!, admin));
    }
    return {
      canManage: admin,
      products: items.sort((a, b) => a.name.localeCompare(b.name)),
      isDone: page.isDone,
      continueCursor: page.continueCursor
    };
  }
});

/**
 * A light row for every product: enough to filter, sort, count and bulk-reprice the whole
 * catalogue in the browser, while full cards are fetched a page at a time (productDetails).
 */
export const productIndex = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { membership } = await requireTenantMembership(ctx, args.tenantId);
    const admin = isPricingAdmin(membership.role);
    const products = await filterForViewer(ctx, args.tenantId, await ctx.db
      .query("products")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .take(MAX_INDEXED + 1));

    const categoryOf = categoryCache(ctx);
    const rows = [];
    for (const product of products.slice(0, MAX_INDEXED)) {
      const category = await categoryOf(product.categoryId);
      if (!visible(product, category, args.tenantId, admin)) continue;
      const cost = admin ? await unitCost(ctx, product) : null;
      rows.push({
        id: product._id,
        categoryId: product.categoryId,
        categoryName: category!.name,
        name: product.name,
        brand: product.brand,
        supplier: admin ? (product.supplier ?? "") : "",
        model: product.model,
        sku: product.sku,
        // Description, saved sizes with units and battery ratings, for the search box.
        searchText: `${product.description ?? ""} ${specSearchText({ ...product, categoryKey: category!.key, categoryName: category!.name }, category!.specFields.filter((f) => !f.retired))}`,
        status: product.status,
        discontinued: Boolean(product.discontinued),
        addedAt: product.createdAt,
        pricing: admin
          ? {
              cost: cost
                ? {
                    currency: cost.currency,
                    amount: formatMinorUnits(cost.amountMinor, cost.currency),
                    since: cost.since,
                    from: cost.source
                  }
                : null
            }
          : null
      });
    }
    return {
      canManage: admin,
      // More products than one index can hold; the newest are left out until we page the index too.
      truncated: products.length > MAX_INDEXED,
      products: rows.sort((a, b) => a.name.localeCompare(b.name))
    };
  }
});

/** Full cards for the products on the current page, in the order asked for. */
export const productDetails = query({
  args: { tenantId: v.id("tenants"), ids: v.array(v.id("products")) },
  handler: async (ctx, args) => {
    if (args.ids.length > PAGE_MAX) throw new ConvexError(`At most ${PAGE_MAX} products at a time.`);
    const { membership } = await requireTenantMembership(ctx, args.tenantId);
    const admin = isPricingAdmin(membership.role);
    const categoryOf = categoryCache(ctx);
    const inactive = await hiddenShopBrands(ctx, args.tenantId);
    const items = [];
    for (const id of args.ids) {
      const product = await ctx.db.get(id);
      if (!product) continue;
      const category = await categoryOf(product.categoryId);
      if (!visible(product, category, args.tenantId, admin)) continue;
      // An inactive brand: out of the shop and recommendations, kept here for staff.
      items.push({ ...(await productView(ctx, product, category!, admin)), brandInactive: !shownInShop(inactive, product) });
    }
    return { canManage: admin, products: items };
  }
});

export const createProduct = mutation({
  args: {
    tenantId: v.id("tenants"),
    categoryId: v.id("productCategories"),
    name: v.string(),
    brand: v.string(),
    supplier: v.optional(v.string()),
    model: v.string(),
    sku: v.string(),
    warrantyMonths: v.optional(v.number()),
    description: v.optional(v.string()),
    specValues: specValuesArg
  },
  handler: async (ctx, args) => {
    // Admins add any product; a brand team adds products of its own brands.
    const { profile, scope, admin } = await requireDetailEditor(ctx, args.tenantId);
    if (!admin) args = { ...args, supplier: undefined };
    const fields = productFields(args, { brand: defaultBrand(scope) });
    if (!inScope(scope, fields)) throw new ConvexError("You can only add products of your own brands.");

    const category = await ctx.db.get(args.categoryId);
    if (!category || category.tenantId !== args.tenantId) {
      throw new ConvexError("Category not found.");
    }
    if (category.status !== "active") {
      throw new ConvexError("This category is archived. Restore it before adding products.");
    }

    fields.sku = await skuFor(ctx, args.tenantId, fields);
    await assertSkuFree(ctx, args.tenantId, fields.sku);
    const specValues = validateSpecValues(category, args.specValues);

    const now = Date.now();
    const productId = await ctx.db.insert("products", {
      tenantId: args.tenantId,
      categoryId: category._id,
      ...fields,
      specValues,
      specSchemaVersion: category.schemaVersion,
      status: "active",
      createdAt: now,
      createdBy: profile.authSubject,
      updatedAt: now
    });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "product.created",
      entityType: "products",
      entityId: productId,
      summary: `Product ${fields.sku} (${fields.name}) created.`,
      metadata: { after: { ...fields, categoryKey: category.key, specValues } }
    });
    return { productId, sku: fields.sku, name: fields.name, missingCritical: missingCritical(category, specValues) };
  }
});

export const updateProduct = mutation({
  args: {
    productId: v.id("products"),
    name: v.string(),
    brand: v.string(),
    supplier: v.optional(v.string()),
    model: v.string(),
    sku: v.string(),
    warrantyMonths: v.optional(v.number()),
    description: v.optional(v.string()),
    specValues: specValuesArg,
    status: v.union(v.literal("active"), v.literal("archived"))
  },
  handler: async (ctx, args) => {
    const product = await ctx.db.get(args.productId);
    if (!product) throw new ConvexError("Product not found.");
    // Admins edit any product; a brand team edits its own brands' products and cannot move one
    // to a brand outside them. Who supplies it stays an admin matter.
    const { profile, scope, admin } = await requireProductEditor(ctx, product);
    if (!admin) args = { ...args, supplier: product.supplier };
    // Left blank on an edit: the brand and SKU stay as they were.
    const fields = productFields(args, { brand: product.brand });
    if (!fields.sku) fields.sku = product.sku;
    if (!inScope(scope, fields)) throw new ConvexError("You can only use your own brands.");

    const category = await ctx.db.get(product.categoryId);
    if (!category) throw new ConvexError("Category not found.");

    await assertSkuFree(ctx, product.tenantId, fields.sku, product._id);
    const specValues = validateSpecValues(category, args.specValues);

    const before = {
      name: product.name,
      brand: product.brand,
      supplier: product.supplier,
      model: product.model,
      sku: product.sku,
      warrantyMonths: product.warrantyMonths,
      description: product.description,
      specValues: product.specValues,
      status: product.status
    };
    const after = { ...fields, specValues, status: args.status };
    if (sameValue(before, after)) return { changed: false };

    await ctx.db.patch(product._id, {
      ...after,
      // An admin putting a deleted product back on sale restores it to the brand catalogue too.
      ...(args.status === "active" && product.discontinued ? { discontinued: undefined } : {}),
      specSchemaVersion: category.schemaVersion,
      updatedAt: Date.now()
    });
    await recordAudit(ctx, profile, {
      tenantId: product.tenantId,
      action: "product.updated",
      entityType: "products",
      entityId: product._id,
      summary: `Product ${fields.sku} updated.`,
      metadata: { before, after }
    });
    return { changed: true };
  }
});

/**
 * A brand manager deletes one of their brand's products. It is not removed: it goes off sale, is
 * marked "Discontinued by brand manager" and disappears from every brand view (theirs, their team's
 * and distributors'). Admins still see it with the mark, and can restore it.
 */
export const discontinueProduct = mutation({
  args: { productId: v.id("products") },
  handler: async (ctx, args) => {
    const product = await ctx.db.get(args.productId);
    if (!product) throw new ConvexError("Product not found.");
    const { profile, membership } = await requireProductEditor(ctx, product);
    if (membership.role !== "brand_manager") throw new ConvexError("Only a brand manager can delete a product here.");
    const at = Date.now();
    await ctx.db.patch(product._id, {
      status: "archived",
      discontinued: { at, byUserId: profile._id, byName: profile.displayName || profile.email || "Brand manager" },
      updatedAt: at
    });
    await recordAudit(ctx, profile, {
      tenantId: product.tenantId,
      action: "product.discontinued",
      entityType: "products",
      entityId: product._id,
      summary: `${product.sku} deleted by the brand manager (kept for admins as discontinued).`,
      metadata: { before: product.status, after: "archived" }
    });
    return { discontinued: true };
  }
});

/** An admin brings a deleted product back to the brand catalogue. It stays off sale until put on sale. */
export const restoreDiscontinued = mutation({
  args: { productId: v.id("products") },
  handler: async (ctx, args) => {
    const product = await ctx.db.get(args.productId);
    if (!product) throw new ConvexError("Product not found.");
    const { profile, admin } = await requireProductEditor(ctx, product);
    if (!admin) throw new ConvexError("Only an administrator can restore a deleted product.");
    if (!product.discontinued) return { changed: false };
    await ctx.db.patch(product._id, { discontinued: undefined, updatedAt: Date.now() });
    await recordAudit(ctx, profile, {
      tenantId: product.tenantId,
      action: "product.restored",
      entityType: "products",
      entityId: product._id,
      summary: `${product.sku} restored to the brand catalogue (still off sale).`
    });
    return { changed: true };
  }
});

/** Compares plain objects regardless of key order. */
function sameValue(a: unknown, b: unknown) {
  const sorted = (_: string, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => x.localeCompare(y)))
      : value;
  return JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
}

/** Records a new base cost. History is append-only; the latest effective record applies. */
export const setCost = mutation({
  args: {
    productId: v.id("products"),
    currency: v.string(),
    amount: v.number(),
    effectiveFrom: v.optional(v.number())
  },
  handler: async (ctx, args) => {
    const product = await ctx.db.get(args.productId);
    if (!product) throw new ConvexError("Product not found.");
    const { profile, tenant } = await requireTenantMembership(
      ctx,
      product.tenantId,
      PRICING_ADMINS
    );

    const currency = validateCurrency(args.currency);
    if (!tenant.supportedCurrencies.includes(currency)) {
      throw new ConvexError(
        `${currency} is not a supported currency. Add it in company settings first.`
      );
    }
    const amountMinor = toMinorUnits(args.amount, currency);
    if (amountMinor <= 0) throw new ConvexError("Cost must be greater than zero.");

    const now = Date.now();
    const effectiveFrom = args.effectiveFrom ?? now;
    if (!Number.isFinite(effectiveFrom) || effectiveFrom > now + MAX_FUTURE_MS) {
      throw new ConvexError("The effective date cannot be more than a year in the future.");
    }

    const previous = await currentCost(ctx, product._id, now);
    const prices = await watchPrices(ctx, [product._id]);
    const costId = await ctx.db.insert("costRecords", {
      tenantId: product.tenantId,
      productId: product._id,
      currency,
      amountMinor,
      effectiveFrom,
      createdAt: now,
      createdBy: profile.authSubject
    });
    await recordAudit(ctx, profile, {
      tenantId: product.tenantId,
      action: "product.cost_set",
      entityType: "products",
      entityId: product._id,
      summary: `Cost set for ${product.sku}.`,
      metadata: {
        before: previous
          ? { currency: previous.currency, amountMinor: previous.amountMinor }
          : null,
        after: { currency, amountMinor, effectiveFrom }
      }
    });
    await prices.record(`Company cost set to ${formatMinorUnits(amountMinor, currency)}`, profile._id);
    return { costId };
  }
});

const MAX_BULK_COSTS = 300;

/**
 * Sets new costs for many products at once (a category, a brand, or a hand-picked set), e.g. when a
 * supplier sends a new price list. All or nothing: one bad line stops the whole update.
 */
export const setCosts = mutation({
  args: {
    tenantId: v.id("tenants"),
    currency: v.string(),
    changes: v.array(v.object({ productId: v.id("products"), amount: v.number() })),
    // Shown next to the price afterwards, e.g. "LC Star price list 1 Dec" or "Bulk +5%".
    note: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    const { profile, tenant } = await requireTenantMembership(ctx, args.tenantId, PRICING_ADMINS);
    if (args.changes.length === 0) throw new ConvexError("Choose at least one product to update.");
    if (args.changes.length > MAX_BULK_COSTS) {
      throw new ConvexError(`Update at most ${MAX_BULK_COSTS} products at a time.`);
    }
    const currency = validateCurrency(args.currency);
    if (!tenant.supportedCurrencies.includes(currency)) {
      throw new ConvexError(`${currency} is not a supported currency. Add it in company settings first.`);
    }
    const note = args.note?.trim() ? requireText(args.note, "Note", 80) : undefined;
    if (new Set(args.changes.map((c) => c.productId)).size !== args.changes.length) {
      throw new ConvexError("A product appears twice in this update.");
    }

    const now = Date.now();
    const prices = await watchPrices(ctx, args.changes.map((c) => c.productId));
    let changed = 0;
    for (const change of args.changes) {
      const product = await ctx.db.get(change.productId);
      if (!product || product.tenantId !== args.tenantId) throw new ConvexError("Product not found.");
      const amountMinor = toMinorUnits(change.amount, currency);
      if (amountMinor <= 0) throw new ConvexError(`The new cost for ${product.sku} must be greater than zero.`);

      const previous = await currentCost(ctx, product._id, now);
      if (previous && previous.amountMinor === amountMinor && previous.currency === currency) continue;
      await ctx.db.insert("costRecords", {
        tenantId: args.tenantId,
        productId: product._id,
        currency,
        amountMinor,
        effectiveFrom: now,
        source: note,
        createdAt: now,
        createdBy: profile.authSubject
      });
      await recordAudit(ctx, profile, {
        tenantId: args.tenantId,
        action: "product.cost_set",
        entityType: "products",
        entityId: product._id,
        summary: `Cost set for ${product.sku}${note ? ` (${note})` : ""}.`,
        metadata: {
          before: previous ? { currency: previous.currency, amountMinor: previous.amountMinor } : null,
          after: { currency, amountMinor, effectiveFrom: now, source: note ?? null }
        }
      });
      changed++;
    }
    await prices.record(`Company cost updated${note ? ` (${note})` : ""}`, profile._id);
    return { changed, unchanged: args.changes.length - changed };
  }
});

/** How a product's cost and shop price have moved, newest first (pricing administrators). */
export const priceHistory = query({
  args: { productId: v.id("products") },
  handler: async (ctx, args) => {
    const product = await ctx.db.get(args.productId);
    if (!product) throw new ConvexError("Product not found.");
    await requireTenantMembership(ctx, product.tenantId, PRICING_ADMINS);
    const rows = await ctx.db.query("priceHistory").withIndex("by_product_time", (q) => q.eq("productId", product._id)).order("desc").take(100);
    const names = new Map<string, string>();
    const nameOf = async (id: Id<"userProfiles"> | undefined) => {
      if (!id) return null;
      if (!names.has(id)) {
        const p = await ctx.db.get(id);
        names.set(id, p?.displayName || p?.email || "Someone");
      }
      return names.get(id)!;
    };
    const out = [];
    for (const r of rows) {
      out.push({
        id: r._id,
        at: r.at,
        shopPrice: r.amountMinor !== undefined && r.currency ? formatMinorUnits(r.amountMinor, r.currency) : null,
        currency: r.currency ?? null,
        fixed: r.fixed,
        cost: r.costMinor !== undefined && r.currency ? formatMinorUnits(r.costMinor, r.currency) : r.costMinor !== undefined ? String(r.costMinor) : null,
        costFrom: r.costSource ?? null,
        supplier: await nameOf(r.supplierUserId),
        marginPercent: r.marginBps !== undefined ? r.marginBps / 100 : null,
        cause: r.cause,
        by: await nameOf(r.byUserId)
      });
    }
    return out;
  }
});

export const costHistory = query({
  args: { productId: v.id("products") },
  handler: async (ctx, args) => {
    const product = await ctx.db.get(args.productId);
    if (!product) throw new ConvexError("Product not found.");
    await requireTenantMembership(ctx, product.tenantId, PRICING_ADMINS);

    const records = await ctx.db
      .query("costRecords")
      .withIndex("by_product_effective", (q) => q.eq("productId", product._id))
      .order("desc")
      .take(20);
    const now = Date.now();
    // Newest first, so the first record already in effect is the one that applies.
    const inForceId = records.find((r) => r.effectiveFrom <= now)?._id;
    return records.map((r) => ({
      id: r._id,
      currency: r.currency,
      amount: formatMinorUnits(r.amountMinor, r.currency),
      effectiveFrom: r.effectiveFrom,
      inForce: r._id === inForceId
    }));
  }
});

/**
 * Moves a product to another category with specifications for that category, e.g. a portable power
 * unit filed as a battery. Run from the command line only:
 * npx convex run products:moveToCategory '{"tenantSlug":"…","sku":"…","categoryKey":"…","specValues":{…},"reason":"…","actorEmail":"…"}'
 */
export const moveToCategory = internalMutation({
  args: {
    tenantSlug: v.string(),
    sku: v.string(),
    categoryKey: v.string(),
    specValues: v.record(v.string(), v.union(v.number(), v.string(), v.boolean())),
    reason: v.string(),
    actorEmail: v.string()
  },
  handler: async (ctx, args) => {
    const tenant = await ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", args.tenantSlug)).unique();
    if (!tenant) throw new ConvexError("Company not found.");
    const product = await ctx.db
      .query("products")
      .withIndex("by_tenant_sku", (q) => q.eq("tenantId", tenant._id).eq("sku", args.sku))
      .unique();
    if (!product) throw new ConvexError(`Product ${args.sku} not found.`);
    const category = await ctx.db
      .query("productCategories")
      .withIndex("by_tenant_key", (q) => q.eq("tenantId", tenant._id).eq("key", args.categoryKey))
      .unique();
    if (!category || category.status !== "active") throw new ConvexError(`Category ${args.categoryKey} not found.`);
    const actor = (await ctx.db.query("userProfiles").collect()).find((p) => p.email?.toLowerCase() === args.actorEmail.toLowerCase());
    if (!actor) throw new ConvexError("Staff member not found.");
    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_user_tenant", (q) => q.eq("userId", actor._id).eq("tenantId", tenant._id))
      .unique();
    if (!membership || membership.status !== "active" || membership.role !== "super_admin") {
      throw new ConvexError("The staff member must be an active super admin.");
    }
    const reason = requireText(args.reason, "Reason", 200);
    const specValues = validateSpecValues(category, args.specValues);
    const before = { categoryId: product.categoryId, specValues: product.specValues };
    await ctx.db.patch(product._id, {
      categoryId: category._id,
      specValues,
      specSchemaVersion: category.schemaVersion,
      updatedAt: Date.now()
    });
    await recordAudit(ctx, actor, {
      tenantId: tenant._id,
      action: "product.category_moved",
      entityType: "products",
      entityId: product._id,
      summary: `${product.sku} moved to ${category.name}: ${reason}`,
      metadata: { before, after: { categoryId: category._id, specValues } }
    });
    return { moved: product.sku, to: category.name, specValues };
  }
});

/**
 * Sets the recommended depth of discharge (%) on every lithium battery of the given brands, e.g.
 * the figures a brand publishes. Run from the command line only:
 * npx convex run products:setLithiumDod '{"tenantSlug":"…","brands":["Lumina"],"dod":80,"actorEmail":"…"}'
 */
export const setLithiumDod = internalMutation({
  args: { tenantSlug: v.string(), brands: v.array(v.string()), dod: v.number(), actorEmail: v.string() },
  handler: async (ctx, args) => {
    if (!Number.isInteger(args.dod) || args.dod < 10 || args.dod > 100) throw new ConvexError("Depth of discharge must be a whole % from 10 to 100.");
    const tenant = await ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", args.tenantSlug)).unique();
    if (!tenant) throw new ConvexError("Company not found.");
    const actor = (await ctx.db.query("userProfiles").collect()).find((p) => p.email?.toLowerCase() === args.actorEmail.toLowerCase());
    const membership = actor
      ? await ctx.db.query("memberships").withIndex("by_user_tenant", (q) => q.eq("userId", actor._id).eq("tenantId", tenant._id)).unique()
      : null;
    if (!actor || membership?.status !== "active" || membership.role !== "super_admin") throw new ConvexError("The staff member must be an active super admin.");
    const category = await ctx.db.query("productCategories").withIndex("by_tenant_key", (q) => q.eq("tenantId", tenant._id).eq("key", "battery")).unique();
    if (!category) throw new ConvexError("No battery category.");
    const wanted = new Set(args.brands.map((b) => b.trim().replace(/\s+/g, " ").toLowerCase()));
    const changed: string[] = [];
    for (const product of await ctx.db.query("products").withIndex("by_category", (q) => q.eq("categoryId", category._id)).collect()) {
      const chemistry = String(product.specValues.chemistry ?? "");
      if (!wanted.has(product.brand.trim().replace(/\s+/g, " ").toLowerCase())) continue;
      if (chemistry !== "LiFePO4" && !chemistry.startsWith("Lithium")) continue;
      const before = product.specValues.recommended_dod ?? null;
      if (before === args.dod) continue;
      await ctx.db.patch(product._id, { specValues: { ...product.specValues, recommended_dod: args.dod }, updatedAt: Date.now() });
      await recordAudit(ctx, actor, {
        tenantId: tenant._id,
        action: "product.updated",
        entityType: "products",
        entityId: product._id,
        summary: `${product.sku} depth of discharge set to ${args.dod}%.`,
        metadata: { before: { recommended_dod: before }, after: { recommended_dod: args.dod } }
      });
      changed.push(product.sku);
    }
    return { changed: changed.length, skus: changed };
  }
});
