import { ConvexError, v } from "convex/values";
import { isPriorityProduct } from "./lib/priority";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { findViewerProfile, requireTenantMembership } from "./lib/auth";
import { brandKey, filterForViewer, inScope, scopeForMembership, type BrandScope } from "./lib/brandAccess";
import { validatePhone } from "./lib/crm";
import { currencyExponent } from "./lib/money";
import { productPrice } from "./lib/pricing";
import { partType } from "./lib/shopParts";
import { STILL_SIGNING_IN } from "./lib/signup";
import { requireText } from "./lib/validation";
import { requesterAccount } from "./lib/requester";
import { activeSupportFor } from "./support";
import { hiddenShopBrands, shownInShop } from "./shopBrands";

const MAX_LISTED = 3000;
// Prices and photos are looked up for one page of cards (plus the basket) at a time.
const MAX_DETAILS = 150;
const MAX_LINES = 30;
const MAX_ORDERS_PER_DAY = 10;
const DAY = 24 * 60 * 60 * 1000;

/** The company whose public side is open (the one with the public power check switched on). */
async function openCompany(ctx: QueryCtx) {
  const settings = await ctx.db
    .query("publicEstimatorSettings")
    .withIndex("by_enabled", (q) => q.eq("enabled", true))
    .first();
  if (!settings) return null;
  const tenant = await ctx.db.get(settings.tenantId);
  return tenant && tenant.status === "active" ? tenant : null;
}

async function viewerCustomer(ctx: QueryCtx) {
  const viewer = await findViewerProfile(ctx);
  if (!viewer?.profile || viewer.profile.status !== "active") return null;
  const account = await ctx.db
    .query("customerAccounts")
    .withIndex("by_user", (q) => q.eq("userId", viewer.profile!._id))
    .first();
  return account ? { profile: viewer.profile, account } : null;
}

/** The signed-in customer, or null when signed out or not yet registered as a customer. */
export const myAccount = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await findViewerProfile(ctx);
    if (!viewer?.profile) return { signedIn: false as const };
    const found = await viewerCustomer(ctx);
    const tenant = await openCompany(ctx);
    return {
      signedIn: true as const,
      email: viewer.profile.email ?? null,
      companyName: tenant?.name ?? null,
      account: found ? { name: found.account.name, phone: found.account.phone } : null
    };
  }
});

/** Turns the signed-in user into a customer of the open company. Safe to call twice. */
export const registerCustomer = mutation({
  // `email` is sent by the sign-up form so details are never attached to a previous account that
  // is still signed in on the same phone while the new one is being switched in.
  args: { name: v.string(), phone: v.string(), email: v.optional(v.string()) },
  handler: async (ctx: MutationCtx, args) => {
    const viewer = await findViewerProfile(ctx);
    if (!viewer?.profile || viewer.profile.status !== "active") throw new ConvexError("Please sign in first.");
    if (args.email !== undefined && viewer.profile.email !== args.email.trim().toLowerCase()) {
      throw new ConvexError(STILL_SIGNING_IN);
    }
    const tenant = await openCompany(ctx);
    if (!tenant) throw new ConvexError("Customer accounts are not open right now.");
    const name = requireText(args.name, "Name", 100);
    const phone = validatePhone(args.phone);

    const existing = await ctx.db
      .query("customerAccounts")
      .withIndex("by_user", (q) => q.eq("userId", viewer.profile!._id))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { name, phone });
      return { ok: true as const };
    }
    await ctx.db.insert("customerAccounts", {
      tenantId: tenant._id,
      userId: viewer.profile._id,
      name,
      phone,
      createdAt: Date.now()
    });
    return { ok: true as const };
  }
});

/** The signed-in customer's company, or an error a customer can act on. */
/**
 * The company whose catalogue is shown. Anyone may browse it with list prices: a customer sees
 * their own company's, everyone else the company whose public side is open.
 */
/**
 * The company, for a signed-in staff member of it. List prices are not confirmed until an agent
 * confirms them, so the shop and its prices are for staff only; null for everyone else.
 */
async function staffTenant(ctx: QueryCtx) {
  const viewer = await findViewerProfile(ctx);
  if (!viewer?.profile || viewer.profile.status !== "active") return null;
  const tenant = await openCompany(ctx);
  if (!tenant) return null;
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_user_tenant", (q) => q.eq("userId", viewer.profile!._id).eq("tenantId", tenant._id))
    .unique();
  return membership && membership.status === "active" ? tenant : null;
}

