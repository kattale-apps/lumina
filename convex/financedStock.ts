/**
 * Stock Finance: the physical units (work packages 4 and 5).
 *
 *  - Warehouse staff (super admin, inventory administrators) receive each paid unit with its serial
 *    number and an arrival photo, photograph stock at monthly counts and at dispatch, hand recalled
 *    units back to their owners, and record damage. Solar Switch is responsible for units in its
 *    care: damage credits the owner's wallet with the purchase price.
 *  - Selling: when an order item handled by a Stock Finance shop is marked ready, the shop's oldest
 *    financed units of that product are taken for it (a unit whose owner's lowest price is above
 *    the sale is skipped); marked delivered, they wait out the return window. Cancelling the order,
 *    moving the item back or giving it to someone else releases them. (syncOrderLine)
 *  - Settlement (every 15 minutes): delivered units past the return window are settled: the service
 *    and warehousing fees come off the sale, the owner gets the purchase price back and the agreed
 *    share of the margin, the shop the rest, all into wallets.
 *  - Cap ladder (nightly): a financier who has been paid out their cap's worth of units and stayed
 *    the days at their level moves up (the cap doubles); unsold units over 120 days freeze it.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { requireTenantMembership } from "./lib/auth";
import { postTxn, userAccount, type WalletLine } from "./lib/ledger";
import { currencyExponent, formatMinorUnits } from "./lib/money";
import { DEFAULT_SPLIT, FREEZE_AFTER_DAYS, capForLevel, effectiveForShop, settleUnit, type Split, type StockFinanceSettings } from "./lib/stockFinance";
import { NOT_FOUND, loadSettings } from "./stockFinanceAdmin";
import { creditWallet } from "./wallets";

type Ctx = QueryCtx | MutationCtx;
const DAY = 86_400_000;
const WAREHOUSE_ROLES = ["super_admin", "inventory_admin"] as const;
const MAX_PHOTO_BYTES = 12 * 1024 * 1024;
const COUNT_EVERY_DAYS = 30;

/** Statuses of a unit not yet sold, recalled or written off. */
export const UNSOLD = ["ordered", "in_stock", "dispatched", "delivered", "recall_requested"] as const;
export const isUnsold = (u: Doc<"financedUnits">) => (UNSOLD as readonly string[]).includes(u.status);

async function shopRow(ctx: Ctx, tenantId: Id<"tenants">, shopUserId: Id<"userProfiles">) {
  return await ctx.db
    .query("stockFinanceShops")
    .withIndex("by_tenant_shop", (q) => q.eq("tenantId", tenantId).eq("shopUserId", shopUserId))
    .unique();
}

// ---------------------------------------------------------------- selling (order hooks)

/**
 * Brings the financed units taken for one order line in line with the line: taken while the line
 * is ready or delivered for a Stock Finance shop, released otherwise. Called by convex/shop.ts
 * after every change to an order's items or status. Settled units are never touched.
 */
