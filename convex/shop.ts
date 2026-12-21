import { awgToMm2, cableLine, soldByMetre, voltageLine } from "./lib/productLines";
import { ConvexError, v } from "convex/values";
import { batteryRatings, ratingRows, specSearchText } from "./lib/batteryRatings";
import { isPriorityProduct } from "./lib/priority";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { contactRef, maskEmail, maskPhone } from "./lib/contacts";
import { findViewerProfile, requireTenantMembership } from "./lib/auth";
import { brandKey, filterForViewer } from "./lib/brandAccess";
import { validatePhone } from "./lib/crm";
import { currencyExponent, formatMinorUnits } from "./lib/money";
import { productPrice } from "./lib/pricing";
import { partType } from "./lib/shopParts";
import { orderedImages } from "./lib/photoOrder";
import { normaliseLoginId } from "./lib/identifier";
import { STILL_SIGNING_IN } from "./lib/signup";
import { requireText } from "./lib/validation";
import { requesterAccount } from "./lib/requester";
import { orderStatusChanged, recordReferral } from "./lib/referral";
import { hiddenShopBrands, shownInShop } from "./shopBrands";
import { offerBook, type Offer } from "./suppliers";
import { rankSourceOffers, type SourceTier } from "./lib/sourcing";
import { WAITING_ON_BUYER, orderPayment } from "./lib/orderPayment";

type OrderPay = NonNullable<Awaited<ReturnType<typeof orderPayment>>>;

/** Where the buyer finishes paying: the order's payment page, or the wallet when saving up. */
function payLink(pay: OrderPay) {
  if (!pay.plan) return null;
  if (pay.state === "saving") return "/wallet";
  if (!WAITING_ON_BUYER.includes(pay.state) || (pay.state !== "on_plan" && pay.plan.dueMinor <= 0)) return null;
  return `/pay/${pay.plan.id}?k=${encodeURIComponent(pay.plan.accessKey)}`;
}

/** The super admin's view of an order's payment: never the plan's secret key. */
async function adminPayment(ctx: QueryCtx, order: Doc<"shopOrders">, now: number) {
  const pay = await orderPayment(ctx, order, now);
  if (!pay) return null;
  return {
    state: pay.state,
    planId: pay.plan?.id ?? null,
    categoryLabel: pay.plan?.categoryLabel ?? null,
    paidMinor: pay.plan?.paidMinor ?? 0,
    amountMinor: pay.plan?.amountMinor ?? order.totalMinor,
    dueMinor: pay.plan?.dueMinor ?? 0
  };
}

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
      account: found ? { name: found.account.name, phone: found.account.phone ?? null } : null
    };
  }
});

