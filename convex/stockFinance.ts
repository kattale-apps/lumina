/**
 * Stock Finance: shop owners and their financiers (work packages 3 and 4).
 *
 *  - A reseller whose shop has Stock Finance switched on invites friends as stock financiers (up
 *    to the invite limit), sends each an agreement (the split of each unit's margin, the products
 *    they may buy, the terms) and can pause them or set them a lower cap.
 *  - A financier accepts the agreement, then buys whole, specific units at the shop's buying price
 *    (distribution price + source margin), paying from their wallet, outside it, or both. The shop
 *    owner can buy the shop's own units the same way.
 *  - Limits on every purchase: the financier's cap for the product (starting cap, doubling as they
 *    are paid out, never above the maximum; frozen while a unit is unsold over 120 days), the shop
 *    owner's lower limit if set, and the shop ceiling (financed units unsold may not exceed the
 *    shop's last 60 days of app sales, or the starting cap when it has none).
 *  - Projections come only from delivered app sales, in units and weeks, never money.
 *  - An owner sets the lowest price each unit may sell for, and can recall unsold units.
 *
 * A shop where Stock Finance is off is "not found" for buying and inviting; its financiers still see
 * their units and wallets, and units already in stock keep selling.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { requireTenantMembership } from "./lib/auth";
import { balances, findUserAccount } from "./lib/ledger";
import { currencyExponent, formatMinorUnits } from "./lib/money";
import { productPrice } from "./lib/pricing";
import { withSourceMargin } from "./lib/sourcing";
import {
  DEFAULT_SPLIT,
  DEFAULT_TERMS,
  capForLevel,
  purchaseAllowance,
  salesLine,
  shopCeiling,
  splitLabel,
  totalOf,
  validateSplit,
  type StockFinanceSettings
} from "./lib/stockFinance";
import { normaliseEmail } from "./lib/validation";
import { UNSOLD, isUnsold, unitPhotoList } from "./financedStock";
import { hiddenShopBrands, shownInShop } from "./shopBrands";
import { distributionPrices, placeSourceOrder, sourceMarginOf } from "./sourcing";
import { NOT_FOUND, ensureDefaultAgreement, loadSettings, requireEnabledShop, requireFinanceAgent } from "./stockFinanceAdmin";
import { randomCode } from "./wallets";

type Ctx = QueryCtx | MutationCtx;
const DAY = 86_400_000;
const MAX_UNITS_PER_PURCHASE = 1000;
const MAX_TERMS = 10_000;

const splitArg = v.union(
  v.object({ kind: v.literal("percent"), financierBps: v.number() }),
  v.object({ kind: v.literal("fixed"), financierMinor: v.number() })
);

/** The signed-in shop owner or financier, and the shop they belong to. */
async function viewer(ctx: Ctx, tenantId: Id<"tenants">) {
  const access = await requireTenantMembership(ctx, tenantId, ["reseller", "stock_financier"]);
  const { membership, profile } = access;
  const shopUserId = membership.role === "reseller" ? profile._id : membership.managerUserId;
  if (!shopUserId) throw new ConvexError(NOT_FOUND);
  const row = await ctx.db
    .query("stockFinanceShops")
    .withIndex("by_tenant_shop", (q) => q.eq("tenantId", tenantId).eq("shopUserId", shopUserId))
    .unique();
  if (!row) throw new ConvexError(NOT_FOUND);
  return { ...access, kind: membership.role === "reseller" ? ("shop" as const) : ("financier" as const), shopUserId, shopOn: row.enabled };
}

/** The shop owner of a shop where Stock Finance is on. */
async function requireShopOwner(ctx: Ctx, tenantId: Id<"tenants">) {
  const access = await requireTenantMembership(ctx, tenantId, ["reseller"]);
  const shop = await requireEnabledShop(ctx, tenantId, access.profile._id);
  return { ...access, ...shop };
}

async function financiersOf(ctx: Ctx, tenantId: Id<"tenants">, shopUserId: Id<"userProfiles">) {
  return (
    await ctx.db.query("memberships").withIndex("by_tenant_manager", (q) => q.eq("tenantId", tenantId).eq("managerUserId", shopUserId)).collect()
  ).filter((m) => m.role === "stock_financier");
}

async function pendingInvitesOf(ctx: Ctx, tenantId: Id<"tenants">, shopUserId: Id<"userProfiles">) {
  return (await ctx.db.query("staffInvites").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect()).filter(
    (i) => !i.acceptedAt && i.role === "stock_financier" && i.managerUserId === shopUserId
  );
}

