/**
 * The Sourcing shop: resellers buy from the app at the source price.
 *
 *  - Source price = the brand manager's distribution price (their cost price for their brand's
 *    product) + the source margin (a company setting, 5% unless the super admin changes it). It
 *    is separate from the public shop's margin rules, and a product whose brand manager has not
 *    given a price yet cannot be sourced.
 *  - Resellers see the source price, the public shop price beside it, and whether it is in stock
 *    anywhere, never another supplier's cost or name.
 *  - A source order is a shop order (kind "source") paid up front before anything is assigned for
 *    fulfilment. Until MicroPay is connected, the super admin marks the payment received; the
 *    super admin then assigns each item in priority order: brand manager, then distributors, then
 *    other resellers (convex/shop.ts orderOptions).
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { requireTenantMembership } from "./lib/auth";
import { inScope } from "./lib/brands";
import { currencyExponent, formatMinorUnits } from "./lib/money";
import { orderedImages } from "./lib/photoOrder";
import { productPrice } from "./lib/pricing";
import { withSourceMargin } from "./lib/sourcing";
import { requireText } from "./lib/validation";
import { nextOrderNumber, orderNumber } from "./shop";
import { hiddenShopBrands, shownInShop } from "./shopBrands";
import { offerBook } from "./suppliers";
import { startFullPaymentForOrder } from "./payments";
import { payFromWallet } from "./wallets";

export const DEFAULT_SOURCE_MARGIN = 5;
const MAX_LINES = 50;
const MAX_QUANTITY = 10_000;
const MAX_PRODUCTS = 3000;

export function sourceMarginOf(tenant: Doc<"tenants">) {
  return tenant.sourceMarginPercent ?? DEFAULT_SOURCE_MARGIN;
}


/**
 * The brand manager's distribution price of each product: the cost price of an active brand
 * manager whose brands cover it, in the company's currency (the lowest, if two brand managers
 * share a brand). Loads the brand managers once.
 */
export async function distributionPrices(ctx: QueryCtx, tenant: Doc<"tenants">) {
  const managers = (await ctx.db.query("memberships").withIndex("by_tenant", (q) => q.eq("tenantId", tenant._id)).collect()).filter(
    (m) => m.status === "active" && m.role === "brand_manager"
  );
  const byUser = new Map(managers.map((m) => [m.userId as string, m]));
  return async function distributionPrice(product: Doc<"products">): Promise<number | null> {
    let best: number | null = null;
    for (const c of await ctx.db.query("supplierCosts").withIndex("by_product", (q) => q.eq("productId", product._id)).collect()) {
      const m = byUser.get(c.supplierUserId);
      if (!m || c.currency !== tenant.defaultCurrency) continue;
      if (!inScope(new Set(m.allowedBrands ?? []), product)) continue;
      if (best === null || c.amountMinor < best) best = c.amountMinor;
    }
    return best;
  };
}

const SOURCING_ROLES = ["reseller", "super_admin"] as const;

/** The Sourcing shop: every product on sale, with its source price, shop price and availability. */
export const catalogue = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { tenant, profile, membership } = await requireTenantMembership(ctx, args.tenantId, SOURCING_ROLES);
    const percent = sourceMarginOf(tenant);
    const distributionPrice = await distributionPrices(ctx, tenant);
    const offersFor = await offerBook(ctx, tenant);
    const hidden = await hiddenShopBrands(ctx, tenant._id);
    const categories = new Map<string, Doc<"productCategories"> | null>();
    const products = await ctx.db.query("products").withIndex("by_tenant", (q) => q.eq("tenantId", tenant._id)).take(MAX_PRODUCTS);
    const out = [];
    for (const p of products) {
      if (p.status !== "active" || p.discontinued || !shownInShop(hidden, p)) continue;
      if (!categories.has(p.categoryId)) categories.set(p.categoryId, await ctx.db.get(p.categoryId));
      const category = categories.get(p.categoryId);
      if (!category || category.status !== "active") continue;
      const distribution = await distributionPrice(p);
      const shop = await productPrice(ctx, p);
      // In stock anywhere but the reseller's own warehouses.
      const inStock = (await offersFor(p)).some((o) => o.supplierUserId !== profile._id && (o.onHand > 0 || o.uncounted));
      const [photo] = await orderedImages(ctx, tenant._id, await ctx.db.query("productFiles").withIndex("by_product", (q) => q.eq("productId", p._id)).collect());
      out.push({
        id: p._id,
        name: p.name,
        brand: p.brand,
        model: p.model,
        sku: p.sku,
        category: category.name,
        warrantyMonths: p.warrantyMonths ?? null,
        imageUrl: photo ? await ctx.storage.getUrl(photo.storageId) : null,
        sourcePriceMinor: distribution === null ? null : withSourceMargin(distribution, percent),
        shopPriceMinor: shop && shop.currency === tenant.defaultCurrency ? shop.listMinor : null,
        inStock
      });
    }
    out.sort((a, b) => Number(b.sourcePriceMinor !== null) - Number(a.sourcePriceMinor !== null) || a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name));
    return {
      currency: tenant.defaultCurrency,
      exponent: currencyExponent(tenant.defaultCurrency),
      marginPercent: percent,
      admin: membership.role === "super_admin",
      products: out
    };
  }
});