/** Turns the signed-in user into a customer of the open company. Safe to call twice. */
export const registerCustomer = mutation({
  // `email` is sent by the sign-up form so details are never attached to a previous account that
  // is still signed in on the same phone while the new one is being switched in.
  // `ref` is the code of the sign-up link the person came through, if any (convex/lib/referral.ts).
  // `phone` is left out when signing up with an email: it is asked for with the first order or request.
  args: { name: v.string(), phone: v.optional(v.string()), email: v.optional(v.string()), ref: v.optional(v.string()) },
  handler: async (ctx: MutationCtx, args) => {
    const viewer = await findViewerProfile(ctx);
    // Just after the code is typed, the new sign-in can take a moment to reach the server. The
    // sign-up form (which sends `email`) waits and tries again on STILL_SIGNING_IN.
    if (!viewer?.profile && args.email !== undefined) throw new ConvexError(STILL_SIGNING_IN);
    if (!viewer?.profile || viewer.profile.status !== "active") throw new ConvexError("Please sign in first.");
    // `email` is the login the form signed up with: an email address or a +256 phone number.
    if (args.email !== undefined) {
      const login = normaliseLoginId(args.email)?.value ?? args.email.trim().toLowerCase();
      if (login !== viewer.profile.email && login !== viewer.profile.phone) throw new ConvexError(STILL_SIGNING_IN);
    }
    const tenant = await openCompany(ctx);
    if (!tenant) throw new ConvexError("Customer accounts are not open right now.");
    const name = requireText(args.name, "Name", 100);
    const phone = args.phone?.trim() ? validatePhone(args.phone) : undefined;

    const existing = await ctx.db
      .query("customerAccounts")
      .withIndex("by_user", (q) => q.eq("userId", viewer.profile!._id))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { name, ...(phone ? { phone } : {}) });
      return { ok: true as const };
    }
    await ctx.db.insert("customerAccounts", {
      tenantId: tenant._id,
      userId: viewer.profile._id,
      name,
      phone,
      createdAt: Date.now()
    });
    // Only a brand-new customer is credited to the link they came through.
    await recordReferral(ctx, tenant._id, viewer.profile, args.ref);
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
    // No company has the public shop switched on: the page says so instead of failing.
    if (!tenant) return null;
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
        priority: isPriorityProduct(product),
        // Battery energy and power in Wh/kWh and W/kW, e.g. "5,120 Wh (5.12 kWh)", for the card.
        ratings: ratingRows(batteryRatings({ ...product, categoryKey: category.key, categoryName: category.name })).map((r) => r.value),
        // Its voltage wherever known ("Vmp 41.8 V · Voc 49.9 V", "48 V"), a cable's size in mm²
        // (from the AWG when only that is saved), and whether a cable is sold by the metre.
        volts: voltageLine({ ...product, categoryKey: category.key, categoryName: category.name }, category.specFields),
        cable: cableLine({ ...product, categoryKey: category.key, categoryName: category.name }),
        perMetre: soldByMetre({ ...product, categoryKey: category.key, categoryName: category.name }),
        // Saved sizes with their units and the battery ratings, so search finds "5kwh" or "48v".
        specText: specSearchText({ ...product, categoryKey: category.key, categoryName: category.name }, category.specFields.filter((f) => !f.retired))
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
      const [photo] = await orderedImages(
        ctx,
        tenant._id,
        await ctx.db.query("productFiles").withIndex("by_product", (q) => q.eq("productId", product._id)).collect()
      );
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
    // Photos best first (the brand manager's, sharpest, newest); spec sheets oldest first.
    for (const file of await orderedImages(ctx, tenant._id, files)) {
      const url = await ctx.storage.getUrl(file.storageId);
      if (url) images.push(url);
    }
    for (const file of files.filter((f) => f.kind !== "image").sort((a, b) => a.createdAt - b.createdAt)) {
      const url = await ctx.storage.getUrl(file.storageId);
      if (url) datasheets.push({ name: file.fileName, url });
    }
    const specs = [];
    for (const field of category.specFields) {
      if (field.retired) continue;
      const value = product.specValues[field.key];
      if (value === undefined || value === "") continue;
      specs.push({
        label: field.label,
        // A wire gauge also in mm²: "6 AWG (13.3 mm²)".
        value: typeof value === "boolean" ? (value ? "Yes" : "No") : field.key === "awg" && typeof value === "number" ? `${value} AWG (${awgToMm2(value)} mm²)` : String(value),
        unit: typeof value === "number" && field.key !== "awg" ? field.unit ?? null : null
      });
    }
    const facts = { ...product, categoryKey: category.key, categoryName: category.name };
    // A cable saved only by its gauge still shows its size in mm².
    const cable = cableLine(facts);
    if (cable && !specs.some((s) => s.unit === "mm²")) specs.unshift({ label: "Size", value: cable, unit: null });
    // Its voltage first, where known.
    const volts = voltageLine(facts, category.specFields);
    // Every battery shows its energy in Wh and kWh (and discharge power in W and kW).
    for (const row of ratingRows(batteryRatings({ ...product, categoryKey: category.key, categoryName: category.name }))) {
      if (!specs.some((s) => s.label === row.label)) specs.push({ ...row, unit: null });
    }
    return {
      id: product._id,
      name: product.name,
      brand: product.brand,
      model: product.model,
      sku: product.sku,
      category: category.name,
      // The kind of part, e.g. "Lithium batteries": it picks the icon (blue for lithium).
      type: partType(category, product),
      description: product.description ?? "",
      warrantyMonths: product.warrantyMonths ?? null,
      priceMinor: price?.listMinor ?? null,
      currency: price?.currency ?? null,
      exponent: currencyExponent(price?.currency ?? tenant.defaultCurrency),
      volts,
      perMetre: soldByMetre(facts),
      images,
      datasheets,
      specs
    };
  }
});