async function latestAgreement(ctx: Ctx, financierUserId: Id<"userProfiles">) {
  return await ctx.db.query("financingAgreements").withIndex("by_financier_version", (q) => q.eq("financierUserId", financierUserId)).order("desc").first();
}

async function requireFinancierOfShop(ctx: Ctx, tenantId: Id<"tenants">, shopUserId: Id<"userProfiles">, financierUserId: Id<"userProfiles">) {
  const m = await ctx.db.query("memberships").withIndex("by_user_tenant", (q) => q.eq("userId", financierUserId).eq("tenantId", tenantId)).unique();
  if (!m || m.role !== "stock_financier" || m.managerUserId !== shopUserId) throw new ConvexError("This person is not one of your financiers.");
  return m;
}

/** Delivered app sales per product: by this shop (30, 60, 90 days) and across the app (90 days). */
async function salesStats(ctx: Ctx, tenantId: Id<"tenants">, shopUserId: Id<"userProfiles">, now: number) {
  const shop = new Map<string, { sold30: number; sold60: number; sold90: number }>();
  const app = new Map<string, number>();
  const orders = await ctx.db.query("shopOrders").withIndex("by_tenant_time", (q) => q.eq("tenantId", tenantId).gte("createdAt", now - 200 * DAY)).collect();
  for (const o of orders) {
    if (o.status === "cancelled") continue;
    for (const i of o.items) {
      if (i.progress !== "delivered" || !i.progressAt || i.progressAt < now - 90 * DAY) continue;
      app.set(i.productId, (app.get(i.productId) ?? 0) + i.quantity);
      if (i.source?.supplierUserId !== shopUserId && i.handlerUserId !== shopUserId) continue;
      const s = shop.get(i.productId) ?? { sold30: 0, sold60: 0, sold90: 0 };
      s.sold90 += i.quantity;
      if (i.progressAt >= now - 60 * DAY) s.sold60 += i.quantity;
      if (i.progressAt >= now - 30 * DAY) s.sold30 += i.quantity;
      shop.set(i.productId, s);
    }
  }
  return { shop, app };
}

async function capRow(ctx: Ctx, financierUserId: Id<"userProfiles">, productId: Id<"products">) {
  return await ctx.db.query("financierCaps").withIndex("by_financier_product", (q) => q.eq("financierUserId", financierUserId).eq("productId", productId)).unique();
}

/** How many units this buyer may still buy of a product, and why. */
async function allowanceFor(
  ctx: Ctx,
  a: { tenantId: Id<"tenants">; shopUserId: Id<"userProfiles">; buyerUserId: Id<"userProfiles">; kind: "shop" | "financier"; productId: Id<"products">; settings: StockFinanceSettings; sold60: number }
) {
  const shopUnits = (
    await Promise.all(
      UNSOLD.map((status) =>
        ctx.db.query("financedUnits").withIndex("by_shop_product_status", (q) => q.eq("shopUserId", a.shopUserId).eq("productId", a.productId).eq("status", status)).collect()
      )
    )
  ).flat();
  const shopHeldUnsold = shopUnits.length;
  const ceiling = shopCeiling(a.sold60, a.settings.startingCap);
  const ahead = shopUnits.filter((u) => u.status === "in_stock" || u.status === "ordered").length;
  if (a.kind === "shop") {
    return { cap: null, level: null, ownerLimit: null, frozen: false, heldUnsold: shopUnits.filter((u) => u.ownerUserId === a.buyerUserId).length, ceiling, shopHeldUnsold, ahead, canBuy: purchaseAllowance({ cap: null, ownerLimit: null, heldUnsold: 0, ceiling, shopHeldUnsold, frozen: false }) };
  }
  const row = await capRow(ctx, a.buyerUserId, a.productId);
  const level = row?.level ?? 1;
  const cap = capForLevel(level, a.settings);
  const heldUnsold = shopUnits.filter((u) => u.ownerUserId === a.buyerUserId).length;
  const frozen = row?.frozen ?? false;
  return {
    cap, level, ownerLimit: row?.ownerLimit ?? null, frozen, heldUnsold, ceiling, shopHeldUnsold, ahead,
    canBuy: purchaseAllowance({ cap, ownerLimit: row?.ownerLimit ?? null, heldUnsold, ceiling, shopHeldUnsold, frozen })
  };
}

// ---------------------------------------------------------------- shop owner

