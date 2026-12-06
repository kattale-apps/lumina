/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
type T = ReturnType<typeof convexTest>;

async function registerUser(t: T, email: string) {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email });
    const profileId = await ctx.db.insert("userProfiles", {
      authSubject: userId, email, displayName: email.split("@")[0], status: "active",
      createdAt: Date.now(), updatedAt: Date.now()
    });
    return { subject: `${userId}|test-session`, profileId };
  });
}

/** A certificate numbered the old way, as the test certificates printed before referral codes were. */
async function certify(t: T, tenantId: Id<"tenants">, userId: Id<"userProfiles">) {
  return await t.run(async (ctx) => {
    const holder = await ctx.db.get(userId);
    return await ctx.db.insert("academyCertificates", {
      tenantId, userId, number: `SSA-2026-${String(userId).slice(-4)}`, holderName: holder!.displayName, companyName: "Acme Solar",
      modules: [], issuedAt: Date.now(), verifyCode: "ABCDEFGHJKMN"
    });
  });
}

async function setup() {
  const t = convexTest(schema, modules);
  const owner = await registerUser(t, "owner@acme.ug");
  const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, {
    companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug"
  });
  const asOwner = t.withIdentity({ subject: owner.subject });
  await asOwner.mutation(api.estimator.updateEstimatorSettings, { tenantId, enabled: true, tariffPerKwh: 800 });
  await asOwner.mutation(api.catalogue.loadStandardCategories, { tenantId });
  const cats = (await asOwner.query(api.catalogue.listCategories, { tenantId })).categories;
  const { productId } = await asOwner.mutation(api.products.createProduct, {
    tenantId, categoryId: cats.find((c) => c.key === "pv_panel")!.id, name: "Panel", brand: "B", model: "M1", sku: "P-1",
    specValues: { rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2, voc_temp_coeff: -0.27, max_system_voltage: 1500 }
  });
  await asOwner.mutation(api.products.setCost, { productId, currency: "UGX", amount: 100_000 });
  await asOwner.mutation(api.margins.setMarginRule, { tenantId, scope: "default", marginPercent: 25, floorMarginPercent: 10 });
  const agent = await registerUser(t, "agent@acme.ug");
  await t.mutation(internal.admin.grantMembership, { tenantSlug: "acme", email: "agent@acme.ug", role: "sales_agent" });
  return { t, tenantId, asOwner, owner, productId, agent, asAgent: t.withIdentity({ subject: agent.subject }) };
}

async function customer(t: T, email: string, ref?: string) {
  const user = await registerUser(t, email);
  const as = t.withIdentity({ subject: user.subject });
  await as.mutation(api.shop.registerCustomer, { name: email.split("@")[0], phone: "+256 700 000111", ref });
  return { ...user, as };
}

async function orderAndConfirm(s: Awaited<ReturnType<typeof setup>>, as: ReturnType<T["withIdentity"]>, quantity: number) {
  const { orderId } = await as.mutation(api.shop.placeOrder, { items: [{ productId: s.productId, quantity }], deliveryLocation: "Jinja" });
  await s.asOwner.mutation(api.shop.setOrderStatus, { tenantId: s.tenantId, orderId: orderId!, status: "confirmed" });
  return orderId!;
}