/**
 * A Sourcing shop order at the source price, paid 100% at checkout (a payment plan when a
 * "pay in full" option is switched on; otherwise a finance agent or the super admin marks it
 * received) or straight from the buyer's wallet. Also used for Stock Finance purchases, whose units
 * are delivered to Solar Switch's warehouse (convex/stockFinance.ts).
 */
export async function placeSourceOrder(
  ctx: MutationCtx,
  o: {
    tenant: Doc<"tenants">;
    buyer: Doc<"userProfiles">;
    resellerUserId: Id<"userProfiles">;
    items: { productId: Id<"products">; quantity: number }[];
    deliveryLocation: string;
    note?: string;
    pay: "checkout" | "wallet";
  }
) {
  const { tenant, buyer } = o;
  if (o.items.length === 0) throw new ConvexError("Add at least one product to your order.");
  if (o.items.length > MAX_LINES) throw new ConvexError(`An order can have at most ${MAX_LINES} products.`);
  const deliveryLocation = requireText(o.deliveryLocation, "Delivery location", 200);
  const note = o.note?.trim() ? requireText(o.note, "Note", 500) : undefined;
  const percent = sourceMarginOf(tenant);
  const distributionPrice = await distributionPrices(ctx, tenant);
  const hidden = await hiddenShopBrands(ctx, tenant._id);
  const seen = new Set<string>();
  const lines = [];
  let total = 0;
  for (const item of o.items) {
    if (seen.has(item.productId)) throw new ConvexError("A product is listed twice.");
    seen.add(item.productId);
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > MAX_QUANTITY) {
      throw new ConvexError(`Quantity must be a whole number from 1 to ${MAX_QUANTITY.toLocaleString("en-US")}.`);
    }
    const product = await ctx.db.get(item.productId);
    if (!product || product.tenantId !== tenant._id || product.status !== "active" || product.discontinued || !shownInShop(hidden, product)) {
      throw new ConvexError("One of the products is no longer available.");
    }
    const distribution = await distributionPrice(product);
    if (distribution === null) throw new ConvexError(`${product.name} has no source price yet.`);
    const unit = withSourceMargin(distribution, percent);
    total += unit * item.quantity;
    lines.push({
      productId: product._id,
      name: product.name,
      brand: product.brand,
      model: product.model,
      sku: product.sku,
      quantity: item.quantity,
      unitPriceMinor: unit
    });
  }
  const now = Date.now();
  const number = await nextOrderNumber(ctx, tenant._id);
  const orderId = await ctx.db.insert("shopOrders", {
    tenantId: tenant._id,
    placedByUserId: buyer._id,
    customerName: buyer.displayName || buyer.email || "Reseller",
    customerPhone: buyer.phone ?? "",
    deliveryLocation,
    note,
    currency: tenant.defaultCurrency,
    items: lines,
    totalMinor: total,
    status: "new",
    number,
    kind: "source",
    resellerUserId: o.resellerUserId,
    payment: { status: "awaiting" },
    createdAt: now,
    updatedAt: now
  });
  let plan: Awaited<ReturnType<typeof startFullPaymentForOrder>> = null;
  if (o.pay === "wallet") {
    await payFromWallet(ctx, tenant, buyer._id, total, { kind: "source_order", refTable: "shopOrders", refId: orderId, note: `Order ${number}` });
    await ctx.db.patch(orderId, { payment: { status: "paid", paidAt: now, paidBy: "wallet", reference: "Paid from wallet" } });
  } else {
    plan = await startFullPaymentForOrder(ctx, orderId);
  }
  await recordAudit(ctx, buyer, {
    tenantId: tenant._id,
    action: "sourceOrder.placed",
    entityType: "shopOrders",
    entityId: orderId,
    summary: `${buyer.displayName || buyer.email || "A reseller"} placed source order ${number} for ${formatMinorUnits(total, tenant.defaultCurrency)}${o.pay === "wallet" ? ", paid from their wallet" : ""}.`
  });
  return { orderId, number, totalMinor: total, paidFromWallet: o.pay === "wallet", plan: plan ? { planId: plan.planId, accessKey: plan.accessKey } : null };
}