/** The shop owner's Stock Finance page. */
export const shopHome = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { profile, tenant, settings, rates } = await requireShopOwner(ctx, args.tenantId);
    const fmt = (m: number) => formatMinorUnits(m, tenant.defaultCurrency);
    const financiers = [];
    for (const m of await financiersOf(ctx, args.tenantId, profile._id)) {
      const person = await ctx.db.get(m.userId);
      const agreement = await latestAgreement(ctx, m.userId);
      const units = (await ctx.db.query("financedUnits").withIndex("by_owner", (q) => q.eq("ownerUserId", m.userId)).collect()).filter((u) => u.shopUserId === profile._id);
      const limits = (await ctx.db.query("financierCaps").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).collect()).filter((c) => c.financierUserId === m.userId);
      financiers.push({
        userId: m.userId,
        name: person?.displayName ?? "Unknown",
        email: person?.email ?? "",
        status: m.status !== "active" ? ("removed" as const) : m.financierPaused ? ("paused" as const) : ("active" as const),
        agreement: agreement
          ? { version: agreement.version, split: agreement.split, splitText: splitLabel(agreement.split, fmt), accepted: Boolean(agreement.acceptedAt), allowedProductIds: agreement.allowedProductIds ?? null, termsText: agreement.termsText }
          : null,
        unitsUnsold: units.filter(isUnsold).length,
        unitsSold: units.filter((u) => u.status === "settled").length,
        limits: await Promise.all(limits.filter((c) => c.ownerLimit !== undefined).map(async (c) => ({ productId: c.productId, product: (await ctx.db.get(c.productId))?.name ?? "Product", limit: c.ownerLimit! })))
      });
    }
    const invites = (await pendingInvitesOf(ctx, args.tenantId, profile._id)).map((i) => ({ id: i._id, email: i.email, createdAt: i.createdAt }));
    const units = (await ctx.db.query("financedUnits").withIndex("by_tenant_status", (q) => q.eq("tenantId", args.tenantId)).collect()).filter(
      (u) => u.shopUserId === profile._id && isUnsold(u)
    );
    const byProduct = new Map<string, Doc<"financedUnits">[]>();
    for (const u of units) byProduct.set(u.productId, [...(byProduct.get(u.productId) ?? []), u]);
    const stock = [];
    for (const [productId, list] of byProduct) {
      const product = await ctx.db.get(productId as Id<"products">);
      list.sort((a, b) => (a.receivedAt ?? Infinity) - (b.receivedAt ?? Infinity));
      stock.push({
        productId,
        product: product ? `${product.brand} ${product.name}` : "Product",
        units: await Promise.all(list.map(async (u, index) => ({
          id: u._id,
          position: u.status === "in_stock" ? index + 1 : null,
          owner: u.ownerUserId === profile._id ? "Your shop" : ((await ctx.db.get(u.ownerUserId))?.displayName ?? "Financier"),
          status: u.status,
          serialNo: u.serialNo ?? "",
          receivedAt: u.receivedAt ?? null,
          unitPriceMinor: u.unitPriceMinor,
          floorPriceMinor: u.floorPriceMinor,
          photo: (await unitPhotoList(ctx, u._id, 1))[0]?.url ?? null
        })))
      });
    }
    return {
      currency: tenant.defaultCurrency,
      exponent: currencyExponent(tenant.defaultCurrency),
      inviteLimit: rates.inviteLimit,
      invitesUsed: financiers.filter((f) => f.status !== "removed").length + invites.length,
      rates,
      startingCap: settings.startingCap,
      defaultTerms: DEFAULT_TERMS,
      financiers,
      invites,
      stock
    };
  }
});

/** Invites a friend by email as a stock financier of this shop. */
export const inviteFinancier = mutation({
  args: { tenantId: v.id("tenants"), email: v.string() },
  handler: async (ctx, args) => {
    const { profile, rates } = await requireShopOwner(ctx, args.tenantId);
    const email = normaliseEmail(args.email);
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ConvexError("Enter the financier's email address.");
    const active = (await financiersOf(ctx, args.tenantId, profile._id)).filter((m) => m.status === "active");
    const pending = await pendingInvitesOf(ctx, args.tenantId, profile._id);
    if (pending.some((i) => i.email === email)) return { invited: true, existing: false };
    if (active.length + pending.length >= rates.inviteLimit) {
      throw new ConvexError(`Your shop can have ${rates.inviteLimit} financiers. Remove one or cancel an invitation first.`);
    }
    const existing = await ctx.db.query("userProfiles").withIndex("by_email", (q) => q.eq("email", email)).first();
    let entityId: string;
    if (existing) {
      const membership = await ctx.db.query("memberships").withIndex("by_user_tenant", (q) => q.eq("userId", existing._id).eq("tenantId", args.tenantId)).unique();
      if (membership) throw new ConvexError("This person already has a Solar Switch account with another role, so they cannot be a financier.");
      entityId = await ctx.db.insert("memberships", {
        tenantId: args.tenantId, userId: existing._id, role: "stock_financier", status: "active", managerUserId: profile._id, createdAt: Date.now(), createdBy: profile.authSubject
      });
      await ensureDefaultAgreement(ctx, args.tenantId, profile._id, existing._id, profile.authSubject);
    } else {
      entityId = await ctx.db.insert("staffInvites", { tenantId: args.tenantId, email, role: "stock_financier", managerUserId: profile._id, createdAt: Date.now(), createdBy: profile.authSubject });
    }
    await recordAudit(ctx, profile, { tenantId: args.tenantId, action: "stock_finance.financier_invited", entityType: existing ? "memberships" : "staffInvites", entityId, summary: `${email} invited as a stock financier.` });
    return { invited: true, existing: Boolean(existing) };
  }
});