/** Places an order. Prices are recomputed here; nothing the browser sends about price is trusted. */
export const ORDER_ARGS = {
  items: v.array(v.object({ productId: v.id("products"), quantity: v.number() })),
  deliveryLocation: v.string(),
  note: v.optional(v.string()),
  // Only for someone without a customer account; a customer's own details are used otherwise.
  name: v.optional(v.string()),
  phone: v.optional(v.string()),
  // Real people leave this empty; bots tend to fill every field.
  website: v.optional(v.string()),
  // Changing an order not paid yet: the new order replaces this one, which is then cancelled.
  replacesOrderId: v.optional(v.id("shopOrders")),
  // A member of staff buying for themselves: the order (and its payments, wallet and savings) is
  // theirs, under their own customer account, made from the name and phone typed the first time.
  forSelf: v.optional(v.boolean())
};

type OrderInput = {
  items: { productId: Id<"products">; quantity: number }[];
  deliveryLocation: string;
  note?: string;
  name?: string;
  phone?: string;
  replacesOrderId?: Id<"shopOrders">;
  forSelf?: boolean;
};

/**
 * Whether its customer can still change an order: it is new (not confirmed or cancelled) and no
 * money has come in or is on its way (no payment received, none started in the last hour, no
 * application with a provider).
 */
export async function changeableOrder(ctx: QueryCtx, order: Doc<"shopOrders">) {
  if (order.status !== "new") return false;
  const plans = await ctx.db.query("paymentPlans").withIndex("by_order", (q) => q.eq("orderId", order._id)).collect();
  const hourAgo = Date.now() - 60 * 60 * 1000;
  for (const plan of plans) {
    if (plan.status === "paid" || plan.status === "approved" || plan.status === "awaiting_decision") return false;
    const rows = await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect();
    // Money on its way: a payment page opened at the provider (Pesapal) in the last hour. A payment
    // only prepared at checkout, with no page opened yet, does not stop a change.
    if (rows.some((r) => r.kind === "payment" && (r.status === "succeeded" || (r.status === "pending" && Boolean(r.providerUrl) && r.createdAt > hourAgo)))) return false;
  }
  return true;
}

/** The order being replaced by a changed one: the same customer's, and still changeable. */
async function orderToReplace(ctx: MutationCtx, orderId: Id<"shopOrders">, accountId: Id<"customerAccounts"> | undefined) {
  const old = await ctx.db.get(orderId);
  if (!old || !accountId || old.customerAccountId !== accountId) throw new ConvexError("That order was not found in your orders.");
  if (!(await changeableOrder(ctx, old))) {
    throw new ConvexError("That order can no longer be changed: it is confirmed, cancelled or already being paid. Contact us to change it.");
  }
  return old;
}

/** The old order is cancelled once its replacement exists; payments not made on it lapse. */
async function cancelReplaced(ctx: MutationCtx, old: Doc<"shopOrders">, newNumber: string) {
  const now = Date.now();
  const note = `Replaced by order ${newNumber}`;
  await ctx.db.patch(old._id, { status: "cancelled", note: old.note ? `${old.note} · ${note}` : note, updatedAt: now });
  for (const plan of await ctx.db.query("paymentPlans").withIndex("by_order", (q) => q.eq("orderId", old._id)).collect()) {
    if (plan.status === "paid" || plan.status === "cancelled") continue;
    for (const row of await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect()) {
      if (row.status === "pending" && row.kind === "payment") await ctx.db.patch(row._id, { status: "failed", note: "Order changed", settledAt: now });
    }
    await ctx.db.patch(plan._id, { status: "cancelled", updatedAt: now });
  }
}

/**
 * Places a shop order: checks the basket against the catalogue and today's prices, and saves the
 * order as new. Shared by the shop's plain order button and checkout with a payment option
 * (convex/payments.ts), so both make orders exactly the same way.
 */
