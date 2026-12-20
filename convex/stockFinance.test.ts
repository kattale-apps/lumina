/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { acceptInvites } from "./access";

const modules = import.meta.glob("./**/*.*s");
type T = ReturnType<typeof convexTest>;
const DAY = 86_400_000;

/** A signed-in account with a password login (email or phone), taking up any invitations. */
async function account(t: T, login: string, name?: string) {
  const { userId, profileId } = await t.run(async (ctx) => {
    const isEmail = login.includes("@");
    const userId = await ctx.db.insert("users", isEmail ? { email: login } : { phone: login });
    await ctx.db.insert("authAccounts", { userId, provider: "password", providerAccountId: login });
    const profileId = await ctx.db.insert("userProfiles", {
      authSubject: userId, email: isEmail ? login : undefined, phone: isEmail ? undefined : login,
      displayName: name ?? login.split("@")[0], status: "active", createdAt: Date.now(), updatedAt: Date.now()
    });
    await acceptInvites(ctx, (await ctx.db.get(profileId))!);
    return { userId, profileId };
  });
  return { profileId, as: t.withIdentity({ subject: `${userId}|s` }) };
}

async function setup() {
  const t = convexTest(schema, modules);
  const owner = await account(t, "owner@acme.ug");
  const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug" });
  const member = async (login: string, role: "reseller" | "technician" | "brand_manager") => {
    await owner.as.mutation(api.staff.grantAccess, { tenantId, email: login, role });
    return await account(t, login);
  };
  const brandManager = await member("bm@acme.ug", "brand_manager");
  const shop = await member("shop@acme.ug", "reseller");
  const agent = await member("agent@acme.ug", "technician");

  const { productId, warehouseId } = await t.run(async (ctx) => {
    const now = Date.now();
    const bm = await ctx.db.query("memberships").withIndex("by_user_tenant", (q) => q.eq("userId", brandManager.profileId).eq("tenantId", tenantId)).unique();
    await ctx.db.patch(bm!._id, { allowedBrands: ["volta"] });
    const categoryId = await ctx.db.insert("productCategories", { tenantId, key: "battery", name: "Batteries", status: "active", specFields: [], schemaVersion: 1, createdAt: now, createdBy: "test", updatedAt: now });
    const productId = await ctx.db.insert("products", {
      tenantId, categoryId, name: "200Ah lithium battery", brand: "VOLTA", model: "V200", sku: "V200", specValues: {}, specSchemaVersion: 1,
      status: "active", fixedPrice: { amountMinor: 2_400_000, currency: "UGX", setAt: now, setBy: "test" }, createdAt: now, createdBy: "test", updatedAt: now
    });
    // The brand manager's distribution price: 1,800,000. Source price at 5%: 1,890,000.
    await ctx.db.insert("supplierCosts", { tenantId, productId, supplierUserId: brandManager.profileId, currency: "UGX", amountMinor: 1_800_000, updatedAt: now, updatedBy: "test" });
    const warehouseId = await ctx.db.insert("warehouses", { tenantId, name: "Kampala main", code: "KLA-MAIN", status: "active", createdAt: now, createdBy: "test", updatedAt: now });
    return { productId, warehouseId };
  });

  await owner.as.mutation(api.stockFinanceAdmin.setShopEnabled, { tenantId, shopUserId: shop.profileId, enabled: true });
  const choices = await owner.as.query(api.stockFinanceAdmin.financeAgentChoices, { tenantId });
  await owner.as.mutation(api.stockFinanceAdmin.setFinanceAgent, { membershipId: choices.find((c) => c.email === "agent@acme.ug")!.membershipId, on: true });

  // The shop invites a friend by email, who then signs up with it.
  await shop.as.mutation(api.stockFinance.inviteFinancier, { tenantId, email: "friend@mail.com" });
  const friend = await account(t, "friend@mail.com", "Friend");
  return { t, tenantId, owner, shop, agent, friend, productId, warehouseId };
}

const photo = (t: T) => t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array([255, 216, 255, 224])], { type: "image/jpeg" })));

async function sourceOrderOf(t: T, purchaseRef: string) {
  return await t.run(async (ctx) => (await ctx.db.query("stockPurchases").collect()).find((p) => p.reference === purchaseRef)!.orderId);
}