describe("referral links", () => {
  test("the code is the certificate number; an old-style number is replaced", async () => {
    const { t, tenantId, asAgent, agent } = await setup();
    await expect(asAgent.mutation(api.referrals.staffLink, { tenantId })).rejects.toThrow(/certificate/);
    const certificateId = await certify(t, tenantId, agent.profileId);
    const { code } = await asAgent.mutation(api.referrals.staffLink, { tenantId });
    // "agent" → A, then three digits; the certificate now carries the same number.
    expect(code).toMatch(/^A[1-9]\d{2}$/);
    expect((await t.run((ctx) => ctx.db.get(certificateId)))!.number).toBe(code);
    // Asking again gives the same code.
    expect((await asAgent.mutation(api.referrals.staffLink, { tenantId })).code).toBe(code);
    expect(await t.query(api.referrals.lookup, { code: ` ${code.toLowerCase()} ` })).toEqual({ code });
    expect(await t.query(api.referrals.lookup, { code: "A000" })).toBeNull();
  });

  test("the one-off renumbering gives every old certificate a code, once", async () => {
    const { t, tenantId, agent, owner } = await setup();
    const a = await certify(t, tenantId, agent.profileId);
    await certify(t, tenantId, owner.profileId);
    const first = await t.mutation(internal.referrals.renumberCertificates, {});
    expect(first.changed).toHaveLength(2);
    const number = (await t.run((ctx) => ctx.db.get(a)))!.number;
    expect(number).toMatch(/^A\d{3}$/);
    expect(await t.query(api.referrals.lookup, { code: number })).toEqual({ code: number });
    expect((await t.mutation(internal.referrals.renumberCertificates, {})).changed).toEqual([]);
  });

  test("a customer joining through a link is the referrer's for life; the first link wins", async () => {
    const s = await setup();
    const { t, tenantId, asAgent, agent, asOwner, owner } = s;
    await certify(t, tenantId, agent.profileId);
    const { code } = await asAgent.mutation(api.referrals.staffLink, { tenantId });
    const buyer = await customer(t, "buyer@mail.com", code);
    // Registering again with someone else's link changes nothing.
    await certify(t, tenantId, owner.profileId);
    const other = await asOwner.mutation(api.referrals.staffLink, { tenantId });
    await buyer.as.mutation(api.shop.registerCustomer, { name: "Buyer", phone: "+256 700 000111", ref: other.code });
    // A bad code is ignored, not an error.
    await customer(t, "nobody@mail.com", "ZZZZ");
    const overview = await asOwner.query(api.referrals.adminOverview, { tenantId });
    expect(overview.referrals.map((r) => [r.name, r.referrerName])).toEqual([["buyer", "agent"]]);

    // Staff signing up as a customer through a link are not referred; nor is anyone through their own link.
    const staffer = await registerUser(t, "tech@acme.ug");
    await t.mutation(internal.admin.grantMembership, { tenantSlug: "acme", email: "tech@acme.ug", role: "technician" });
    await t.withIdentity({ subject: staffer.subject }).mutation(api.shop.registerCustomer, { name: "Tech", phone: "+256 700 000222", ref: code });
    await asAgent.mutation(api.shop.registerCustomer, { name: "Agent", phone: "+256 700 000333", ref: code });
    expect((await asOwner.query(api.referrals.adminOverview, { tenantId })).referrals).toHaveLength(1);
  });

  test("codes made before the change (six digits, older fields) keep working and crediting their staff member", async () => {
    const { t, tenantId, asAgent, agent, asOwner } = await setup();
    const certificateId = await certify(t, tenantId, agent.profileId);
    // As the first version stored them: the agent's code, and a customer's copy of it.
    const other = await registerUser(t, "early@mail.com");
    await t.run(async (ctx) => {
      await ctx.db.patch(certificateId, { number: "A482913" });
      await ctx.db.insert("referralCodes", {
        tenantId, code: "A482913", ownerUserId: agent.profileId, creditUserId: agent.profileId, kind: "staff", status: "active", createdAt: Date.now()
      });
      await ctx.db.insert("referralCodes", {
        tenantId, code: "E120456", ownerUserId: other.profileId, creditUserId: agent.profileId, kind: "customer", status: "active", createdAt: Date.now()
      });
    });
    // The agent keeps their six-digit code: their certificate is not renumbered.
    expect(await asAgent.mutation(api.referrals.staffLink, { tenantId })).toEqual({ code: "A482913" });
    expect((await t.run((ctx) => ctx.db.get(certificateId)))!.number).toBe("A482913");
    expect(await t.query(api.referrals.lookup, { code: "a482913" })).toEqual({ code: "A482913" });
    // Both links credit the agent.
    await customer(t, "one@mail.com", "A482913");
    const two = await customer(t, "two@mail.com", "E120456");
    expect((await asOwner.query(api.referrals.adminOverview, { tenantId })).referrals.map((r) => [r.name, r.referrerName]))
      .toEqual([["two", "agent"], ["one", "agent"]]);
    // A customer shares the agent's own code, never the old copy.
    expect(await two.as.query(api.referrals.customerShare, {})).toEqual({ code: "A482913" });
  });

  test("a suspended member of staff's link keeps working, and they keep earning", async () => {
    const s = await setup();
    const { t, tenantId, asAgent, agent, asOwner } = s;
    await certify(t, tenantId, agent.profileId);
    const { code } = await asAgent.mutation(api.referrals.staffLink, { tenantId });
    await asOwner.mutation(api.referrals.setRate, { tenantId, referralBps: 500 });
    await t.run(async (ctx) => {
      const m = await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", agent.profileId)).unique();
      await ctx.db.patch(m!._id, { status: "suspended" });
      await ctx.db.patch(agent.profileId, { status: "disabled" });
    });
    expect(await t.query(api.referrals.lookup, { code })).toEqual({ code });
    const late = await customer(t, "late@mail.com", code);
    expect(await late.as.query(api.referrals.customerShare, {})).toEqual({ code });
    await orderAndConfirm(s, late.as, 1);
    const overview = await asOwner.query(api.referrals.adminOverview, { tenantId });
    expect(overview.referrals.map((r) => [r.name, r.referrerName])).toEqual([["late", "agent"]]);
    // 5% of 125,000, owed to the suspended agent for the super admin to pay.
    expect(overview.commissions.map((c) => [c.referrerName, c.amountMinor, c.status])).toEqual([["agent", 6_250, "accrued"]]);
  });

  test("a referred customer shares the same link: only staff have codes, and the agent earns", async () => {
    const s = await setup();
    const { t, tenantId, asAgent, agent, asOwner } = s;
    await certify(t, tenantId, agent.profileId);
    const { code } = await asAgent.mutation(api.referrals.staffLink, { tenantId });
    // Someone who was not referred has nothing to share.
    const plain = await customer(t, "plain@mail.com");
    expect(await plain.as.query(api.referrals.customerShare, {})).toBeNull();

    // A referred customer gets their referrer's own link, nothing else: no code of their own,
    // no name, no count.
    const buyer = await customer(t, "buyer@mail.com", code);
    expect(await buyer.as.query(api.referrals.customerShare, {})).toEqual({ code });
    const friend = await customer(t, "friend@mail.com", code);
    expect((await asOwner.query(api.referrals.adminOverview, { tenantId })).referrals.map((r) => [r.name, r.referrerName]))
      .toEqual([["friend", "agent"], ["buyer", "agent"]]);
    expect(await t.run((ctx) => ctx.db.query("referralCodes").collect())).toHaveLength(1);

    // Only the agent earns from the friend's order, not the customer who shared the link.
    await asOwner.mutation(api.referrals.setRate, { tenantId, referralBps: 500 });
    await orderAndConfirm(s, friend.as, 2);
    const mine = await asAgent.query(api.referrals.staffOverview, { tenantId });
    expect(mine.commissions.map((c) => [c.customerName, c.amountMinor])).toEqual([["friend", 12_500]]);
    expect(mine.people.find((p) => p.name === "friend")).toMatchObject({ orders: 1 });
    // The referrer sees names, never contact details.
    expect(JSON.stringify(mine)).not.toMatch(/\+256|@mail/);
  });
});