export async function createShopOrder(ctx: MutationCtx, args: OrderInput) {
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
  const forCustomer = staffMembership?.status === "active" && !args.forSelf && Boolean(args.name?.trim() && args.phone?.trim());
  const account = forCustomer ? null : await requesterAccount(ctx, tenant._id, signedIn, { name: args.name, phone: args.phone });
  const customerName = requireText(account?.name ?? args.name ?? "", "Name", 100);
  const customerPhone = validatePhone(account?.phone ?? args.phone ?? "");

  const replaced = args.replacesOrderId ? await orderToReplace(ctx, args.replacesOrderId, account?._id) : null;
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

  const number = await nextOrderNumber(ctx, tenant._id);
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
    number,
    placedByUserId: signedIn?._id,
    createdAt: now,
    updatedAt: now
  });
  if (replaced) await cancelReplaced(ctx, replaced, number);
  return { orderId: id, number, tenant, account, currency: currency!, totalMinor: total, signedIn };
}

/** The company whose public shop is open, for other modules (checkout payments). */
export async function openShopCompany(ctx: QueryCtx) {
  return await openCompany(ctx);
}

export const placeOrder = mutation({
  args: ORDER_ARGS,
  handler: async (ctx, args) => {
    if (args.website) return { orderId: null, number: null };
    const placed = await createShopOrder(ctx, args);
    return { orderId: placed.orderId, number: placed.number };
  }
});

/** The signed-in customer's orders, with each item's brand and warranty for "My orders". */
export const myOrders = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await findViewerProfile(ctx);
    if (!viewer?.profile || viewer.profile.status !== "active") return [];
    const profile = viewer.profile;
    const found = await viewerCustomer(ctx);
    const own = found
      ? await ctx.db
          .query("shopOrders")
          .withIndex("by_customer_time", (q) => q.eq("customerAccountId", found.account._id))
          .order("desc")
          .take(50)
      : [];
    // Staff (the super admin too) also see the orders they placed for customers, to follow them
    // up and finish paying.
    const placed = await ctx.db
      .query("shopOrders")
      .withIndex("by_placer_time", (q) => q.eq("placedByUserId", profile._id))
      .order("desc")
      .take(50);
    const seen = new Set(own.map((o) => o._id));
    const rows = [...own, ...placed.filter((o) => !seen.has(o._id))].sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
    const tenantId = found?.account.tenantId ?? rows[0]?.tenantId;
    if (!tenantId) return [];
    // Where a problem with each purchased item goes: Solar Switch customer care on WhatsApp, if
    // its number is set (never a brand's own technicians).
    const settings = await ctx.db
      .query("publicEstimatorSettings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .unique();
    const care = Boolean(settings?.supportWhatsappNumber ?? settings?.whatsappNumber);
    const supportByBrand = new Map<string, "technician" | "care" | null>();
    const supportFor = async (brand: string) => {
      const key = brandKey(brand);
      if (!supportByBrand.has(key)) {
        supportByBrand.set(key, care ? "care" : null);
      }
      return supportByBrand.get(key)!;
    };
    const out = [];
    const now = Date.now();
    for (const o of rows) {
      const mine = Boolean(found && o.customerAccountId === found.account._id);
      const pay = await orderPayment(ctx, o, now);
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
          warrantyMonths: product?.warrantyMonths ?? null,
          // Cables sold by the metre read "12 m × ...".
          perMetre: product ? soldByMetre({ ...product, categoryKey: (await ctx.db.get(product.categoryId))?.key }) : false
        });
      }
      out.push({
        id: o._id,
        number: orderNumber(o),
        createdAt: o.createdAt,
        status: o.status,
        currency: o.currency,
        exponent: currencyExponent(o.currency),
        totalMinor: o.totalMinor,
        deliveryLocation: o.deliveryLocation,
        // Placed by this member of staff for a customer: who it is for. Only the customer's own
        // orders can be changed here.
        placedFor: mine ? null : o.customerName,
        // Not paid or confirmed yet: its customer can still change it.
        changeable: mine && (await changeableOrder(ctx, o)),
        // Where its payment stands, and the link to finish paying (the order's payment page, or
        // the wallet for saving up).
        payment: pay ? { state: pay.state, dueMinor: pay.plan?.dueMinor ?? 0, paidMinor: pay.plan?.paidMinor ?? 0, amountMinor: pay.plan?.amountMinor ?? o.totalMinor, link: payLink(pay) } : null,
        items
      });
    }
    return out;
  }
});