/** A customer order for one unit, sold through the shop at its cost price of 2,150,000. */
async function customerOrder(t: T, tenantId: Id<"tenants">, productId: Id<"products">, shopUserId: Id<"userProfiles">) {
  return await t.run(async (ctx) => {
    const now = Date.now();
    return await ctx.db.insert("shopOrders", {
      tenantId, customerName: "A customer", customerPhone: "0700000000", deliveryLocation: "Jinja", currency: "UGX", status: "confirmed", number: "SO-T-1",
      items: [{ productId, name: "200Ah lithium battery", brand: "VOLTA", model: "V200", sku: "V200", quantity: 1, unitPriceMinor: 2_400_000,
        source: { supplierUserId: shopUserId, costMinor: 2_150_000, currency: "UGX", chosenAt: now, chosenBy: "test" }, handlerUserId: shopUserId, assignedAt: now }],
      totalMinor: 2_400_000, createdAt: now, updatedAt: now
    });
  });
}

describe("Stock Finance: the whole walkthrough", () => {
  test("agree, top up, buy, receive, sell oldest first, settle, withdraw with a code", async () => {
    const { t, tenantId, owner, shop, agent, friend, productId, warehouseId } = await setup();

    // 1. The friend starts on the standard 50/50 agreement and must accept it before buying.
    const before = await friend.as.query(api.stockFinance.myStock, { tenantId });
    expect(before.agreement).toMatchObject({ version: 1, acceptedAt: null });
    expect(before.agreement!.splitText).toMatch(/Financier 50% of the margin, shop 50%/);
    expect((await friend.as.query(api.stockFinance.buyable, { tenantId })).blocked).toMatch(/accept your agreement/);
    await friend.as.mutation(api.stockFinance.acceptAgreement, { tenantId, agreementId: before.agreement!.id });

    // 2. The product at the source price, beside the live app price; no sales yet, so cap 5.
    const offer = (await friend.as.query(api.stockFinance.buyable, { tenantId })).products[0];
    expect(offer).toMatchObject({ unitPriceMinor: 1_890_000, shopPriceMinor: 2_400_000, differenceMinor: 510_000, cap: 5, canBuy: 5, noSales: true });
    expect(offer.salesLine).toBe("No sales of this product through the app yet.");

    // 3. Top-ups, marked received by a finance agent.
    for (let i = 0; i < 2; i++) await friend.as.mutation(api.wallets.requestTopUp, { amountMinor: 10_000 });
    await expect(friend.as.mutation(api.wallets.requestTopUp, { amountMinor: 5_000 })).rejects.toThrow(/smallest top-up/);
    const desk = await agent.as.query(api.wallets.financeDesk, { tenantId });
    for (const tu of desk.topUps) await agent.as.mutation(api.wallets.markTopUpReceived, { topUpId: tu.id, providerReference: "MM-TEST" });
    expect((await friend.as.query(api.wallets.myWallet, {})).parts).toEqual({ saved: 20_000, cashback: 0, earnings: 0 });

    // 4. Buying: 6 is over the cap; 5 paid 100% at checkout (no option switched on: marked by an agent).
    await expect(friend.as.mutation(api.stockFinance.buy, { tenantId, productId, units: 6, pay: "checkout" })).rejects.toThrow(/at most 5/);
    await expect(friend.as.mutation(api.stockFinance.buy, { tenantId, productId, units: 1, pay: "wallet" })).rejects.toThrow(/not have enough/);
    const bought = await friend.as.mutation(api.stockFinance.buy, { tenantId, productId, units: 5, pay: "checkout" });
    expect(bought).toMatchObject({ totalMinor: 9_450_000, paidFromWallet: false, plan: null });
    expect((await owner.as.query(api.financedStock.warehouseDesk, { tenantId })).toReceive).toHaveLength(0);
    await agent.as.mutation(api.sourcing.setPaid, { tenantId, orderId: await sourceOrderOf(t, bought.reference), paid: true, reference: "MM-9450" });

    // 5. Warehouse staff receive each unit with its serial number and a photo.
    const toReceive = (await owner.as.query(api.financedStock.warehouseDesk, { tenantId })).toReceive;
    expect(toReceive).toHaveLength(5);
    for (const [n, u] of toReceive.entries()) {
      await owner.as.mutation(api.financedStock.receiveUnit, { tenantId, unitId: u.id, serialNo: `SN-${n + 1}`, warehouseId, storageId: await photo(t) });
      await t.run(async (ctx) => { await ctx.db.patch(u.id, { receivedAt: Date.now() + n }); });
    }
    await expect(owner.as.mutation(api.financedStock.receiveUnit, { tenantId, unitId: toReceive[0].id, serialNo: "SN-9", warehouseId, storageId: await photo(t) })).rejects.toThrow(/already received/);

    // 6. A customer order the shop supplies: ready takes the oldest unit, delivered starts the window.
    const orderId = await customerOrder(t, tenantId, productId, shop.profileId);
    await owner.as.mutation(api.shop.setItemProgress, { tenantId, orderId, productId, progress: "ready" });
    const out = await t.run((ctx) => ctx.db.query("financedUnits").withIndex("by_order", (q) => q.eq("orderId", orderId)).collect());
    expect(out.map((u) => [u.serialNo, u.status])).toEqual([["SN-1", "dispatched"]]);
    await owner.as.mutation(api.shop.setItemProgress, { tenantId, orderId, productId, progress: "delivered" });

    // 7. Not settled inside the return window; settled after it, by the agreed numbers.
    expect(await t.mutation(internal.financedStock.settleDue, { now: Date.now() + 3 * DAY })).toEqual({ settled: 0 });
    expect(await t.mutation(internal.financedStock.settleDue, { now: Date.now() + 8 * DAY })).toEqual({ settled: 1 });
    expect((await friend.as.query(api.wallets.myWallet, {})).parts).toEqual({ saved: 20_000, cashback: 1_890_000, earnings: 97_750 });
    expect((await shop.as.query(api.wallets.myWallet, {})).parts).toEqual({ saved: 0, cashback: 0, earnings: 97_750 });
    const settlement = await t.run(async (ctx) => (await ctx.db.query("unitSettlements").collect())[0]);
    expect(settlement).toMatchObject({ saleMinor: 2_150_000, serviceFeeMinor: 21_500, warehousingFeeMinor: 43_000, marginMinor: 195_500 });

    // 8. Withdrawal: leaves the wallet, an agent sends a code to the sign-in email, the owner confirms, the agent pays.
    await friend.as.mutation(api.wallets.requestWithdrawal, { amountMinor: 100_000, destination: "MTN 0772 123456" });
    expect((await friend.as.query(api.wallets.myWallet, {})).available).toBe(20_000 + 1_890_000 + 97_750 - 100_000);
    const [wd] = (await agent.as.query(api.wallets.financeDesk, { tenantId })).withdrawals;
    await expect(agent.as.mutation(api.wallets.markWithdrawalPaid, { withdrawalId: wd.id, paymentReference: "X" })).rejects.toThrow(/confirmed/);
    await agent.as.mutation(api.wallets.sendWithdrawalConfirmation, { withdrawalId: wd.id });
    const sent = await t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).filter((f) => f.name.includes("deliverCode")));
    const { code, to } = sent.at(-1)!.args[0] as { code: string; to: string };
    expect(to).toBe("friend@mail.com");
    expect(await friend.as.mutation(api.wallets.confirmWithdrawal, { withdrawalId: wd.id, code: "000000" === code ? "111111" : "000000" })).toEqual({ confirmed: false });
    expect(await friend.as.mutation(api.wallets.confirmWithdrawal, { withdrawalId: wd.id, code })).toEqual({ confirmed: true });
    await agent.as.mutation(api.wallets.markWithdrawalPaid, { withdrawalId: wd.id, paymentReference: "MTN-777" });
    expect((await friend.as.query(api.wallets.myWallet, {})).withdrawals[0]).toMatchObject({ status: "paid", paymentReference: "MTN-777" });

    // A rejected withdrawal puts the money back.
    await friend.as.mutation(api.wallets.requestWithdrawal, { amountMinor: 50_000, destination: "MTN 0772 123456" });
    const [wd2] = (await agent.as.query(api.wallets.financeDesk, { tenantId })).withdrawals;
    await agent.as.mutation(api.wallets.rejectWithdrawal, { withdrawalId: wd2.id, reason: "Name does not match" });
    expect((await friend.as.query(api.wallets.myWallet, {})).available).toBe(20_000 + 1_890_000 + 97_750 - 100_000);

    // 9. Paying from the wallet: one more unit, paid straight away.
    const fromWallet = await friend.as.mutation(api.stockFinance.buy, { tenantId, productId, units: 1, pay: "wallet" });
    expect(fromWallet.paidFromWallet).toBe(true);
    expect((await friend.as.query(api.wallets.myWallet, {})).parts.saved).toBe(0);

    // 10. Recall after the notice; damage in the warehouse credits the purchase price.
    const units = (await friend.as.query(api.stockFinance.myStock, { tenantId })).units.filter((u) => u.status === "in_stock");
    const [recallUnit, damagedUnit] = units;
    await friend.as.mutation(api.stockFinance.requestRecall, { tenantId, unitId: recallUnit.id });
    await expect(owner.as.mutation(api.financedStock.handOverRecall, { tenantId, unitId: recallUnit.id, storageId: await photo(t), collectedBy: "Friend" })).rejects.toThrow(/notice runs until/);
    await t.run(async (ctx) => { await ctx.db.patch(recallUnit.id, { recallRequestedAt: Date.now() - 49 * 3_600_000 }); });
    await owner.as.mutation(api.financedStock.handOverRecall, { tenantId, unitId: recallUnit.id, storageId: await photo(t), collectedBy: "Friend" });
    const cashbackBefore = (await friend.as.query(api.wallets.myWallet, {})).parts.cashback;
    await owner.as.mutation(api.financedStock.recordDamage, { tenantId, unitId: damagedUnit.id, storageId: await photo(t), note: "Casing cracked" });
    expect((await friend.as.query(api.wallets.myWallet, {})).parts.cashback).toBe(cashbackBefore + 1_890_000);

    // 11. The live price difference shows on the financier's units.
    expect((await friend.as.query(api.stockFinance.myStock, { tenantId })).units[0]).toMatchObject({ livePriceMinor: 2_400_000, differenceMinor: 510_000 });
  });

  test("cancelling the order releases the unit; a unit whose lowest price is above the sale is skipped", async () => {
    const { t, tenantId, owner, shop, friend, productId, warehouseId } = await setup();
    const a = (await friend.as.query(api.stockFinance.myStock, { tenantId })).agreement!;
    await friend.as.mutation(api.stockFinance.acceptAgreement, { tenantId, agreementId: a.id });
    const bought = await friend.as.mutation(api.stockFinance.buy, { tenantId, productId, units: 2, pay: "checkout", floorPriceMinor: 3_000_000 });
    await owner.as.mutation(api.sourcing.setPaid, { tenantId, orderId: await sourceOrderOf(t, bought.reference), paid: true, reference: "R" });
    const toReceive = (await owner.as.query(api.financedStock.warehouseDesk, { tenantId })).toReceive;
    for (const [n, u] of toReceive.entries()) await owner.as.mutation(api.financedStock.receiveUnit, { tenantId, unitId: u.id, serialNo: `F-${n}`, warehouseId, storageId: await photo(t) });

    // Both units ask at least 3,000,000; the sale pays 2,150,000: none is taken.
    const orderId = await customerOrder(t, tenantId, productId, shop.profileId);
    await owner.as.mutation(api.shop.setItemProgress, { tenantId, orderId, productId, progress: "ready" });
    expect(await t.run((ctx) => ctx.db.query("financedUnits").withIndex("by_order", (q) => q.eq("orderId", orderId)).collect())).toHaveLength(0);

    // Lower one unit's floor: it is taken; cancelling the order puts it back in stock.
    const [unit] = (await friend.as.query(api.stockFinance.myStock, { tenantId })).units;
    await friend.as.mutation(api.stockFinance.setFloorPrice, { tenantId, unitId: unit.id, floorPriceMinor: 2_000_000 });
    await owner.as.mutation(api.shop.setItemProgress, { tenantId, orderId, productId, progress: null });
    await owner.as.mutation(api.shop.setItemProgress, { tenantId, orderId, productId, progress: "ready" });
    expect((await t.run((ctx) => ctx.db.get(unit.id)))!.status).toBe("dispatched");
    await owner.as.mutation(api.shop.setOrderStatus, { tenantId, orderId, status: "cancelled" });
    const released = (await t.run((ctx) => ctx.db.get(unit.id)))!;
    expect([released.status, released.orderId]).toEqual(["in_stock", undefined]);
  });

  test("caps double after the paid-out units and the days at the level; limits and pauses", async () => {
    const { t, tenantId, shop, friend, productId } = await setup();
    const a = (await friend.as.query(api.stockFinance.myStock, { tenantId })).agreement!;
    await friend.as.mutation(api.stockFinance.acceptAgreement, { tenantId, agreementId: a.id });
    await friend.as.mutation(api.stockFinance.buy, { tenantId, productId, units: 1, pay: "checkout" });
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("financierCaps").collect())[0];
      await ctx.db.patch(row._id, { paidOutAtLevel: 5 });
    });
    expect(await t.mutation(internal.financedStock.reviewCaps, { now: Date.now() + 10 * DAY })).toEqual({ raised: 0 });
    expect(await t.mutation(internal.financedStock.reviewCaps, { now: Date.now() + 31 * DAY })).toEqual({ raised: 1 });
    // Cap 10 now, but the shop has no sales: the shop ceiling (the starting cap, 5) still holds.
    expect((await friend.as.query(api.stockFinance.buyable, { tenantId })).products[0]).toMatchObject({ level: 2, cap: 10, ceiling: 5, canBuy: 4 });

    await shop.as.mutation(api.stockFinance.setFinancierLimit, { tenantId, financierUserId: friend.profileId, productId, limit: 2 });
    expect((await friend.as.query(api.stockFinance.buyable, { tenantId })).products[0].canBuy).toBe(1);
    await shop.as.mutation(api.stockFinance.setFinancierPaused, { tenantId, financierUserId: friend.profileId, paused: true });
    expect((await friend.as.query(api.stockFinance.buyable, { tenantId })).blocked).toMatch(/paused/);
  });

  test("a changed agreement must be accepted again; the shop's invite limit holds", async () => {
    const { tenantId, owner, shop, friend } = await setup();
    await shop.as.mutation(api.stockFinance.saveAgreement, {
      tenantId, financierUserId: friend.profileId, split: { kind: "percent", financierBps: 6000 }, allowedProductIds: null,
      termsText: "Changed terms for this financier, version two."
    });
    const mine = await friend.as.query(api.stockFinance.myStock, { tenantId });
    expect(mine.agreement).toMatchObject({ version: 2, acceptedAt: null });
    expect(mine.agreement!.splitText).toMatch(/Financier 60%/);

    await owner.as.mutation(api.stockFinanceAdmin.setShopOverrides, { tenantId, shopUserId: shop.profileId, serviceFeeBps: null, warehousingFeeBps: null, inviteLimit: 2 });
    await shop.as.mutation(api.stockFinance.inviteFinancier, { tenantId, email: "second@mail.com" });
    await expect(shop.as.mutation(api.stockFinance.inviteFinancier, { tenantId, email: "third@mail.com" })).rejects.toThrow(/can have 2 financiers/);
  });

  test("financiers never reach staff functions; every account has a wallet; a shop that is off cannot buy", async () => {
    const { tenantId, owner, shop, friend } = await setup();
    await expect(friend.as.query(api.stock.stockOverview, { tenantId } as never)).rejects.toThrow(/role/);
    await expect(friend.as.query(api.catalogue.listCategories, { tenantId } as never)).rejects.toThrow(/role/);
    expect((await owner.as.query(api.wallets.myWallet, {})).available).toBe(0);

    await owner.as.mutation(api.stockFinanceAdmin.setShopEnabled, { tenantId, shopUserId: shop.profileId, enabled: false });
    expect((await friend.as.query(api.stockFinance.buyable, { tenantId })).blocked).toMatch(/switched off/);
    await expect(shop.as.query(api.stockFinance.shopHome, { tenantId })).rejects.toThrow("Not found.");
  });
});