export const cancelFinancierInvite = mutation({
  args: { tenantId: v.id("tenants"), inviteId: v.id("staffInvites") },
  handler: async (ctx, args) => {
    const { profile } = await requireShopOwner(ctx, args.tenantId);
    const invite = await ctx.db.get(args.inviteId);
    if (!invite || invite.tenantId !== args.tenantId || invite.managerUserId !== profile._id || invite.role !== "stock_financier" || invite.acceptedAt) throw new ConvexError(NOT_FOUND);
    await ctx.db.delete(invite._id);
    await recordAudit(ctx, profile, { tenantId: args.tenantId, action: "stock_finance.invite_cancelled", entityType: "staffInvites", entityId: invite._id, summary: `Financier invitation for ${invite.email} cancelled.` });
    return { ok: true };
  }
});

/** A paused financier keeps what they own but cannot buy more. */
export const setFinancierPaused = mutation({
  args: { tenantId: v.id("tenants"), financierUserId: v.id("userProfiles"), paused: v.boolean() },
  handler: async (ctx, args) => {
    const { profile } = await requireShopOwner(ctx, args.tenantId);
    const m = await requireFinancierOfShop(ctx, args.tenantId, profile._id, args.financierUserId);
    await ctx.db.patch(m._id, { financierPaused: args.paused ? true : undefined });
    await recordAudit(ctx, profile, { tenantId: args.tenantId, action: args.paused ? "stock_finance.financier_paused" : "stock_finance.financier_resumed", entityType: "memberships", entityId: m._id, summary: `Financier ${args.paused ? "paused" : "resumed"}.` });
    return { ok: true };
  }
});

/** A new version of a financier's agreement. They must accept it before buying again. */
export const saveAgreement = mutation({
  args: {
    tenantId: v.id("tenants"),
    financierUserId: v.id("userProfiles"),
    split: splitArg,
    allowedProductIds: v.union(v.array(v.id("products")), v.null()),
    termsText: v.string()
  },
  handler: async (ctx, args) => {
    const { profile } = await requireShopOwner(ctx, args.tenantId);
    await requireFinancierOfShop(ctx, args.tenantId, profile._id, args.financierUserId);
    const split = validateSplit(args.split);
    const termsText = args.termsText.trim();
    if (termsText.length < 20 || termsText.length > MAX_TERMS) throw new ConvexError("Write the terms (20 to 10,000 characters).");
    if (args.allowedProductIds) {
      for (const id of args.allowedProductIds) {
        const p = await ctx.db.get(id);
        if (!p || p.tenantId !== args.tenantId) throw new ConvexError("One of the chosen products was not found.");
      }
    }
    const previous = await latestAgreement(ctx, args.financierUserId);
    const id = await ctx.db.insert("financingAgreements", {
      tenantId: args.tenantId, shopUserId: profile._id, financierUserId: args.financierUserId, version: (previous?.version ?? 0) + 1,
      split, allowedProductIds: args.allowedProductIds?.length ? args.allowedProductIds : undefined, termsText, createdAt: Date.now(), createdBy: profile.authSubject
    });
    await recordAudit(ctx, profile, { tenantId: args.tenantId, action: "stock_finance.agreement_sent", entityType: "financingAgreements", entityId: id, summary: `Agreement version ${(previous?.version ?? 0) + 1} sent to a financier.`, metadata: { split } });
    return { ok: true };
  }
});