/**
 * Shop orders, handled item by item.
 *
 *  - The super admin sees every order in full: the customer, each item's shop price, and where it
 *    could come from (every supplier's cost, pieces and location, and the company's own stock).
 *  - For each item they choose where it comes from and who handles it (anyone on the staff).
 *    Different people can handle different items of the same order.
 *  - A handler sees only their own items: the order number, where to deliver, what it costs (the
 *    cost price of the chosen source), and marks each item ready and delivered. They never see the
 *    shop price, the customer's details or the other items.
 */
export const ORDER_ADMINS = ["super_admin"] as const;

async function requireOrderAdmin(ctx: QueryCtx, tenantId: Id<"tenants">) {
  return await requireTenantMembership(ctx, tenantId, ORDER_ADMINS);
}

async function loadOrder(ctx: QueryCtx, tenantId: Id<"tenants">, orderId: Id<"shopOrders">) {
  const order = await ctx.db.get(orderId);
  if (!order || order.tenantId !== tenantId) throw new ConvexError("Order not found.");
  return order;
}

/** The order number; a short reference for orders placed before order numbers. */
export function orderNumber(order: Doc<"shopOrders">) {
  return order.number ?? `SO-${String(order._id).slice(-6).toUpperCase()}`;
}

export async function nextOrderNumber(ctx: MutationCtx, tenantId: Id<"tenants">) {
  const seq = await ctx.db
    .query("numberSequences")
    .withIndex("by_tenant_key", (q) => q.eq("tenantId", tenantId).eq("key", "shop_order"))
    .unique();
  const n = seq?.next ?? 1;
  if (seq) await ctx.db.patch(seq._id, { next: n + 1 });
  else await ctx.db.insert("numberSequences", { tenantId, key: "shop_order", next: 2 });
  return `SO-${new Date().getUTCFullYear()}-${String(n).padStart(5, "0")}`;
}

function nameCache(ctx: QueryCtx) {
  const names = new Map<string, string>();
  return async (userId: Id<"userProfiles">) => {
    if (!names.has(userId)) {
      const p = await ctx.db.get(userId);
      names.set(userId, p?.displayName || p?.email || "Someone");
    }
    return names.get(userId)!;
  };
}

type MyItem = {
  productId: Id<"products">;
  name: string;
  brand: string;
  model: string;
  sku: string;
  quantity: number;
  costMinor: number | null;
  currency: string | null;
  progress: "ready" | "delivered" | null;
};

/** An item as its handler sees it: what it costs from where it comes from, never the shop price. */
function myItem(i: Doc<"shopOrders">["items"][number]): MyItem {
  return {
    productId: i.productId,
    name: i.name,
    brand: i.brand,
    model: i.model,
    sku: i.sku,
    quantity: i.quantity,
    costMinor: i.source?.costMinor ?? null,
    currency: i.source?.currency ?? null,
    progress: i.progress ?? null
  };
}

/**
 * Staff: the shop orders the viewer works on. Everyone gets the items given to them ("mine"),
 * without shop prices or customer details; the super admin also gets every order in full.
 */