export async function syncOrderLine(ctx: MutationCtx, orderId: Id<"shopOrders">, productId: Id<"products">) {
  const order = await ctx.db.get(orderId);
  if (!order) return;
  const line = order.items.find((i) => i.productId === productId);
  const taken = (await ctx.db.query("financedUnits").withIndex("by_order", (q) => q.eq("orderId", orderId)).collect()).filter(
    (u) => u.productId === productId && (u.status === "dispatched" || u.status === "delivered")
  );

  let want = 0;
  let shopUserId: Id<"userProfiles"> | undefined;
  let sale: number | undefined;
  let target: "dispatched" | "delivered" = "dispatched";
  if (line && order.status !== "cancelled" && (line.progress === "ready" || line.progress === "delivered")) {
    shopUserId = line.source?.supplierUserId ?? line.handlerUserId;
    if (shopUserId && (await shopRow(ctx, order.tenantId, shopUserId))) {
      // The amount the shop is paid for the unit: its cost price on the line's source.
      if (line.source?.supplierUserId === shopUserId && typeof line.source.costMinor === "number" && (!line.source.currency || line.source.currency === order.currency)) {
        sale = line.source.costMinor;
        want = line.quantity;
        target = line.progress === "delivered" ? "delivered" : "dispatched";
      }
    }
  }

  const now = Date.now();
  const keep = taken.filter((u) => u.shopUserId === shopUserId).sort((a, b) => (a.receivedAt ?? 0) - (b.receivedAt ?? 0));
  const release = [...taken.filter((u) => u.shopUserId !== shopUserId), ...keep.slice(want)];
  for (const u of release) {
    await ctx.db.patch(u._id, { status: "in_stock", orderId: undefined, saleAmountMinor: undefined, dispatchedAt: undefined, deliveredAt: undefined });
  }
  const kept = keep.slice(0, want);
  const deliveredAt = target === "delivered" ? (line?.progressAt ?? now) : undefined;
  for (const u of kept) {
    await ctx.db.patch(u._id, { status: target, saleAmountMinor: sale, deliveredAt });
  }
  let need = want - kept.length;
  if (need > 0 && shopUserId && sale !== undefined) {
    const candidates = await ctx.db
      .query("financedUnits")
      .withIndex("by_shop_product_status", (q) => q.eq("shopUserId", shopUserId!).eq("productId", productId).eq("status", "in_stock"))
      .collect();
    for (const u of candidates) {
      if (need === 0) break;
      if (u.floorPriceMinor > sale) continue;
      await ctx.db.patch(u._id, { status: target, orderId, saleAmountMinor: sale, dispatchedAt: now, deliveredAt });
      need--;
    }
  }
}

/** Every line of an order (after its status changed, or items were given to someone else). */
export async function syncOrder(ctx: MutationCtx, orderId: Id<"shopOrders">) {
  const order = await ctx.db.get(orderId);
  if (!order) return;
  const productIds = new Set<Id<"products">>(order.items.map((i) => i.productId));
  for (const u of await ctx.db.query("financedUnits").withIndex("by_order", (q) => q.eq("orderId", orderId)).collect()) productIds.add(u.productId);
  for (const p of productIds) await syncOrderLine(ctx, orderId, p);
}

// ---------------------------------------------------------------- settlement

async function agreementSplit(ctx: Ctx, unit: Doc<"financedUnits">): Promise<Split> {
  if (!unit.agreementId) return DEFAULT_SPLIT;
  const a = await ctx.db.get(unit.agreementId);
  return a?.split ?? DEFAULT_SPLIT;
}

async function settleOne(ctx: MutationCtx, unit: Doc<"financedUnits">, settings: StockFinanceSettings, now: number) {
  if (unit.status !== "delivered" || unit.saleAmountMinor === undefined || !unit.orderId) return false;
  const order = await ctx.db.get(unit.orderId);
  const line = order?.items.find((i) => i.productId === unit.productId);
  if (!order || order.status === "cancelled" || line?.progress !== "delivered") return false;
  const existing = await ctx.db.query("unitSettlements").withIndex("by_unit", (q) => q.eq("unitId", unit._id)).first();
  if (existing) return false;
  const tenant = (await ctx.db.get(unit.tenantId))!;
  const rates = effectiveForShop(settings, await shopRow(ctx, unit.tenantId, unit.shopUserId));
  const split = await agreementSplit(ctx, unit);
  const r = settleUnit({
    saleMinor: unit.saleAmountMinor,
    unitPriceMinor: unit.unitPriceMinor,
    serviceFeeBps: rates.serviceFeeBps,
    warehousingFeeBps: rates.warehousingFeeBps,
    ownerKind: unit.ownerKind,
    split
  });
  const owner = await userAccount(ctx, tenant, unit.ownerUserId);
  const lines: WalletLine[] = [
    { accountId: owner._id, bucket: "cashback", amountMinor: r.cashbackMinor },
    { accountId: owner._id, bucket: "earnings", amountMinor: r.ownerEarningsMinor }
  ];
  if (r.shopEarningsMinor > 0) {
    const shop = await userAccount(ctx, tenant, unit.shopUserId);
    lines.push({ accountId: shop._id, bucket: "earnings", amountMinor: r.shopEarningsMinor });
  }
  const product = await ctx.db.get(unit.productId);
  const txnId = await postTxn(ctx, tenant, { lines, kind: "settlement", refTable: "financedUnits", refId: unit._id, note: `${product?.name ?? "Unit"} ${unit.serialNo ?? ""}`.trim() });
  await ctx.db.insert("unitSettlements", {
    tenantId: unit.tenantId, unitId: unit._id, orderId: unit.orderId, shopUserId: unit.shopUserId, ownerUserId: unit.ownerUserId,
    saleMinor: unit.saleAmountMinor, serviceFeeMinor: r.serviceFeeMinor, warehousingFeeMinor: r.warehousingFeeMinor,
    unitPriceMinor: unit.unitPriceMinor, marginMinor: r.marginMinor, cashbackMinor: r.cashbackMinor,
    ownerEarningsMinor: r.ownerEarningsMinor, shopEarningsMinor: r.shopEarningsMinor,
    serviceFeeBps: rates.serviceFeeBps, warehousingFeeBps: rates.warehousingFeeBps,
    split: unit.ownerKind === "financier" ? JSON.stringify(split) : undefined, txnId: txnId ?? "none", createdAt: now
  });
  await ctx.db.patch(unit._id, { status: "settled", closedAt: now });
  if (unit.ownerKind === "financier") {
    const cap = await ctx.db
      .query("financierCaps")
      .withIndex("by_financier_product", (q) => q.eq("financierUserId", unit.ownerUserId).eq("productId", unit.productId))
      .unique();
    if (cap) await ctx.db.patch(cap._id, { paidOutAtLevel: cap.paidOutAtLevel + 1 });
    else await ctx.db.insert("financierCaps", { tenantId: unit.tenantId, financierUserId: unit.ownerUserId, productId: unit.productId, level: 1, levelSince: now, paidOutAtLevel: 1, frozen: false });
  }
  return true;
}