async function requireShopStaff(ctx: QueryCtx) {
  const tenant = await staffTenant(ctx);
  if (!tenant) throw new ConvexError("The shop is for staff only. Please sign in with your staff account.");
  return tenant;
}

/** Whether the viewer may open the shop (staff only). */
export const shopAccess = query({
  args: {},
  handler: async (ctx) => ({ staff: (await openCompany(ctx)) !== null, public: (await openCompany(ctx)) !== null })
});




/**
 * Every product a customer may buy, without prices or photos: enough to search, filter by
 * brand and group into cards. Prices and photos come a page at a time from catalogueDetails.
 */
export const catalogue = query({
  args: {},
  handler: async (ctx) => {
    const tenant = await openCompany(ctx);
    if (!tenant) throw new ConvexError("The public shop is not open right now.");
    const products = await filterForViewer(ctx, tenant._id, await ctx.db
      .query("products")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenant._id))
      .take(MAX_LISTED));
    const categories = new Map<string, Doc<"productCategories"> | null>();
    const hidden = await hiddenShopBrands(ctx, tenant._id);
    const items = [];
    for (const product of products) {
      if (product.status !== "active" || !shownInShop(hidden, product)) continue;
      if (!categories.has(product.categoryId)) categories.set(product.categoryId, await ctx.db.get(product.categoryId));
      const category = categories.get(product.categoryId);
      if (!category || category.status !== "active") continue;
      items.push({
        id: product._id,
        category: category.name,
        type: partType(category, product),
        name: product.name,
        brand: product.brand,
        model: product.model,
        description: product.description ?? "",
        warrantyMonths: product.warrantyMonths ?? null,
        priority: isPriorityProduct(product)
      });
    }
    const settings = await ctx.db
      .query("publicEstimatorSettings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenant._id))
      .unique();
    return {
      companyName: tenant.name,
      whatsappNumber: settings?.whatsappNumber ?? null,
      exponent: currencyExponent(tenant.defaultCurrency),
      products: items.sort((a, b) => a.category.localeCompare(b.category) || Number(b.priority) - Number(a.priority) || a.name.localeCompare(b.name))
    };
  }
});

/** List price and photo for the products on screen (and in the basket). Cost and margin are never exposed. */
export const catalogueDetails = query({
  args: { ids: v.array(v.id("products")) },
  handler: async (ctx, args) => {
    if (args.ids.length > MAX_DETAILS) throw new ConvexError(`At most ${MAX_DETAILS} products at a time.`);
    const tenant = await openCompany(ctx);
    if (!tenant) throw new ConvexError("The public shop is not open right now.");
    const hidden = await hiddenShopBrands(ctx, tenant._id);
    const out = [];
    for (const id of args.ids) {
      const product = await ctx.db.get(id);
      if (!product || product.tenantId !== tenant._id || product.status !== "active" || !shownInShop(hidden, product)) continue;
      const category = await ctx.db.get(product.categoryId);
      if (!category || category.status !== "active") continue;
      const price = await productPrice(ctx, product);
      const photo = await ctx.db
        .query("productFiles")
        .withIndex("by_product", (q) => q.eq("productId", product._id))
        .filter((q) => q.eq(q.field("kind"), "image"))
        .first();
      out.push({
        id: product._id,
        imageUrl: photo ? await ctx.storage.getUrl(photo.storageId) : null,
        priceMinor: price?.listMinor ?? null,
        currency: price?.currency ?? null
      });
    }
    return out;
  }
});

/**
 * One product's storefront page: photos, list price, specifications with units, warranty,
 * description and downloadable spec sheets. Public. Cost and margin are never exposed.
 */
export const productPage = query({
  args: { productId: v.id("products") },
  handler: async (ctx, args) => {
    const tenant = await openCompany(ctx);
    if (!tenant) return null;
    const product = await ctx.db.get(args.productId);
    if (!product || product.tenantId !== tenant._id || product.status !== "active") return null;
    if (!shownInShop(await hiddenShopBrands(ctx, tenant._id), product)) return null;
    const category = await ctx.db.get(product.categoryId);
    if (!category || category.status !== "active") return null;
    const price = await productPrice(ctx, product);
    const files = await ctx.db
      .query("productFiles")
      .withIndex("by_product", (q) => q.eq("productId", product._id))
      .collect();
    const images: string[] = [];
    const datasheets: { name: string; url: string }[] = [];
    for (const file of files.sort((a, b) => a.createdAt - b.createdAt)) {
      const url = await ctx.storage.getUrl(file.storageId);
      if (!url) continue;
      if (file.kind === "image") images.push(url);
      else datasheets.push({ name: file.fileName, url });
    }
    const specs = [];
    for (const field of category.specFields) {
      if (field.retired) continue;
      const value = product.specValues[field.key];
      if (value === undefined || value === "") continue;
      specs.push({
        label: field.label,
        value: typeof value === "boolean" ? (value ? "Yes" : "No") : String(value),
        unit: typeof value === "number" ? field.unit ?? null : null
      });
    }
    return {
      id: product._id,
      name: product.name,
      brand: product.brand,
      model: product.model,
      sku: product.sku,
      category: category.name,
      description: product.description ?? "",
      warrantyMonths: product.warrantyMonths ?? null,
      priceMinor: price?.listMinor ?? null,
      currency: price?.currency ?? null,
      exponent: currencyExponent(price?.currency ?? tenant.defaultCurrency),
      images,
      datasheets,
      specs
    };
  }
});

