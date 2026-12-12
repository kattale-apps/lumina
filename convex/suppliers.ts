/**
 * Suppliers: brand managers and distributors who offer products to the app.
 *
 *  - Each supplier keeps their own warehouses or shops (with where they are), the stock of each
 *    product there, and their own cost price: what they charge the app. A supplier sees only
 *    their own costs and stock, never another supplier's.
 *  - The super admin sees every offer side by side (cost, pieces, location, and the company's own
 *    stock and cost) and sets the shop price. Suppliers never set the shop price.
 *  - Sales staff in a brand team whom the brand manager lets edit the catalogue work for that
 *    brand manager: the costs and stock they enter are the brand manager's.
 */
import { ConvexError, v } from "convex/values";
import { watchPrices } from "./lib/priceHistory";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { requireTenantMembership } from "./lib/auth";
import { brandManagerAbove, inScope, isSupplierRole, scopeForMembership } from "./lib/brandAccess";
import { currencyExponent, formatMinorUnits, toMinorUnits } from "./lib/money";
import { PRICING_ADMINS, currentCost, productPrice } from "./lib/pricing";
import { getBalance, postMovement } from "./lib/stock";
import { requireText } from "./lib/validation";

type Ctx = QueryCtx | MutationCtx;

const MAX_LOCATIONS = 30;
const MAX_PRODUCTS = 3000;
const MAX_UNITS = 1_000_000;

/** The supplier a member works for: themself (brand manager or distributor), or their brand manager. */
export async function supplierFor(ctx: Ctx, membership: Doc<"memberships">) {
  if (membership.status !== "active") return null;
  if (isSupplierRole(membership.role)) return membership;
  if (membership.canEditCatalogue) return await brandManagerAbove(ctx, membership);
  return null;
}

async function requireSupplier(ctx: Ctx, tenantId: Id<"tenants">) {
  const access = await requireTenantMembership(ctx, tenantId);
  const supplier = await supplierFor(ctx, access.membership);
  if (!supplier) throw new ConvexError("Only brand managers, distributors and resellers keep supplier stock and cost prices.");
  return { ...access, supplier, scope: await scopeForMembership(ctx, access.membership) };
}

async function requireSupplierProduct(ctx: Ctx, productId: Id<"products">) {
  const product = await ctx.db.get(productId);
  if (!product) throw new ConvexError("Product not found.");
  const access = await requireSupplier(ctx, product.tenantId);
  if (!inScope(access.scope, product)) throw new ConvexError("This product is not one of your brands.");
  return { ...access, product };
}

/** A supplier's warehouses and shops. */
export async function locationsOf(ctx: Ctx, tenantId: Id<"tenants">, supplierUserId: Id<"userProfiles">) {
  return (
    await ctx.db
      .query("warehouses")
      .withIndex("by_tenant_owner", (q) => q.eq("tenantId", tenantId).eq("ownerUserId", supplierUserId))
      .collect()
  ).sort((a, b) => a.name.localeCompare(b.name));
}

export function locationView(w: Doc<"warehouses">) {
  return { id: w._id, name: w.name, kind: w.kind ?? "warehouse", location: w.location ?? "", active: w.status === "active" };
}

/** The signed-in supplier's warehouses and shops. */
export const myLocations = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { supplier } = await requireSupplier(ctx, args.tenantId);
    return (await locationsOf(ctx, args.tenantId, supplier.userId)).map(locationView);
  }
});

async function freeCode(ctx: Ctx, tenantId: Id<"tenants">, name: string) {
  const base = name.toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 8) || "LOC";
  for (let n = 1; n < 1000; n++) {
    const code = `S-${base}-${n}`;
    const clash = await ctx.db.query("warehouses").withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId).eq("code", code)).unique();
    if (!clash) return code;
  }
  throw new ConvexError("Could not name this location. Try a different name.");
}