/** A reseller orders at the source price: 100% at checkout, or from their wallet. */
export const placeOrder = mutation({
  args: {
    tenantId: v.id("tenants"),
    items: v.array(v.object({ productId: v.id("products"), quantity: v.number() })),
    deliveryLocation: v.string(),
    note: v.optional(v.string()),
    pay: v.optional(v.union(v.literal("checkout"), v.literal("wallet")))
  },
  handler: async (ctx, args) => {
    const { tenant, profile } = await requireTenantMembership(ctx, args.tenantId, ["reseller"]);
    return await placeSourceOrder(ctx, {
      tenant, buyer: profile, resellerUserId: profile._id, items: args.items, deliveryLocation: args.deliveryLocation, note: args.note, pay: args.pay ?? "checkout"
    });
  }
});

/** The signed-in reseller's source orders, newest first. */
export const myOrders = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { profile } = await requireTenantMembership(ctx, args.tenantId, ["reseller"]);
    const rows = await ctx.db
      .query("shopOrders")
      .withIndex("by_reseller_time", (q) => q.eq("resellerUserId", profile._id))
      .order("desc")
      .take(100);
    return rows
      .filter((o) => o.tenantId === args.tenantId)
      .map((o) => ({
        id: o._id,
        number: orderNumber(o),
        createdAt: o.createdAt,
        status: o.status,
        paid: o.payment?.status === "paid",
        deliveryLocation: o.deliveryLocation,
        currency: o.currency,
        exponent: currencyExponent(o.currency),
        totalMinor: o.totalMinor,
        items: o.items.map((i) => ({
          productId: i.productId,
          name: i.name,
          brand: i.brand,
          sku: i.sku,
          quantity: i.quantity,
          unitPriceMinor: i.unitPriceMinor,
          progress: i.progress ?? null
        }))
      }));
  }
});

/** Super admin: records that a source order was paid (or takes that back). */
export const setPaid = mutation({
  args: { tenantId: v.id("tenants"), orderId: v.id("shopOrders"), paid: v.boolean(), reference: v.optional(v.string()) },
  handler: async (ctx, args) => {
    // The super admin, or a finance agent (convex/stockFinanceAdmin.ts), records the payment.
    const { profile, membership } = await requireTenantMembership(ctx, args.tenantId);
    if (membership.role !== "super_admin" && !membership.financeAgent) throw new ConvexError("Only the super admin or a finance agent can record payments.");
    const order = await ctx.db.get(args.orderId);
    if (!order || order.tenantId !== args.tenantId || order.kind !== "source") throw new ConvexError("Source order not found.");
    if (!args.paid && order.payment?.paidBy === "wallet") throw new ConvexError("This order was paid from a wallet.");
    const reference = args.reference?.trim() ? requireText(args.reference, "Payment reference", 80) : undefined;
    if (!args.paid && order.items.some((i) => i.source || i.handlerUserId)) {
      throw new ConvexError("Items of this order are already assigned. Take them back first.");
    }
    const payment = args.paid
      ? { status: "paid" as const, paidAt: Date.now(), paidBy: profile.authSubject, reference }
      : { status: "awaiting" as const };
    await ctx.db.patch(order._id, { payment, updatedAt: Date.now() });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: args.paid ? "sourceOrder.paid" : "sourceOrder.unpaid",
      entityType: "shopOrders",
      entityId: order._id,
      summary: args.paid
        ? `Payment received for ${orderNumber(order)} (${formatMinorUnits(order.totalMinor, order.currency)})${reference ? `, reference ${reference}` : ""}.`
        : `${orderNumber(order)} set back to awaiting payment.`
    });
    return { ok: true };
  }
});

/** Super admin: the source margin added to brand managers' distribution prices. */
export const setMargin = mutation({
  args: { tenantId: v.id("tenants"), percent: v.number() },
  handler: async (ctx, args) => {
    const { profile, tenant } = await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    if (!Number.isFinite(args.percent) || args.percent < 0 || args.percent > 100) {
      throw new ConvexError("The source margin must be from 0 to 100%.");
    }
    const percent = Math.round(args.percent * 100) / 100;
    const before = sourceMarginOf(tenant);
    if (before === percent) return { changed: false };
    await ctx.db.patch(tenant._id, { sourceMarginPercent: percent });
    await recordAudit(ctx, profile, {
      tenantId: tenant._id,
      action: "sourcing.margin_set",
      entityType: "tenants",
      entityId: tenant._id,
      summary: `Source margin for resellers changed from ${before}% to ${percent}%.`,
      metadata: { before: { sourceMarginPercent: before }, after: { sourceMarginPercent: percent } }
    });
    return { changed: true };
  }
});