/** Places an order. Prices are recomputed here; nothing the browser sends about price is trusted. */
export const placeOrder = mutation({
  args: {
    items: v.array(v.object({ productId: v.id("products"), quantity: v.number() })),
    deliveryLocation: v.string(),
    note: v.optional(v.string()),
    // Only for someone without a customer account; a customer's own details are used otherwise.
    name: v.optional(v.string()),
    phone: v.optional(v.string()),
    // Real people leave this empty; bots tend to fill every field.
    website: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    if (args.website) return { orderId: null };
    const tenant = await openCompany(ctx);
    if (!tenant) throw new ConvexError("The public shop is not open right now.");
    // Public and staff customers can place shop orders for the open company.
    // Staff place orders for customers, with the customer's name and phone.
    const viewer = await findViewerProfile(ctx);
    const signedIn = viewer?.profile && viewer.profile.status === "active" ? viewer.profile : null;
    // A member of staff ordering for a customer types the customer's name and phone: the order is
    // the customer's, not tied to the staff member's own account (placedByUserId records who did it).
    const staffMembership = signedIn
      ? await ctx.db
          .query("memberships")
          .withIndex("by_user_tenant", (q) => q.eq("userId", signedIn._id).eq("tenantId", tenant._id))
          .unique()
      : null;
    const forCustomer = staffMembership?.status === "active" && Boolean(args.name?.trim() && args.phone?.trim());
    const account = forCustomer ? null : await requesterAccount(ctx, tenant._id, signedIn, { name: args.name, phone: args.phone });
    const customerName = requireText(account?.name ?? args.name ?? "", "Name", 100);
    const customerPhone = validatePhone(account?.phone ?? args.phone ?? "");

    if (args.items.length === 0) throw new ConvexError("Add at least one product to your order.");
    if (args.items.length > MAX_LINES) throw new ConvexError(`An order can have at most ${MAX_LINES} products.`);
    const deliveryLocation = requireText(args.deliveryLocation, "Delivery location", 200);
    const note = args.note?.trim() ? requireText(args.note, "Note", 500) : undefined;

    const now = Date.now();
    const recent = await ctx.db
      .query("shopOrders")
      .withIndex("by_tenant_phone_time", (q) => q.eq("tenantId", tenant._id).eq("customerPhone", customerPhone).gte("createdAt", now - DAY))
      .collect();
    if (recent.length >= MAX_ORDERS_PER_DAY) throw new ConvexError("You have placed many orders today. Please contact us.");

    const hidden = await hiddenShopBrands(ctx, tenant._id);
    const seen = new Set<string>();
    const lines = [];
    let currency: string | null = null;
    let total = 0;
    for (const item of args.items) {
      if (seen.has(item.productId)) throw new ConvexError("A product is listed twice.");
      seen.add(item.productId);
      if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000) {
        throw new ConvexError("Quantity must be a whole number from 1 to 1000.");
      }
      const product = await ctx.db.get(item.productId);
      if (!product || product.tenantId !== tenant._id || product.status !== "active" || !shownInShop(hidden, product)) {
        throw new ConvexError("One of the products is no longer available.");
      }
      const category = await ctx.db.get(product.categoryId);
      if (!category || category.status !== "active") throw new ConvexError("One of the products is no longer available.");
      const price = await productPrice(ctx, product);
      if (!price) throw new ConvexError(`${product.name} has no price yet. Ask us for a quote.`);
      if (currency && currency !== price.currency) throw new ConvexError("These products are priced in different currencies. Order them separately.");
      currency = price.currency;
      total += price.listMinor * item.quantity;
      lines.push({
        productId: product._id,
        name: product.name,
        brand: product.brand,
        model: product.model,
        sku: product.sku,
        quantity: item.quantity,
        unitPriceMinor: price.listMinor
      });
    }

    const id = await ctx.db.insert("shopOrders", {
      tenantId: tenant._id,
      customerAccountId: account?._id,
      customerName,
      customerPhone,
      deliveryLocation,
      note,
      currency: currency!,
      items: lines,
      totalMinor: total,
      status: "new",
      placedByUserId: signedIn?._id,
      createdAt: now,
      updatedAt: now
    });
    return { orderId: id };
  }
});