/** The shop owner's own lower limit for one financier and product; null removes it. */
export const setFinancierLimit = mutation({
  args: { tenantId: v.id("tenants"), financierUserId: v.id("userProfiles"), productId: v.id("products"), limit: v.union(v.number(), v.null()) },
  handler: async (ctx, args) => {
    const { profile } = await requireShopOwner(ctx, args.tenantId);
    await requireFinancierOfShop(ctx, args.tenantId, profile._id, args.financierUserId);
    if (args.limit !== null && (!Number.isInteger(args.limit) || args.limit < 0 || args.limit > 10_000)) throw new ConvexError("The limit must be a whole number of units.");
    const row = await capRow(ctx, args.financierUserId, args.productId);
    if (row) await ctx.db.patch(row._id, { ownerLimit: args.limit ?? undefined });
    else await ctx.db.insert("financierCaps", { tenantId: args.tenantId, financierUserId: args.financierUserId, productId: args.productId, level: 1, levelSince: Date.now(), paidOutAtLevel: 0, ownerLimit: args.limit ?? undefined, frozen: false });
    await recordAudit(ctx, profile, { tenantId: args.tenantId, action: "stock_finance.financier_limit", entityType: "financierCaps", entityId: args.productId, summary: args.limit === null ? "Financier limit removed." : `Financier limited to ${args.limit} unit(s) of a product.` });
    return { ok: true };
  }
});

// ---------------------------------------------------------------- financier

/** The financier's page: their shop, agreement, units and purchases. */
export const myStock = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const v0 = await viewer(ctx, args.tenantId);
    if (v0.kind !== "financier") throw new ConvexError(NOT_FOUND);
    const { profile, tenant, membership } = v0;
    const fmt = (m: number) => formatMinorUnits(m, tenant.defaultCurrency);
    const shop = await ctx.db.get(v0.shopUserId);
    const agreement = await latestAgreement(ctx, profile._id);
    const settings = await loadSettings(ctx, args.tenantId);
    const units = await ctx.db.query("financedUnits").withIndex("by_owner", (q) => q.eq("ownerUserId", profile._id)).collect();
    units.sort((a, b) => b._creationTime - a._creationTime);
    const settlements = new Map<string, Doc<"unitSettlements">>();
    for (const u of units.filter((x) => x.status === "settled")) {
      const s = await ctx.db.query("unitSettlements").withIndex("by_unit", (q) => q.eq("unitId", u._id)).first();
      if (s) settlements.set(u._id, s);
    }
    const purchases = await ctx.db.query("stockPurchases").withIndex("by_buyer_time", (q) => q.eq("buyerUserId", profile._id)).order("desc").take(30);
    const livePrices = new Map<string, number | null>();
    return {
      currency: tenant.defaultCurrency,
      exponent: currencyExponent(tenant.defaultCurrency),
      shopName: shop?.displayName ?? "Your shop",
      shopOn: v0.shopOn,
      paused: Boolean(membership.financierPaused),
      recallNoticeHours: settings.recallNoticeHours,
      agreement: agreement
        ? { id: agreement._id, version: agreement.version, splitText: splitLabel(agreement.split, fmt), termsText: agreement.termsText, acceptedAt: agreement.acceptedAt ?? null, products: agreement.allowedProductIds ? await Promise.all(agreement.allowedProductIds.map(async (id) => (await ctx.db.get(id))?.name ?? "Product")) : null }
        : null,
      units: await Promise.all(units.slice(0, 200).map(async (u) => {
        const product = await ctx.db.get(u.productId);
        const s = settlements.get(u._id);
        if (product && !livePrices.has(u.productId)) {
          const live = await productPrice(ctx, product);
          livePrices.set(u.productId, live && live.currency === tenant.defaultCurrency ? live.listMinor : null);
        }
        const livePriceMinor = livePrices.get(u.productId) ?? null;
        return {
          livePriceMinor,
          differenceMinor: livePriceMinor === null ? null : livePriceMinor - u.unitPriceMinor,
          id: u._id,
          product: product ? `${product.brand} ${product.name}` : "Product",
          status: u.status,
          serialNo: u.serialNo ?? "",
          unitPriceMinor: u.unitPriceMinor,
          floorPriceMinor: u.floorPriceMinor,
          receivedAt: u.receivedAt ?? null,
          lastCountedAt: u.lastCountedAt ?? null,
          recallReadyAt: u.recallRequestedAt ? u.recallRequestedAt + settings.recallNoticeHours * 3_600_000 : null,
          settlement: s ? { saleMinor: s.saleMinor, feesMinor: s.serviceFeeMinor + s.warehousingFeeMinor, cashbackMinor: s.cashbackMinor, earningsMinor: s.ownerEarningsMinor, at: s.createdAt } : null,
          photos: await unitPhotoList(ctx, u._id, 6)
        };
      })),
      purchases: await Promise.all(purchases.map(async (p) => {
        const order = await ctx.db.get(p.orderId);
        const plan = order?.paymentPlanId ? await ctx.db.get(order.paymentPlanId) : null;
        return {
          id: p._id, product: p.productName, units: p.units, totalMinor: p.totalMinor, reference: p.reference, orderNumber: order?.number ?? "",
          paid: order?.payment?.status === "paid", cancelled: order?.status === "cancelled", paidFrom: p.paidFrom,
          payLink: plan && plan.status === "awaiting_payment" ? `/pay/${plan._id}?k=${plan.accessKey}` : null, createdAt: p.createdAt
        };
      }))
    };
  }
});