/** Adds a warehouse or shop for the signed-in supplier, or changes one of theirs. */
export const saveLocation = mutation({
  args: {
    tenantId: v.id("tenants"),
    locationId: v.optional(v.id("warehouses")),
    name: v.string(),
    kind: v.union(v.literal("warehouse"), v.literal("shop")),
    location: v.string(),
    active: v.boolean()
  },
  handler: async (ctx, args) => {
    const { profile, supplier } = await requireSupplier(ctx, args.tenantId);
    const name = requireText(args.name, "Name", 80);
    const location = requireText(args.location, "Where it is", 160);
    const status = args.active ? ("active" as const) : ("inactive" as const);
    const now = Date.now();
    if (args.locationId) {
      const existing = await ctx.db.get(args.locationId);
      if (!existing || existing.tenantId !== args.tenantId || existing.ownerUserId !== supplier.userId) {
        throw new ConvexError("This is not one of your locations.");
      }
      const before = { name: existing.name, kind: existing.kind ?? "warehouse", location: existing.location ?? "", status: existing.status };
      const after = { name, kind: args.kind, location, status };
      if (JSON.stringify(before) === JSON.stringify(after)) return { locationId: existing._id, changed: false };
      await ctx.db.patch(existing._id, { ...after, updatedAt: now });
      await recordAudit(ctx, profile, {
        tenantId: args.tenantId, action: "supplier.location_updated", entityType: "warehouses", entityId: existing._id,
        summary: `${name} (${location}) updated.`, metadata: { before, after }
      });
      return { locationId: existing._id, changed: true };
    }
    if ((await locationsOf(ctx, args.tenantId, supplier.userId)).length >= MAX_LOCATIONS) {
      throw new ConvexError(`At most ${MAX_LOCATIONS} warehouses and shops.`);
    }
    const locationId = await ctx.db.insert("warehouses", {
      tenantId: args.tenantId,
      name,
      code: await freeCode(ctx, args.tenantId, name),
      location,
      kind: args.kind,
      ownerUserId: supplier.userId,
      status,
      createdAt: now,
      createdBy: profile.authSubject,
      updatedAt: now
    });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId, action: "supplier.location_added", entityType: "warehouses", entityId: locationId,
      summary: `${args.kind === "shop" ? "Shop" : "Warehouse"} ${name} (${location}) added.`
    });
    return { locationId, changed: true };
  }
});

/** The signed-in supplier's cost price for a product (null takes it away). */
export const setMyCost = mutation({
  args: { productId: v.id("products"), cost: v.union(v.number(), v.null()) },
  handler: async (ctx, args) => {
    const { profile, supplier, product, tenant } = await requireSupplierProduct(ctx, args.productId);
    const currency = tenant.defaultCurrency;
    let amountMinor: number | null = null;
    if (args.cost !== null) {
      if (!Number.isFinite(args.cost) || args.cost <= 0 || args.cost > 10_000_000_000) throw new ConvexError("Enter a cost price above 0.");
      amountMinor = toMinorUnits(args.cost, currency);
    }
    return { changed: await writeSupplierCost(ctx, profile, supplier.userId, product, amountMinor, currency) };
  }
});

/**
 * Records a supplier's own cost for a product (null removes it), with its audit entry and price
 * history. True when it changed. Callers check the supplier may price this product.
 */