async function settleUnits(ctx: MutationCtx, opts: { now: number; ignoreWindow?: boolean; tenantId?: Id<"tenants"> }) {
  const due = await ctx.db.query("financedUnits").withIndex("by_status_delivered", (q) => q.eq("status", "delivered")).take(500);
  const settingsCache = new Map<string, StockFinanceSettings>();
  let settled = 0;
  for (const u of due) {
    if (opts.tenantId && u.tenantId !== opts.tenantId) continue;
    let settings = settingsCache.get(u.tenantId);
    if (!settings) settingsCache.set(u.tenantId, (settings = await loadSettings(ctx, u.tenantId)));
    if (!opts.ignoreWindow && (u.deliveredAt ?? opts.now) + settings.returnWindowDays * DAY > opts.now) continue;
    if (await settleOne(ctx, u, settings, opts.now)) settled++;
  }
  return settled;
}

/** Every 15 minutes (convex/crons.ts). `now` is for tests. */
export const settleDue = internalMutation({
  args: { now: v.optional(v.number()) },
  handler: async (ctx, args) => ({ settled: await settleUnits(ctx, { now: args.now ?? Date.now() }) })
});

/**
 * Dev site only: settles delivered units now, without waiting for the return window, so the whole
 * flow can be tried in one sitting. Works only where the deployment has
 * STOCK_FINANCE_DEV_TOOLS=1 (never set it on production).
 */
export const devSettleNow = mutation({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { profile } = await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    if (process.env.STOCK_FINANCE_DEV_TOOLS !== "1") {
      throw new ConvexError("This test tool is off. On the dev deployment only, set STOCK_FINANCE_DEV_TOOLS=1 in the Convex dashboard.");
    }
    const settled = await settleUnits(ctx, { now: Date.now(), ignoreWindow: true, tenantId: args.tenantId });
    await recordAudit(ctx, profile, { tenantId: args.tenantId, action: "stock_finance.dev_settle", entityType: "financedUnits", entityId: args.tenantId, summary: `Test tool: ${settled} unit(s) settled without the return window.` });
    return { settled };
  }
});