/** The signed-in customer's orders, with each item's brand and warranty for "My orders". */
export const myOrders = query({
  args: {},
  handler: async (ctx) => {
    const found = await viewerCustomer(ctx);
    if (!found) return [];
    const rows = await ctx.db
      .query("shopOrders")
      .withIndex("by_customer_time", (q) => q.eq("customerAccountId", found.account._id))
      .order("desc")
      .take(50);
    // Where a problem with each purchased item goes: the brand's technicians (once the super admin
    // has activated their numbers), else customer care, else nowhere on WhatsApp.
    const settings = await ctx.db
      .query("publicEstimatorSettings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", found.account.tenantId))
      .unique();
    const care = Boolean(settings?.supportWhatsappNumber ?? settings?.whatsappNumber);
    const supportByBrand = new Map<string, "technician" | "care" | null>();
    const supportFor = async (brand: string) => {
      const key = brandKey(brand);
      if (!supportByBrand.has(key)) {
        const technicians = await activeSupportFor(ctx, found.account.tenantId, brand);
        supportByBrand.set(key, technicians ? "technician" : care ? "care" : null);
      }
      return supportByBrand.get(key)!;
    };
    const out = [];
    for (const o of rows) {
      const items = [];
      for (const i of o.items) {
        const product = await ctx.db.get(i.productId);
        items.push({
          support: await supportFor(i.brand),
          productId: i.productId,
          name: i.name,
          brand: i.brand,
          model: i.model,
          quantity: i.quantity,
          unitPriceMinor: i.unitPriceMinor,
          warrantyMonths: product?.warrantyMonths ?? null
        });
      }
      out.push({
        id: o._id,
        createdAt: o.createdAt,
        status: o.status,
        currency: o.currency,
        exponent: currencyExponent(o.currency),
        totalMinor: o.totalMinor,
        deliveryLocation: o.deliveryLocation,
        items
      });
    }
    return out;
  }
});

/** Staff who handle shop orders. Brand teams see only the lines of their own brands. */
export const ORDER_VIEWERS = ["super_admin", "brand_manager", "sales_manager", "sales_agent"] as const;

/** The order lines a viewer with this brand scope handles (every line for an unlimited viewer). */
function linesInScope(order: Doc<"shopOrders">, scope: BrandScope) {
  return order.items.filter((i) => inScope(scope, i));
}

async function orderViewer(ctx: QueryCtx, tenantId: Id<"tenants">) {
  const access = await requireTenantMembership(ctx, tenantId, ORDER_VIEWERS);
  return { ...access, scope: await scopeForMembership(ctx, access.membership) };
}

async function loadVisibleOrder(ctx: MutationCtx, tenantId: Id<"tenants">, orderId: Id<"shopOrders">) {
  const viewer = await orderViewer(ctx, tenantId);
  const order = await ctx.db.get(orderId);
  if (!order || order.tenantId !== tenantId) throw new ConvexError("Order not found.");
  const lines = linesInScope(order, viewer.scope);
  if (lines.length === 0) throw new ConvexError("This order has none of your brands.");
  return { ...viewer, order, lines };
}

/**
 * Staff: orders placed in the shop. Each viewer sees the orders that include their brands, with
 * only those lines (a brand manager sees their products even when the order also has other
 * brands' parts), who placed the order, and who on the team is handling it.
 */