export const listOrders = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { profile, membership } = await requireTenantMembership(ctx, args.tenantId);
    const admin = (ORDER_ADMINS as readonly string[]).includes(membership.role);
    const rows = await ctx.db
      .query("shopOrders")
      .withIndex("by_tenant_time", (q) => q.eq("tenantId", args.tenantId))
      .order("desc")
      .take(300);
    const nameOf = nameCache(ctx);

    const mine = [];
    for (const o of rows) {
      const items = o.items.filter((i) => i.handlerUserId === profile._id);
      if (items.length === 0) continue;
      // Partners supply items to Solar Switch, which delivers to the customer, so the items given
      // to them carry no customer details at all: no name, phone or delivery address.
      mine.push({
        id: o._id,
        number: orderNumber(o),
        createdAt: o.createdAt,
        status: o.status,
        exponent: currencyExponent(o.currency),
        items: items.map(myItem)
      });
    }
    if (!admin) return { admin: false as const, orders: [], mine };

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
    const locations = new Map<string, string>();
    const locationName = async (id: Id<"warehouses"> | undefined) => {
      if (!id) return null;
      if (!locations.has(id)) {
        const w = await ctx.db.get(id);
        locations.set(id, w ? `${w.name}${w.location ? `, ${w.location}` : ""}` : "");
      }
      return locations.get(id) || null;
    };
    const orders = [];
    const now = Date.now();
    for (const o of rows) {
      // Who placed it: a customer with an account, a member of staff for a customer, or a guest.
      const account = o.customerAccountId ? await ctx.db.get(o.customerAccountId) : null;
      const accountProfile = account ? await ctx.db.get(account.userId) : null;
      const placedBy = o.placedByUserId ? await ctx.db.get(o.placedByUserId) : null;
      // Staff who order get a customer account of their own, so tell them apart by membership.
      // A member of staff buying for themselves: their own account, so a customer order (theirs).
      const forThemselves = Boolean(account && placedBy && account.userId === placedBy._id);
      const byStaff = placedBy && !forThemselves ? await isStaff(placedBy._id) : false;
      const staffSelf = forThemselves && placedBy ? await isStaff(placedBy._id) : false;
      const items = [];
      for (const i of o.items) {
        items.push({
          productId: i.productId,
          name: i.name,
          brand: i.brand,
          model: i.model,
          sku: i.sku,
          quantity: i.quantity,
          unitPriceMinor: i.unitPriceMinor,
          source: i.source
            ? {
                supplierUserId: i.source.supplierUserId ?? null,
                name: i.source.supplierUserId ? await nameOf(i.source.supplierUserId) : "Company stock",
                location: await locationName(i.source.warehouseId),
                costMinor: i.source.costMinor ?? null,
                currency: i.source.currency ?? null
              }
            : null,
          handler: i.handlerUserId ? { userId: i.handlerUserId, name: await nameOf(i.handlerUserId) } : null,
          progress: i.progress ?? null
        });
      }
      orders.push({
        id: o._id,
        number: orderNumber(o),
        createdAt: o.createdAt,
        status: o.status,
        // Where the customer's payment stands (null: no online payment), and its plan.
        payment: await adminPayment(ctx, o, now),
        // A reseller buying at the source price: paid up front before it is assigned.
        source: o.kind === "source"
          ? { reseller: o.resellerUserId ? await nameOf(o.resellerUserId) : o.customerName, paid: o.payment?.status === "paid", reference: o.payment?.reference ?? null }
          : null,
        originator: {
          kind: byStaff ? ("staff" as const) : staffSelf ? ("staff_self" as const) : account ? ("customer" as const) : ("guest" as const),
          name: o.customerName,
          // Masked: the full number comes from contacts.reveal, which is logged.
          phone: maskPhone(o.customerPhone),
          contactRef: contactRef("order", o._id),
          email: accountProfile?.email ? maskEmail(accountProfile.email) : null,
          staffName: (byStaff || staffSelf) && placedBy ? placedBy.displayName || placedBy.email || "Staff" : null
        },
        deliveryLocation: o.deliveryLocation,
        note: o.note ?? null,
        currency: o.currency,
        exponent: currencyExponent(o.currency),
        totalMinor: o.totalMinor,
        items
      });
    }
    return { admin: true as const, orders, mine };
  }
});

/**
 * Super admin: for each item of an order, where it could come from, cheapest first: every
 * supplier's cost, pieces and locations, and the company's own stock, with the margin each leaves
 * at the price the customer was given.
 */
export const orderOptions = query({
  args: { tenantId: v.id("tenants"), orderId: v.id("shopOrders") },
  handler: async (ctx, args) => {
    const { tenant } = await requireOrderAdmin(ctx, args.tenantId);
    const order = await loadOrder(ctx, args.tenantId, args.orderId);
    const offersFor = await offerBook(ctx, tenant);
    const sourceOrder = order.kind === "source";
    const lines = [];
    for (const i of order.items) {
      const product = await ctx.db.get(i.productId);
      const offers = product ? await offersFor(product) : [];
      // A reseller's order goes to the brand manager first, then distributors, then other resellers.
      const ranked = sourceOrder
        ? rankSourceOffers(offers, { quantity: i.quantity, deliveryLocation: order.deliveryLocation, resellerUserId: order.resellerUserId ?? null })
        : null;
      const list: (Offer & { tier?: SourceTier })[] = ranked ? ranked.ranked : offers;
      lines.push({
        productId: i.productId,
        options: list.map((o) => ({
          ...o,
          // Margin per piece at the customer's price, when the cost is in the order's currency.
          marginMinor: o.costMinor !== null && o.currency === order.currency ? i.unitPriceMinor - o.costMinor : null,
          // In stock with no count given: taken as enough.
          enough: o.onHand >= i.quantity || o.uncounted,
          tier: o.tier ?? null,
          suggested: ranked ? ranked.suggestedUserId !== undefined && ranked.suggestedUserId === o.supplierUserId : false
        }))
      });
    }
    return {
      currency: order.currency,
      exponent: currencyExponent(order.currency),
      source: sourceOrder ? { paid: order.payment?.status === "paid" } : null,
      lines
    };
  }
});