/** Nightly (convex/crons.ts): caps double for financiers who earned it; old unsold stock freezes them. */
export const reviewCaps = internalMutation({
  args: { now: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const now = args.now ?? Date.now();
    const rows = await ctx.db.query("financierCaps").collect();
    const settingsCache = new Map<string, StockFinanceSettings>();
    let raised = 0;
    for (const row of rows) {
      let settings = settingsCache.get(row.tenantId);
      if (!settings) settingsCache.set(row.tenantId, (settings = await loadSettings(ctx, row.tenantId)));
      const units = (await ctx.db.query("financedUnits").withIndex("by_owner", (q) => q.eq("ownerUserId", row.financierUserId)).collect()).filter(
        (u) => u.productId === row.productId
      );
      const frozen = units.some((u) => u.status === "in_stock" && (u.receivedAt ?? now) < now - FREEZE_AFTER_DAYS * DAY);
      const cap = capForLevel(row.level, settings);
      const canRise = !frozen && cap < settings.maxCap && row.paidOutAtLevel >= cap && now - row.levelSince >= settings.daysPerLevel * DAY;
      if (canRise) {
        await ctx.db.patch(row._id, { level: row.level + 1, levelSince: now, paidOutAtLevel: 0, frozen: false });
        raised++;
      } else if (row.frozen !== frozen) {
        await ctx.db.patch(row._id, { frozen });
      }
    }
    return { raised };
  }
});

// ---------------------------------------------------------------- warehouse

/** A purchase is paid when its Sourcing order is (at checkout, from the wallet, or marked received). */
export async function purchasePaid(ctx: Ctx, purchaseId: Id<"stockPurchases">) {
  const purchase = await ctx.db.get(purchaseId);
  const order = purchase ? await ctx.db.get(purchase.orderId) : null;
  return order?.payment?.status === "paid" && order.status !== "cancelled";
}

async function requireWarehouse(ctx: Ctx, tenantId: Id<"tenants">) {
  return await requireTenantMembership(ctx, tenantId, WAREHOUSE_ROLES);
}

async function loadUnit(ctx: Ctx, tenantId: Id<"tenants">, unitId: Id<"financedUnits">) {
  const unit = await ctx.db.get(unitId);
  if (!unit || unit.tenantId !== tenantId) throw new ConvexError(NOT_FOUND);
  return unit;
}

async function checkPhoto(ctx: MutationCtx, storageId: Id<"_storage">) {
  const meta = await ctx.db.system.get(storageId);
  if (!meta) throw new ConvexError("The photo did not upload. Take it again.");
  if (!meta.contentType?.startsWith("image/") || meta.size > MAX_PHOTO_BYTES) {
    await ctx.storage.delete(storageId);
    throw new ConvexError("Upload a photo (an image under 12 MB).");
  }
}

async function addPhotoRow(
  ctx: MutationCtx,
  unit: Doc<"financedUnits">,
  profileId: Id<"userProfiles">,
  p: { kind: Doc<"unitPhotos">["kind"]; storageId: Id<"_storage">; lat?: number; lng?: number; note?: string }
) {
  await checkPhoto(ctx, p.storageId);
  await ctx.db.insert("unitPhotos", { tenantId: unit.tenantId, unitId: unit._id, kind: p.kind, storageId: p.storageId, note: p.note, takenAt: Date.now(), takenBy: profileId, lat: p.lat, lng: p.lng });
}

/** Photos of a unit, newest first, with links that work for a while. */
export async function unitPhotoList(ctx: Ctx, unitId: Id<"financedUnits">, limit = 12) {
  const rows = await ctx.db.query("unitPhotos").withIndex("by_unit", (q) => q.eq("unitId", unitId)).order("desc").take(limit);
  return await Promise.all(rows.map(async (r) => ({ kind: r.kind, takenAt: r.takenAt, note: r.note ?? "", url: await ctx.storage.getUrl(r.storageId) })));
}

export const photoUploadUrl = mutation({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requireWarehouse(ctx, args.tenantId);
    return await ctx.storage.generateUploadUrl();
  }
});