export const acceptAgreement = mutation({
  args: { tenantId: v.id("tenants"), agreementId: v.id("financingAgreements") },
  handler: async (ctx, args) => {
    const v0 = await viewer(ctx, args.tenantId);
    if (v0.kind !== "financier") throw new ConvexError(NOT_FOUND);
    const agreement = await ctx.db.get(args.agreementId);
    const latest = await latestAgreement(ctx, v0.profile._id);
    if (!agreement || agreement.financierUserId !== v0.profile._id || latest?._id !== agreement._id) throw new ConvexError("This is not your latest agreement.");
    if (agreement.acceptedAt) return { ok: true };
    await ctx.db.patch(agreement._id, { acceptedAt: Date.now() });
    await recordAudit(ctx, v0.profile, { tenantId: args.tenantId, action: "stock_finance.agreement_accepted", entityType: "financingAgreements", entityId: agreement._id, summary: `Agreement version ${agreement.version} accepted.` });
    return { ok: true };
  }
});

// ---------------------------------------------------------------- buying (shop owner or financier)

/** Why this viewer cannot buy right now, or null. */
async function buyBlock(ctx: Ctx, v0: Awaited<ReturnType<typeof viewer>>) {
  if (!v0.shopOn) return "Stock Finance is switched off for this shop, so no new stock can be bought. Units you own keep selling.";
  if (v0.kind === "financier") {
    if (v0.membership.financierPaused) return "Your shop has paused your buying. Units you own keep selling.";
    const a = await latestAgreement(ctx, v0.profile._id);
    if (!a) return "Your shop has not sent you an agreement yet.";
    if (!a.acceptedAt) return "Read and accept your agreement first.";
  }
  return null;
}

/** Products this viewer can buy, with price, how many more they may buy, and how fast each sells. */
export const buyable = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const v0 = await viewer(ctx, args.tenantId);
    const { tenant, profile } = v0;
    const blocked = await buyBlock(ctx, v0);
    const settings = await loadSettings(ctx, args.tenantId);
    const account = await findUserAccount(ctx, args.tenantId, profile._id);
    const wallet = account ? totalOf(await balances(ctx, account._id)) : 0;
    const base = { currency: tenant.defaultCurrency, exponent: currencyExponent(tenant.defaultCurrency), walletMinor: wallet, blocked };
    if (blocked) return { ...base, products: [] };
    const agreement = v0.kind === "financier" ? await latestAgreement(ctx, profile._id) : null;
    const allowed = agreement?.allowedProductIds ? new Set<string>(agreement.allowedProductIds) : null;
    const percent = sourceMarginOf(tenant);
    const distributionPrice = await distributionPrices(ctx, tenant);
    const hidden = await hiddenShopBrands(ctx, tenant._id);
    const { shop: sales, app } = await salesStats(ctx, args.tenantId, v0.shopUserId, Date.now());
    const products = await ctx.db.query("products").withIndex("by_tenant", (q) => q.eq("tenantId", tenant._id)).take(3000);
    const out = [];
    for (const p of products) {
      if (p.status !== "active" || p.discontinued || !shownInShop(hidden, p)) continue;
      if (allowed && !allowed.has(p._id)) continue;
      const distribution = await distributionPrice(p);
      if (distribution === null) continue;
      const s = sales.get(p._id) ?? { sold30: 0, sold60: 0, sold90: 0 };
      const allowance = await allowanceFor(ctx, { tenantId: args.tenantId, shopUserId: v0.shopUserId, buyerUserId: profile._id, kind: v0.kind, productId: p._id, settings, sold60: s.sold60 });
      const unitPriceMinor = withSourceMargin(distribution, percent);
      const live = await productPrice(ctx, p);
      const shopPriceMinor = live && live.currency === tenant.defaultCurrency ? live.listMinor : null;
      out.push({
        productId: p._id,
        name: p.name,
        brand: p.brand,
        model: p.model,
        unitPriceMinor,
        shopPriceMinor,
        differenceMinor: shopPriceMinor === null ? null : shopPriceMinor - unitPriceMinor,
        ...allowance,
        noSales: s.sold60 === 0,
        salesLine: salesLine({ sold30: s.sold30, sold90: s.sold90, appSold90: app.get(p._id) ?? 0, ahead: allowance.ahead })
      });
    }
    out.sort((a, b) => Number(b.canBuy > 0) - Number(a.canBuy > 0) || a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name));
    return { ...base, products: out };
  }
});