/** A reseller's (source) order is paid up front: nothing is assigned until it is. */
function requirePaidSource(order: Doc<"shopOrders">) {
  if (order.kind === "source" && order.payment?.status !== "paid") {
    throw new ConvexError("This reseller order is awaiting payment. Mark it paid first.");
  }
}

function lineIndex(order: Doc<"shopOrders">, productId: Id<"products">) {
  const index = order.items.findIndex((i) => i.productId === productId);
  if (index < 0) throw new ConvexError("This item is not in the order.");
  return index;
}

/**
 * Super admin: where an item comes from (a supplier, or the company's own stock), with the cost
 * at this moment. Choosing a supplier also gives them the item to handle, unless someone already
 * has it. Null clears the choice.
 */
export const chooseSource = mutation({
  args: {
    tenantId: v.id("tenants"),
    orderId: v.id("shopOrders"),
    productId: v.id("products"),
    source: v.union(
      v.null(),
      v.object({ supplierUserId: v.optional(v.id("userProfiles")), warehouseId: v.optional(v.id("warehouses")) })
    )
  },
  handler: async (ctx, args) => {
    const { profile, tenant } = await requireOrderAdmin(ctx, args.tenantId);
    const order = await loadOrder(ctx, args.tenantId, args.orderId);
    if (args.source !== null) requirePaidSource(order);
    if (args.source?.supplierUserId && order.kind === "source" && args.source.supplierUserId === order.resellerUserId) {
      throw new ConvexError("A reseller's order can't be supplied from their own stock.");
    }
    const index = lineIndex(order, args.productId);
    const items = [...order.items];
    const line = items[index];
    let summary: string;
    if (args.source === null) {
      items[index] = { ...line, source: undefined };
      summary = `Source cleared for ${line.sku} in ${orderNumber(order)}.`;
    } else {
      const product = await ctx.db.get(args.productId);
      if (!product) throw new ConvexError("Product not found.");
      const supplierUserId = args.source.supplierUserId;
      const wanted = args.source.warehouseId;
      const offersFor = await offerBook(ctx, tenant);
      const offer = (await offersFor(product)).find((o) => (o.supplierUserId ?? undefined) === supplierUserId);
      if (!offer) throw new ConvexError("This supplier no longer offers the item.");
      if (wanted && !offer.locations.some((l) => l.warehouseId === wanted)) {
        throw new ConvexError("That location has none of this item.");
      }
      const now = Date.now();
      items[index] = {
        ...line,
        source: {
          supplierUserId,
          warehouseId: wanted ?? (offer.locations.length === 1 ? offer.locations[0].warehouseId : undefined),
          costMinor: offer.costMinor ?? undefined,
          currency: offer.currency ?? undefined,
          chosenAt: now,
          chosenBy: profile.authSubject
        },
        ...(supplierUserId && !line.handlerUserId
          ? { handlerUserId: supplierUserId, assignedAt: now, progress: undefined, progressAt: undefined }
          : {})
      };
      const cost = offer.costMinor !== null && offer.currency ? ` at ${formatMinorUnits(offer.costMinor, offer.currency)}` : "";
      summary = `${line.sku} in ${orderNumber(order)} to come from ${offer.name}${cost}.`;
    }
    await ctx.db.patch(order._id, { items, updatedAt: Date.now() });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId, action: "shopOrder.source_chosen", entityType: "shopOrders", entityId: order._id, summary
    });
    return { ok: true };
  }
});

/**
 * Super admin: gives items of an order to a member of staff (any role) to handle, or takes them
 * back (userId null). Without productIds: every item of the order.
 */