/** Warehouse staff: units to receive, counts due, units out for orders, recalls. */
export const warehouseDesk = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { tenant } = await requireWarehouse(ctx, args.tenantId);
    const now = Date.now();
    const names = new Map<string, string>();
    const nameOf = async (id: Id<"userProfiles">) => {
      if (!names.has(id)) {
        const p = await ctx.db.get(id);
        names.set(id, p?.displayName || p?.email || "Unknown");
      }
      return names.get(id)!;
    };
    const products = new Map<string, string>();
    const productName = async (id: Id<"products">) => {
      if (!products.has(id)) {
        const p = await ctx.db.get(id);
        products.set(id, p ? `${p.brand} ${p.name}` : "Product");
      }
      return products.get(id)!;
    };
    const row = async (u: Doc<"financedUnits">) => ({
      id: u._id,
      product: await productName(u.productId),
      owner: await nameOf(u.ownerUserId),
      shop: await nameOf(u.shopUserId),
      serialNo: u.serialNo ?? "",
      status: u.status,
      receivedAt: u.receivedAt ?? null,
      lastCountedAt: u.lastCountedAt ?? null,
      countDue: u.status === "in_stock" && (u.lastCountedAt ?? u.receivedAt ?? now) < now - COUNT_EVERY_DAYS * DAY,
      recallReadyAt: u.recallRequestedAt ? u.recallRequestedAt : null,
      photos: await unitPhotoList(ctx, u._id, 3)
    });
    const byStatus = async (status: Doc<"financedUnits">["status"]) =>
      await ctx.db.query("financedUnits").withIndex("by_tenant_status", (q) => q.eq("tenantId", args.tenantId).eq("status", status)).collect();
    const ordered = await byStatus("ordered");
    const toReceive = [];
    for (const u of ordered) {
      if (await purchasePaid(ctx, u.purchaseId)) toReceive.push(await row(u));
    }
    const settings = await loadSettings(ctx, args.tenantId);
    const recalls = await Promise.all((await byStatus("recall_requested")).map(async (u) => ({ ...(await row(u)), readyAt: (u.recallRequestedAt ?? now) + settings.recallNoticeHours * 3_600_000 })));
    const warehouses = (await ctx.db.query("warehouses").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).collect())
      .filter((w) => !w.ownerUserId && w.status === "active")
      .map((w) => ({ id: w._id, name: w.name, code: w.code }));
    return {
      currency: tenant.defaultCurrency,
      warehouses,
      toReceive,
      inStock: await Promise.all((await byStatus("in_stock")).map(row)),
      outForOrders: await Promise.all((await byStatus("dispatched")).map(row)),
      recalls
    };
  }
});

export const receiveUnit = mutation({
  args: {
    tenantId: v.id("tenants"),
    unitId: v.id("financedUnits"),
    serialNo: v.string(),
    warehouseId: v.id("warehouses"),
    storageId: v.id("_storage"),
    lat: v.optional(v.number()),
    lng: v.optional(v.number())
  },
  handler: async (ctx, args) => {
    const { profile } = await requireWarehouse(ctx, args.tenantId);
    const unit = await loadUnit(ctx, args.tenantId, args.unitId);
    if (unit.status !== "ordered") throw new ConvexError("This unit was already received.");
    if (!(await purchasePaid(ctx, unit.purchaseId))) throw new ConvexError("Receive units only after their purchase is paid.");
    const serialNo = args.serialNo.trim().toUpperCase().slice(0, 80);
    if (serialNo.length < 3) throw new ConvexError("Enter the unit's serial number.");
    const clash = await ctx.db.query("financedUnits").withIndex("by_tenant_serial", (q) => q.eq("tenantId", args.tenantId).eq("serialNo", serialNo)).first();
    if (clash) throw new ConvexError("Another unit already has this serial number.");
    const warehouse = await ctx.db.get(args.warehouseId);
    if (!warehouse || warehouse.tenantId !== args.tenantId || warehouse.ownerUserId || warehouse.status !== "active") {
      throw new ConvexError("Choose one of the company's own active warehouses.");
    }
    await addPhotoRow(ctx, unit, profile._id, { kind: "arrival", storageId: args.storageId, lat: args.lat, lng: args.lng });
    const now = Date.now();
    await ctx.db.patch(unit._id, { status: "in_stock", serialNo, warehouseId: args.warehouseId, receivedAt: now, lastCountedAt: now });
    await recordAudit(ctx, profile, { tenantId: args.tenantId, action: "stock_finance.unit_received", entityType: "financedUnits", entityId: unit._id, summary: `Unit ${serialNo} received into ${warehouse.name}.` });
    return { ok: true };
  }
});