describe("referral commission", () => {
  test("each confirmed order earns the rate on its shop-price total; cancelling reverses it", async () => {
    const s = await setup();
    const { t, tenantId, asAgent, agent, asOwner } = s;
    await certify(t, tenantId, agent.profileId);
    const { code } = await asAgent.mutation(api.referrals.staffLink, { tenantId });
    const buyer = await customer(t, "buyer@mail.com", code);

    // No rate set: nothing accrues.
    await orderAndConfirm(s, buyer.as, 1);
    expect((await asOwner.query(api.referrals.adminOverview, { tenantId })).commissions).toHaveLength(0);

    // Only the super admin sets the rate, within 0–50%.
    await expect(asAgent.mutation(api.referrals.setRate, { tenantId, referralBps: 500 })).rejects.toThrow();
    await expect(asOwner.mutation(api.referrals.setRate, { tenantId, referralBps: 6000 })).rejects.toThrow(/50%/);
    await asOwner.mutation(api.referrals.setRate, { tenantId, referralBps: 500 });

    // 5% of 3 × 125,000 shop price.
    const first = await orderAndConfirm(s, buyer.as, 3);
    let rows = (await asOwner.query(api.referrals.adminOverview, { tenantId })).commissions;
    expect(rows.map((r) => [r.baseMinor, r.rateBps, r.amountMinor, r.status])).toEqual([[375_000, 500, 18_750, "accrued"]]);

    // Confirming twice earns once. A rate change applies only to later orders.
    await asOwner.mutation(api.shop.setOrderStatus, { tenantId, orderId: first, status: "confirmed" });
    await asOwner.mutation(api.referrals.setRate, { tenantId, referralBps: 1000 });
    await orderAndConfirm(s, buyer.as, 1);
    rows = (await asOwner.query(api.referrals.adminOverview, { tenantId })).commissions;
    expect(rows.map((r) => r.amountMinor)).toEqual([12_500, 18_750]);

    // Cancelling the order cancels the unpaid commission; confirming it again restores it.
    await asOwner.mutation(api.shop.setOrderStatus, { tenantId, orderId: first, status: "cancelled" });
    rows = (await asOwner.query(api.referrals.adminOverview, { tenantId })).commissions;
    expect(rows.find((r) => r.amountMinor === 18_750)).toMatchObject({ status: "cancelled", cancelReason: "Order cancelled." });
    await asOwner.mutation(api.shop.setOrderStatus, { tenantId, orderId: first, status: "confirmed" });
    rows = (await asOwner.query(api.referrals.adminOverview, { tenantId })).commissions;
    expect(rows.find((r) => r.amountMinor === 18_750)).toMatchObject({ status: "accrued", cancelReason: null });
  });

  test("the super admin approves and pays; a paid commission on a cancelled order is flagged", async () => {
    const s = await setup();
    const { t, tenantId, asAgent, agent, asOwner, owner } = s;
    await certify(t, tenantId, agent.profileId);
    const { code } = await asAgent.mutation(api.referrals.staffLink, { tenantId });
    const buyer = await customer(t, "buyer@mail.com", code);
    await asOwner.mutation(api.referrals.setRate, { tenantId, referralBps: 500 });
    const orderId = await orderAndConfirm(s, buyer.as, 1);
    const id = (await asOwner.query(api.referrals.adminOverview, { tenantId })).commissions[0].id;

    // The agent cannot approve their own; only the super admin sees and decides.
    await expect(asAgent.mutation(api.referrals.decide, { commissionId: id, action: "approve" })).rejects.toThrow();
    await expect(asAgent.query(api.referrals.adminOverview, { tenantId })).rejects.toThrow();
    await expect(asOwner.mutation(api.referrals.decide, { commissionId: id, action: "pay", paymentReference: "MM-1" })).rejects.toThrow(/Approve/);
    await asOwner.mutation(api.referrals.decide, { commissionId: id, action: "approve" });
    await asOwner.mutation(api.referrals.decide, { commissionId: id, action: "pay", paymentReference: "MM-1" });
    expect((await asAgent.query(api.referrals.staffOverview, { tenantId })).commissions[0]).toMatchObject({ status: "paid", paymentReference: "MM-1" });

    await asOwner.mutation(api.shop.setOrderStatus, { tenantId, orderId, status: "cancelled" });
    expect((await asOwner.query(api.referrals.adminOverview, { tenantId })).commissions[0]).toMatchObject({ status: "paid", paidOnCancelledOrder: true });

    // The super admin cannot decide on a commission of their own.
    await certify(t, tenantId, owner.profileId);
    const own = await asOwner.mutation(api.referrals.staffLink, { tenantId });
    const theirs = await customer(t, "owners@mail.com", own.code);
    await orderAndConfirm(s, theirs.as, 1);
    const ownRow = (await asOwner.query(api.referrals.adminOverview, { tenantId })).commissions.find((c) => c.referrerName === "owner")!;
    expect(ownRow.canDecide).toBe(false);
    await expect(asOwner.mutation(api.referrals.decide, { commissionId: ownRow.id, action: "approve" })).rejects.toThrow(/your own/);
  });

  test("guest orders and orders staff place for a customer earn nothing", async () => {
    const s = await setup();
    const { t, tenantId, asAgent, agent, asOwner, productId } = s;
    await certify(t, tenantId, agent.profileId);
    await asAgent.mutation(api.referrals.staffLink, { tenantId });
    await asOwner.mutation(api.referrals.setRate, { tenantId, referralBps: 500 });
    const guest = await t.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 1 }], deliveryLocation: "Gulu", name: "Guest", phone: "+256 700 000999" });
    await asOwner.mutation(api.shop.setOrderStatus, { tenantId, orderId: guest.orderId!, status: "confirmed" });
    const forCustomer = await asAgent.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 1 }], deliveryLocation: "Gulu", name: "Walk-in", phone: "+256 700 000998" });
    await asOwner.mutation(api.shop.setOrderStatus, { tenantId, orderId: forCustomer.orderId!, status: "confirmed" });
    expect((await asOwner.query(api.referrals.adminOverview, { tenantId })).commissions).toHaveLength(0);
  });
});