export const assignItems = mutation({
  args: {
    tenantId: v.id("tenants"),
    orderId: v.id("shopOrders"),
    productIds: v.optional(v.array(v.id("products"))),
    userId: v.union(v.id("userProfiles"), v.null())
  },
  handler: async (ctx, args) => {
    const { profile } = await requireOrderAdmin(ctx, args.tenantId);
    const order = await loadOrder(ctx, args.tenantId, args.orderId);
    if (args.userId) requirePaidSource(order);
    let handlerName = "nobody";
    if (args.userId) {
      const userId = args.userId;
      const member = await ctx.db
        .query("memberships")
        .withIndex("by_user_tenant", (q) => q.eq("userId", userId).eq("tenantId", args.tenantId))
        .unique();
      if (!member || member.status !== "active") throw new ConvexError("Choose an active member of staff.");
      handlerName = await nameCache(ctx)(userId);
    }
    const chosen = args.productIds ? new Set<string>(args.productIds) : null;
    if (args.productIds) for (const id of args.productIds) lineIndex(order, id);
    const now = Date.now();
    let changed = 0;
    const items = order.items.map((i) => {
      if (chosen && !chosen.has(i.productId)) return i;
      if ((i.handlerUserId ?? null) === args.userId) return i;
      changed++;
      // A new handler starts afresh.
      return { ...i, handlerUserId: args.userId ?? undefined, assignedAt: args.userId ? now : undefined, progress: undefined, progressAt: undefined };
    });
    if (changed === 0) return { changed: 0 };
    await ctx.db.patch(order._id, { items, updatedAt: now });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "shopOrder.items_assigned",
      entityType: "shopOrders",
      entityId: order._id,
      summary: `${changed} item${changed === 1 ? "" : "s"} of ${orderNumber(order)} given to ${handlerName}.`
    });
    return { changed };
  }
});

/** The handler of an item (or the super admin) marks it ready or delivered; null goes back. */
export const setItemProgress = mutation({
  args: {
    tenantId: v.id("tenants"),
    orderId: v.id("shopOrders"),
    productId: v.id("products"),
    progress: v.union(v.literal("ready"), v.literal("delivered"), v.null())
  },
  handler: async (ctx, args) => {
    const { profile, membership } = await requireTenantMembership(ctx, args.tenantId);
    const order = await loadOrder(ctx, args.tenantId, args.orderId);
    const index = lineIndex(order, args.productId);
    const line = order.items[index];
    const admin = (ORDER_ADMINS as readonly string[]).includes(membership.role);
    if (!admin && line.handlerUserId !== profile._id) throw new ConvexError("This item is not one of yours.");
    if (order.status === "cancelled") throw new ConvexError("This order was cancelled.");
    if ((line.progress ?? null) === args.progress) return { changed: false };
    const items = [...order.items];
    items[index] = { ...line, progress: args.progress ?? undefined, progressAt: args.progress ? Date.now() : undefined };
    await ctx.db.patch(order._id, { items, updatedAt: Date.now() });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "shopOrder.item_progress",
      entityType: "shopOrders",
      entityId: order._id,
      summary: `${line.sku} in ${orderNumber(order)}: ${args.progress ?? "back to not ready"}.`
    });
    return { changed: true };
  }
});

/** Super admin: confirms or cancels an order. */
export const setOrderStatus = mutation({
  args: {
    tenantId: v.id("tenants"),
    orderId: v.id("shopOrders"),
    status: v.union(v.literal("new"), v.literal("confirmed"), v.literal("cancelled"))
  },
  handler: async (ctx, args) => {
    const { profile } = await requireOrderAdmin(ctx, args.tenantId);
    const order = await loadOrder(ctx, args.tenantId, args.orderId);
    if (order.status === args.status) return { ok: true };
    await ctx.db.patch(order._id, { status: args.status, updatedAt: Date.now() });
    // A referred customer's confirmed order earns their referrer commission; undoing it reverses that.
    await orderStatusChanged(ctx, order, args.status);
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "setOrderStatus",
      entityType: "shopOrder",
      entityId: String(order._id),
      summary: `Shop order ${orderNumber(order)} status changed to ${args.status}`,
      metadata: { status: args.status }
    });
    return { ok: true };
  }
});