/** A count or dispatch photo. A count photo also marks the unit counted. */
export const addUnitPhoto = mutation({
  args: {
    tenantId: v.id("tenants"),
    unitId: v.id("financedUnits"),
    kind: v.union(v.literal("count"), v.literal("dispatch")),
    storageId: v.id("_storage"),
    lat: v.optional(v.number()),
    lng: v.optional(v.number())
  },
  handler: async (ctx, args) => {
    const { profile } = await requireWarehouse(ctx, args.tenantId);
    const unit = await loadUnit(ctx, args.tenantId, args.unitId);
    if (args.kind === "count" && unit.status !== "in_stock" && unit.status !== "recall_requested") throw new ConvexError("Only units in the warehouse are counted.");
    if (args.kind === "dispatch" && unit.status !== "dispatched" && unit.status !== "delivered") throw new ConvexError("This unit has not been taken for an order.");
    await addPhotoRow(ctx, unit, profile._id, { kind: args.kind, storageId: args.storageId, lat: args.lat, lng: args.lng });
    if (args.kind === "count") await ctx.db.patch(unit._id, { lastCountedAt: Date.now() });
    return { ok: true };
  }
});

export const handOverRecall = mutation({
  args: { tenantId: v.id("tenants"), unitId: v.id("financedUnits"), storageId: v.id("_storage"), collectedBy: v.string() },
  handler: async (ctx, args) => {
    const { profile, tenant } = await requireWarehouse(ctx, args.tenantId);
    const unit = await loadUnit(ctx, args.tenantId, args.unitId);
    if (unit.status !== "recall_requested") throw new ConvexError("This unit has no recall waiting.");
    const settings = await loadSettings(ctx, args.tenantId);
    const readyAt = (unit.recallRequestedAt ?? 0) + settings.recallNoticeHours * 3_600_000;
    if (Date.now() < readyAt) throw new ConvexError(`The notice runs until ${new Date(readyAt).toLocaleString("en-UG", { timeZone: "Africa/Kampala" })}.`);
    const collectedBy = args.collectedBy.trim().slice(0, 120);
    if (!collectedBy) throw new ConvexError("Enter the name of the person collecting.");
    await addPhotoRow(ctx, unit, profile._id, { kind: "recall", storageId: args.storageId, note: `Collected by ${collectedBy}` });
    await ctx.db.patch(unit._id, { status: "recalled", closedAt: Date.now() });
    await recordAudit(ctx, profile, {
      tenantId: tenant._id, action: "stock_finance.unit_recalled", entityType: "financedUnits", entityId: unit._id,
      summary: `Unit ${unit.serialNo ?? ""} handed to ${collectedBy} for its owner.`
    });
    return { ok: true };
  }
});

/** Damage in Solar Switch's care: the owner is credited the purchase price. */
export const recordDamage = mutation({
  args: { tenantId: v.id("tenants"), unitId: v.id("financedUnits"), storageId: v.id("_storage"), note: v.string() },
  handler: async (ctx, args) => {
    const { profile, tenant } = await requireWarehouse(ctx, args.tenantId);
    const unit = await loadUnit(ctx, args.tenantId, args.unitId);
    if (unit.status !== "in_stock" && unit.status !== "recall_requested") throw new ConvexError("Only a unit in the warehouse can be recorded as damaged here.");
    const note = args.note.trim().slice(0, 300);
    if (!note) throw new ConvexError("Describe the damage.");
    await addPhotoRow(ctx, unit, profile._id, { kind: "damage", storageId: args.storageId, note });
    await ctx.db.patch(unit._id, { status: "damaged", closedAt: Date.now() });
    await creditWallet(ctx, tenant, unit.ownerUserId, { cashback: unit.unitPriceMinor }, { kind: "damage_credit", refTable: "financedUnits", refId: unit._id, note: `Damaged unit ${unit.serialNo ?? ""}`.trim() });
    await recordAudit(ctx, profile, {
      tenantId: tenant._id, action: "stock_finance.unit_damaged", entityType: "financedUnits", entityId: unit._id,
      summary: `Unit ${unit.serialNo ?? ""} damaged: ${note}. Owner credited ${formatMinorUnits(unit.unitPriceMinor, unit.currency)}.`
    });
    return { ok: true };
  }
});