export async function writeSupplierCost(
  ctx: MutationCtx,
  profile: Doc<"userProfiles">,
  supplierUserId: Id<"userProfiles">,
  product: Doc<"products">,
  amountMinor: number | null,
  currency: string
) {
  const existing = await ctx.db
    .query("supplierCosts")
    .withIndex("by_product_supplier", (q) => q.eq("productId", product._id).eq("supplierUserId", supplierUserId))
    .unique();
  const before = existing ? { amountMinor: existing.amountMinor, currency: existing.currency } : null;
  if (before?.amountMinor === (amountMinor ?? undefined) && before?.currency === currency) return false;
  if (amountMinor === null && !existing) return false;
  const now = Date.now();
  const prices = await watchPrices(ctx, [product._id]);
  if (amountMinor === null) await ctx.db.delete(existing!._id);
  else if (existing) await ctx.db.patch(existing._id, { amountMinor, currency, updatedAt: now, updatedBy: profile.authSubject });
  else {
    await ctx.db.insert("supplierCosts", {
      tenantId: product.tenantId, productId: product._id, supplierUserId, currency, amountMinor, updatedAt: now, updatedBy: profile.authSubject
    });
  }
  await recordAudit(ctx, profile, {
    tenantId: product.tenantId,
    action: amountMinor === null ? "supplier.cost_removed" : "supplier.cost_set",
    entityType: "supplierCosts",
    entityId: product._id,
    summary: amountMinor === null ? `Cost price for ${product.sku} removed.` : `Cost price for ${product.sku} set to ${formatMinorUnits(amountMinor, currency)}.`,
    metadata: { supplierUserId, before, after: amountMinor === null ? null : { amountMinor, currency } }
  });
  const who = profile.displayName || profile.email || "Supplier";
  const owner = supplierUserId === profile._id ? null : await ctx.db.get(supplierUserId);
  const whose = owner ? `${owner.displayName || owner.email || "the supplier"}'s cost` : "their cost";
  await prices.record(amountMinor === null ? `${who} removed ${whose}` : `${who} set ${whose} to ${formatMinorUnits(amountMinor, currency)}`, profile._id);
  return true;
}

function checkPieces(onHand: number) {
  if (!Number.isInteger(onHand) || onHand < 0 || onHand > MAX_UNITS) {
    throw new ConvexError(`Pieces must be a whole number from 0 to ${MAX_UNITS.toLocaleString()}.`);
  }
}

/** Counts a product's pieces at a location as `onHand`. True when the count changed. */
async function countStock(ctx: MutationCtx, profile: Doc<"userProfiles">, product: Doc<"products">, location: Doc<"warehouses">, onHand: number) {
  const delta = onHand - ((await getBalance(ctx, product._id, location._id))?.onHand ?? 0);
  if (delta === 0) return false;
  await postMovement(ctx, profile, {
    tenantId: product.tenantId,
    product,
    warehouse: location,
    type: "adjustment",
    delta,
    reason: "Stock count by the supplier",
    protectReserved: false
  });
  return true;
}

/**
 * Marks a product at a location as in stock with no count given (or clears the mark). The ledger
 * is untouched: the pieces stay as counted. True when the mark changed.
 */
async function markUncounted(ctx: MutationCtx, product: Doc<"products">, location: Doc<"warehouses">, uncounted: boolean) {
  const balance = await getBalance(ctx, product._id, location._id);
  if (Boolean(balance?.uncounted) === uncounted) return false;
  const now = Date.now();
  if (balance) await ctx.db.patch(balance._id, { uncounted: uncounted || undefined, updatedAt: now });
  else {
    await ctx.db.insert("stockBalances", {
      tenantId: product.tenantId, productId: product._id, warehouseId: location._id, onHand: 0, uncounted: true, updatedAt: now
    });
  }
  return true;
}

/** How many pieces of a product the signed-in supplier has at one of their locations (a stock count). */
export const setMyStock = mutation({
  args: { productId: v.id("products"), locationId: v.id("warehouses"), onHand: v.number() },
  handler: async (ctx, args) => {
    const { profile, supplier, product } = await requireSupplierProduct(ctx, args.productId);
    const location = await ctx.db.get(args.locationId);
    if (!location || location.tenantId !== product.tenantId || location.ownerUserId !== supplier.userId) {
      throw new ConvexError("This is not one of your locations.");
    }
    if (location.status !== "active") throw new ConvexError(`${location.name} is closed. Open it again first.`);
    checkPieces(args.onHand);
    const counted = await countStock(ctx, profile, product, location, args.onHand);
    return { changed: (await markUncounted(ctx, product, location, false)) || counted };
  }
});

/**
 * The "In stock" box on an item: either the pieces the signed-in supplier has at each of the
 * places listed (every other open location of theirs then has none), or, not in stock, none
 * anywhere. All or nothing: a mistake in one line saves none of them.
 */