export const buy = mutation({
  args: {
    tenantId: v.id("tenants"),
    productId: v.id("products"),
    units: v.number(),
    floorPriceMinor: v.optional(v.number()),
    pay: v.union(v.literal("checkout"), v.literal("wallet"))
  },
  handler: async (ctx, args) => {
    const v0 = await viewer(ctx, args.tenantId);
    const { tenant, profile } = v0;
    const blocked = await buyBlock(ctx, v0);
    if (blocked) throw new ConvexError(blocked);
    if (!Number.isInteger(args.units) || args.units < 1 || args.units > MAX_UNITS_PER_PURCHASE) throw new ConvexError("Choose how many units (at least 1).");
    const product = await ctx.db.get(args.productId);
    if (!product || product.tenantId !== args.tenantId || product.status !== "active" || product.discontinued) throw new ConvexError("This product is not available.");
    const agreement = v0.kind === "financier" ? (await latestAgreement(ctx, profile._id))! : null;
    if (agreement?.allowedProductIds && !agreement.allowedProductIds.includes(product._id)) throw new ConvexError("Your agreement does not include this product.");
    const settings = await loadSettings(ctx, args.tenantId);
    const { shop: sales } = await salesStats(ctx, args.tenantId, v0.shopUserId, Date.now());
    const allowance = await allowanceFor(ctx, { tenantId: args.tenantId, shopUserId: v0.shopUserId, buyerUserId: profile._id, kind: v0.kind, productId: product._id, settings, sold60: sales.get(product._id)?.sold60 ?? 0 });
    if (args.units > allowance.canBuy) {
      throw new ConvexError(
        allowance.canBuy === 0
          ? allowance.frozen
            ? "You cannot buy more of this product while one of your units has been unsold for over 120 days."
            : "You cannot buy more of this product right now: you or the shop are at the limit."
          : `You can buy at most ${allowance.canBuy} more of this product right now.`
      );
    }
    const reference = randomCode("SF");
    // The units come through a Sourcing shop order delivered to Solar Switch's warehouse, paid 100%
    // at checkout or from the buyer's wallet.
    const placed = await placeSourceOrder(ctx, {
      tenant,
      buyer: profile,
      resellerUserId: v0.shopUserId,
      items: [{ productId: product._id, quantity: args.units }],
      deliveryLocation: "Solar Switch warehouse (Stock Finance)",
      note: `Stock Finance purchase ${reference}`,
      pay: args.pay
    });
    const unitPriceMinor = placed.totalMinor / args.units;
    const floorPriceMinor = args.floorPriceMinor ?? unitPriceMinor;
    if (!Number.isInteger(floorPriceMinor) || floorPriceMinor < 0) throw new ConvexError("The lowest sale price must be a whole amount.");
    const now = Date.now();
    const purchaseId = await ctx.db.insert("stockPurchases", {
      tenantId: args.tenantId, shopUserId: v0.shopUserId, buyerUserId: profile._id, buyerKind: v0.kind, productId: product._id,
      productName: `${product.brand} ${product.name}`, units: args.units, unitPriceMinor, currency: tenant.defaultCurrency,
      totalMinor: placed.totalMinor, agreementId: agreement?._id, reference, orderId: placed.orderId, paidFrom: args.pay, createdAt: now
    });
    for (let n = 0; n < args.units; n++) {
      await ctx.db.insert("financedUnits", {
        tenantId: args.tenantId, shopUserId: v0.shopUserId, productId: product._id, ownerUserId: profile._id, ownerKind: v0.kind,
        purchaseId, agreementId: agreement?._id, unitPriceMinor, currency: tenant.defaultCurrency, floorPriceMinor, status: "ordered"
      });
    }
    if (v0.kind === "financier" && !(await capRow(ctx, profile._id, product._id))) {
      await ctx.db.insert("financierCaps", { tenantId: args.tenantId, financierUserId: profile._id, productId: product._id, level: 1, levelSince: now, paidOutAtLevel: 0, frozen: false });
    }
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId, action: "stock_finance.purchase", entityType: "stockPurchases", entityId: purchaseId,
      summary: `${args.units} × ${product.name} bought for ${formatMinorUnits(placed.totalMinor, tenant.defaultCurrency)} (${reference}, order ${placed.number}).`
    });
    return { reference, number: placed.number, totalMinor: placed.totalMinor, paidFromWallet: placed.paidFromWallet, plan: placed.plan };
  }
});