export const listOrders = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { profile, scope } = await orderViewer(ctx, args.tenantId);
    const rows = await ctx.db
      .query("shopOrders")
      .withIndex("by_tenant_time", (q) => q.eq("tenantId", args.tenantId))
      .order("desc")
      .take(300);
    const names = new Map<string, string>();
    const nameOf = async (userId: Id<"userProfiles">) => {
      if (!names.has(userId)) {
        const p = await ctx.db.get(userId);
        names.set(userId, p?.displayName || p?.email || "Someone");
      }
      return names.get(userId)!;
    };
    const staffCache = new Map<string, boolean>();
    const isStaff = async (userId: Id<"userProfiles">) => {
      if (!staffCache.has(userId)) {
        const m = await ctx.db
          .query("memberships")
          .withIndex("by_user_tenant", (q) => q.eq("userId", userId).eq("tenantId", args.tenantId))
          .unique();
        staffCache.set(userId, m?.status === "active");
      }
      return staffCache.get(userId)!;
    };
    const out = [];
    for (const o of rows) {
      const lines = linesInScope(o, scope);
      if (lines.length === 0) continue;
      // Who placed it: a customer with an account, a member of staff for a customer, or a guest.
      const account = o.customerAccountId ? await ctx.db.get(o.customerAccountId) : null;
      const accountProfile = account ? await ctx.db.get(account.userId) : null;
      const placedBy = o.placedByUserId ? await ctx.db.get(o.placedByUserId) : null;
      // Staff who order get a customer account of their own, so tell them apart by membership.
      const byStaff = placedBy ? await isStaff(placedBy._id) : false;
      const originator = {
        kind: byStaff ? ("staff" as const) : account ? ("customer" as const) : ("guest" as const),
        name: o.customerName,
        phone: o.customerPhone,
        email: accountProfile?.email ?? null,
        staffName: byStaff && placedBy ? placedBy.displayName || placedBy.email || "Staff" : null
      };
      const claims = [];
      for (const c of o.claims ?? []) {
        claims.push({ userId: c.userId, name: await nameOf(c.userId), brands: c.brands, at: c.at, isMe: c.userId === profile._id });
      }
      out.push({
        id: o._id,
        createdAt: o.createdAt,
        status: o.status,
        originator,
        // Kept for older screens.
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        deliveryLocation: o.deliveryLocation,
        note: o.note ?? null,
        currency: o.currency,
        exponent: currencyExponent(o.currency),
        items: lines,
        totalMinor: lines.reduce((sum, i) => sum + i.unitPriceMinor * i.quantity, 0),
        orderTotalMinor: o.totalMinor,
        // Lines of other brands in the same order, which this viewer does not handle.
        otherItems: o.items.length - lines.length,
        claims,
        claimedByMe: claims.some((c) => c.isMe)
      });
    }
    return out;
  }
});

/**
 * Takes on an order: the viewer handles its lines of their brands, and the rest of the team sees
 * who is on it. Taking it again changes nothing.
 */
export const claimOrder = mutation({
  args: { tenantId: v.id("tenants"), orderId: v.id("shopOrders") },
  handler: async (ctx, args) => {
    const { profile, order, lines } = await loadVisibleOrder(ctx, args.tenantId, args.orderId);
    const claims = order.claims ?? [];
    if (claims.some((c) => c.userId === profile._id)) return { changed: false };
    const brands = [...new Set(lines.map((i) => brandKey(i.brand)))].sort();
    await ctx.db.patch(order._id, { claims: [...claims, { userId: profile._id, brands, at: Date.now() }], updatedAt: Date.now() });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "shopOrder.claimed",
      entityType: "shopOrders",
      entityId: order._id,
      summary: `${profile.displayName || profile.email} is handling ${brands.join(", ")} in the order from ${order.customerName}.`
    });
    return { changed: true };
  }
});

/** Hands an order back: the viewer no longer handles it. */
export const releaseOrder = mutation({
  args: { tenantId: v.id("tenants"), orderId: v.id("shopOrders") },
  handler: async (ctx, args) => {
    const { profile, order } = await loadVisibleOrder(ctx, args.tenantId, args.orderId);
    const claims = order.claims ?? [];
    if (!claims.some((c) => c.userId === profile._id)) return { changed: false };
    await ctx.db.patch(order._id, { claims: claims.filter((c) => c.userId !== profile._id), updatedAt: Date.now() });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "shopOrder.released",
      entityType: "shopOrders",
      entityId: order._id,
      summary: `${profile.displayName || profile.email} is no longer handling the order from ${order.customerName}.`
    });
    return { changed: true };
  }
});

export const setOrderStatus = mutation({
  args: {
    tenantId: v.id("tenants"),
    orderId: v.id("shopOrders"),
    status: v.union(v.literal("new"), v.literal("confirmed"), v.literal("cancelled"))
  },
  handler: async (ctx, args) => {
    // Anyone who handles at least one of its lines.
    const { profile, order } = await loadVisibleOrder(ctx, args.tenantId, args.orderId);
    await ctx.db.patch(order._id, { status: args.status, updatedAt: Date.now() });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "setOrderStatus",
      entityType: "shopOrder",
      entityId: String(order._id),
      summary: `Shop order status changed to ${args.status}`,
      metadata: { status: args.status }
    });
    return { ok: true };
  }
});