export const setMyItemStock = mutation({
  args: {
    productId: v.id("products"),
    inStock: v.boolean(),
    // onHand left out: in stock there, but how many is not given.
    places: v.array(v.object({ locationId: v.id("warehouses"), onHand: v.optional(v.number()) }))
  },
  handler: async (ctx, args) => {
    const { profile, supplier, product } = await requireSupplierProduct(ctx, args.productId);
    const open = (await locationsOf(ctx, product.tenantId, supplier.userId)).filter((l) => l.status === "active");
    const byId = new Map(open.map((l) => [l._id as string, l]));
    // Pieces at each place; null: in stock, how many not given.
    const wanted = new Map<string, number | null>();
    if (args.inStock) {
      if (args.places.length === 0) throw new ConvexError("Choose where the stock is.");
      for (const p of args.places) {
        const location = byId.get(p.locationId);
        if (!location) throw new ConvexError("Choose one of your open warehouses or shops.");
        if (wanted.has(p.locationId)) throw new ConvexError(`${location.name} is listed twice.`);
        if (p.onHand === undefined) {
          wanted.set(p.locationId, null);
          continue;
        }
        checkPieces(p.onHand);
        if (p.onHand === 0) throw new ConvexError(`${location.name}: enter how many pieces, 1 or more, or leave it empty.`);
        wanted.set(p.locationId, p.onHand);
      }
    }
    let changed = false;
    for (const location of open) {
      const pieces = wanted.get(location._id);
      changed = (await countStock(ctx, profile, product, location, pieces ?? 0)) || changed;
      changed = (await markUncounted(ctx, product, location, pieces === null)) || changed;
    }
    return { changed };
  }
});

export type Offer = {
  /** Null for the company's own stock and cost. */
  supplierUserId: Id<"userProfiles"> | null;
  name: string;
  role: string | null;
  costMinor: number | null;
  currency: string | null;
  /** When this cost was entered or last changed. */
  costSetAt: number | null;
  /** The company's own cost only: where it came from (a price list, an import, a bulk update). */
  costSource: string | null;
  onHand: number;
  /** In stock at one or more places without a count (onHand counts only the counted pieces). */
  uncounted: boolean;
  locations: { warehouseId: Id<"warehouses">; name: string; kind: string; location: string; onHand: number; uncounted: boolean }[];
};