async function ownUnit(ctx: Ctx, tenantId: Id<"tenants">, unitId: Id<"financedUnits">) {
  const v0 = await viewer(ctx, tenantId);
  const unit = await ctx.db.get(unitId);
  if (!unit || unit.tenantId !== tenantId || unit.ownerUserId !== v0.profile._id) throw new ConvexError(NOT_FOUND);
  return { v0, unit };
}

/** The lowest price a unit may sell for; it is skipped for any sale below it. */
export const setFloorPrice = mutation({
  args: { tenantId: v.id("tenants"), unitId: v.id("financedUnits"), floorPriceMinor: v.number() },
  handler: async (ctx, args) => {
    const { v0, unit } = await ownUnit(ctx, args.tenantId, args.unitId);
    if (unit.status !== "ordered" && unit.status !== "in_stock") throw new ConvexError("The lowest price can only change before the unit is taken for a sale.");
    if (!Number.isInteger(args.floorPriceMinor) || args.floorPriceMinor < 0) throw new ConvexError("Enter a whole amount.");
    await ctx.db.patch(unit._id, { floorPriceMinor: args.floorPriceMinor });
    await recordAudit(ctx, v0.profile, { tenantId: args.tenantId, action: "stock_finance.floor_price", entityType: "financedUnits", entityId: unit._id, summary: `Lowest sale price set to ${formatMinorUnits(args.floorPriceMinor, unit.currency)}.` });
    return { ok: true };
  }
});

/** Asks to collect an unsold unit from the warehouse after the notice period. */
export const requestRecall = mutation({
  args: { tenantId: v.id("tenants"), unitId: v.id("financedUnits") },
  handler: async (ctx, args) => {
    const { v0, unit } = await ownUnit(ctx, args.tenantId, args.unitId);
    if (unit.status !== "in_stock") throw new ConvexError("Only a unit waiting in the warehouse can be recalled.");
    await ctx.db.patch(unit._id, { status: "recall_requested", recallRequestedAt: Date.now() });
    await recordAudit(ctx, v0.profile, { tenantId: args.tenantId, action: "stock_finance.recall_requested", entityType: "financedUnits", entityId: unit._id, summary: `Recall requested for unit ${unit.serialNo ?? ""}.` });
    return { ok: true };
  }
});

export const cancelRecall = mutation({
  args: { tenantId: v.id("tenants"), unitId: v.id("financedUnits") },
  handler: async (ctx, args) => {
    const { v0, unit } = await ownUnit(ctx, args.tenantId, args.unitId);
    if (unit.status !== "recall_requested") throw new ConvexError("This unit has no recall waiting.");
    await ctx.db.patch(unit._id, { status: "in_stock", recallRequestedAt: undefined });
    await recordAudit(ctx, v0.profile, { tenantId: args.tenantId, action: "stock_finance.recall_cancelled", entityType: "financedUnits", entityId: unit._id, summary: `Recall cancelled for unit ${unit.serialNo ?? ""}.` });
    return { ok: true };
  }
});

// ---------------------------------------------------------------- finance agents

/** The purchase's Sourcing order was never paid: cancel both; its units go with them. */
export const cancelPurchase = mutation({
  args: { purchaseId: v.id("stockPurchases"), reason: v.string() },
  handler: async (ctx, args) => {
    const p = await ctx.db.get(args.purchaseId);
    if (!p) throw new ConvexError(NOT_FOUND);
    const { profile } = await requireFinanceAgent(ctx, p.tenantId);
    const order = await ctx.db.get(p.orderId);
    if (order?.payment?.status === "paid") throw new ConvexError("This purchase is paid; it cannot be cancelled here.");
    const note = args.reason.trim().slice(0, 300) || "No payment received.";
    for (const u of await ctx.db.query("financedUnits").withIndex("by_purchase", (q) => q.eq("purchaseId", p._id)).collect()) {
      if (u.status === "ordered") await ctx.db.patch(u._id, { status: "cancelled", closedAt: Date.now() });
    }
    if (order && order.status !== "cancelled") await ctx.db.patch(order._id, { status: "cancelled", updatedAt: Date.now() });
    await recordAudit(ctx, profile, { tenantId: p.tenantId, action: "stock_finance.purchase_cancelled", entityType: "stockPurchases", entityId: p._id, summary: `Purchase ${p.reference} cancelled: ${note}` });
    return { ok: true };
  }
});