/** Loads what offers need for many products at once: locations, supplier names and costs. */
export async function offerBook(ctx: Ctx, tenant: Doc<"tenants">) {
  const warehouses = await ctx.db.query("warehouses").withIndex("by_tenant", (q) => q.eq("tenantId", tenant._id)).collect();
  const byId = new Map(warehouses.filter((w) => w.status === "active").map((w) => [w._id as string, w]));
  const memberships = await ctx.db.query("memberships").withIndex("by_tenant", (q) => q.eq("tenantId", tenant._id)).collect();
  const activeSupplier = new Map(memberships.filter((m) => m.status === "active" && isSupplierRole(m.role)).map((m) => [m.userId as string, m]));
  const names = new Map<string, string>();
  for (const userId of activeSupplier.keys()) {
    const p = await ctx.db.get(userId as Id<"userProfiles">);
    names.set(userId, p?.displayName || p?.email || "Supplier");
  }

  /** Every offer for one product, cheapest first. */
  return async function offersFor(product: Doc<"products">): Promise<Offer[]> {
    const offers = new Map<string, Offer>();
    const offerOf = (owner: string | null) => {
      const key = owner ?? "company";
      if (!offers.has(key)) {
        const m = owner ? activeSupplier.get(owner) : null;
        offers.set(key, {
          supplierUserId: owner as Id<"userProfiles"> | null,
          name: owner ? names.get(owner) ?? "Supplier" : `${tenant.name} (company stock)`,
          role: m?.role ?? null,
          costMinor: null,
          currency: null,
          costSetAt: null,
          costSource: null,
          onHand: 0,
          uncounted: false,
          locations: []
        });
      }
      return offers.get(key)!;
    };
    let supplierCost = false;
    for (const c of await ctx.db.query("supplierCosts").withIndex("by_product", (q) => q.eq("productId", product._id)).collect()) {
      if (!activeSupplier.has(c.supplierUserId)) continue;
      Object.assign(offerOf(c.supplierUserId), { costMinor: c.amountMinor, currency: c.currency, costSetAt: c.updatedAt });
      supplierCost = true;
    }
    // A cost from the earlier price list prices the item only until a supplier gives one.
    const earlier = supplierCost ? null : await currentCost(ctx, product._id);
    if (earlier) {
      Object.assign(offerOf(null), { costMinor: earlier.amountMinor, currency: earlier.currency, costSetAt: earlier.createdAt, costSource: earlier.source ?? null });
    }
    for (const b of await ctx.db.query("stockBalances").withIndex("by_product_warehouse", (q) => q.eq("productId", product._id)).collect()) {
      const w = byId.get(b.warehouseId);
      const uncounted = Boolean(b.uncounted);
      if (!w || (b.onHand <= 0 && !uncounted)) continue;
      const owner = w.ownerUserId ?? null;
      if (owner && !activeSupplier.has(owner)) continue;
      const offer = offerOf(owner);
      offer.onHand += Math.max(b.onHand, 0);
      offer.uncounted = offer.uncounted || uncounted;
      offer.locations.push({ warehouseId: w._id, name: w.name, kind: w.kind ?? "warehouse", location: w.location ?? "", onHand: Math.max(b.onHand, 0), uncounted });
    }
    const own = offers.get("company");
    if (own && own.onHand === 0 && !own.uncounted) own.name = "Earlier price list";
    return [...offers.values()].sort(
      (a, b) => (a.costMinor ?? Infinity) - (b.costMinor ?? Infinity) || b.onHand - a.onHand || a.name.localeCompare(b.name)
    );
  };
}

/**
 * Super admin: every product with its offers (each supplier's cost, pieces and locations, and the
 * company's own), the shop price now, and the margin against the cheapest cost.
 */
export const supplyOverview = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { tenant } = await requireTenantMembership(ctx, args.tenantId, PRICING_ADMINS);
    const offersFor = await offerBook(ctx, tenant);
    const products = await ctx.db.query("products").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).take(MAX_PRODUCTS);
    const categories = new Map<string, string>();
    const out = [];
    for (const p of products) {
      if (p.status !== "active") continue;
      if (!categories.has(p.categoryId)) categories.set(p.categoryId, (await ctx.db.get(p.categoryId))?.name ?? "");
      const offers = await offersFor(p);
      const price = await productPrice(ctx, p);
      // The shop price comes from brand managers' and distributors' costs (never a reseller's).
      const cheapest = offers.find((o) => o.role !== "reseller" && o.costMinor !== null && o.currency === (price?.currency ?? tenant.defaultCurrency)) ?? null;
      out.push({
        id: p._id,
        name: p.name,
        brand: p.brand,
        model: p.model,
        sku: p.sku,
        category: categories.get(p.categoryId) ?? "",
        shopPriceMinor: price?.listMinor ?? null,
        fixedPrice: Boolean(price?.fixed),
        lowestCostMinor: cheapest?.costMinor ?? null,
        // Whose cost that is, and when it was entered.
        lowestFrom: cheapest ? { name: cheapest.name, role: cheapest.role, setAt: cheapest.costSetAt } : null,
        suppliers: offers.filter((o) => o.supplierUserId !== null).length,
        onHand: offers.reduce((s, o) => s + o.onHand, 0),
        uncounted: offers.some((o) => o.uncounted),
        offers
      });
    }
    return {
      currency: tenant.defaultCurrency,
      exponent: currencyExponent(tenant.defaultCurrency),
      products: out.sort((a, b) => a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name))
    };
  }
});
