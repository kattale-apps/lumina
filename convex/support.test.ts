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

/** An open shop with a Deye and a Lumina panel; deye@ runs Deye with technician tech@; a customer ordered both. */
async function setup() {
  const t = convexTest(schema, modules);
  const owner = await registerUser(t, "owner@acme.ug");
  const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug" });
  const asOwner = t.withIdentity({ subject: owner.subject });
  await asOwner.mutation(api.estimator.updateEstimatorSettings, {
    tenantId, enabled: true, tariffPerKwh: 800, whatsappNumber: "0700 111111", supportWhatsappNumber: "0700 999999"
  });
  await asOwner.mutation(api.catalogue.loadStandardCategories, { tenantId });
  const panel = (await asOwner.query(api.catalogue.listCategories, { tenantId })).categories.find((c) => c.key === "pv_panel")!.id;
  const make = async (sku: string, brand: string) => {
    const { productId } = await asOwner.mutation(api.products.createProduct, {
      tenantId, categoryId: panel, name: `Panel ${sku}`, brand, model: sku, sku, warrantyMonths: 120,
      specValues: { rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2 }
    });
    await asOwner.mutation(api.stock.setSellingPrice, { productId, price: 300_000 });
    return productId;
  };
  const deye = await make("DEYE-1", "Deye");
  const lumina = await make("LUM-1", "Lumina");

  const people: Record<string, { subject: string; profileId: Id<"userProfiles"> }> = {};
  for (const email of ["deye@acme.ug", "tech@acme.ug", "mgr@acme.ug", "buyer@mail.com", "other@mail.com"]) people[email] = await registerUser(t, email);
  const as = (email: string) => t.withIdentity({ subject: people[email].subject });
  await asOwner.mutation(api.staff.grantAccess, { tenantId, email: "deye@acme.ug", role: "brand_manager" });
  await asOwner.mutation(api.staff.grantAccess, { tenantId, email: "mgr@acme.ug", role: "sales_manager" });
  const bmRow = (await asOwner.query(api.staff.listStaff, { tenantId })).find((s) => s.email === "deye@acme.ug")!;
  await asOwner.mutation(api.staff.setBrands, { membershipId: bmRow.membershipId, brands: ["deye"] });
  const bm = as("deye@acme.ug");
  await asOwner.mutation(api.staff.grantAccess, { tenantId, email: "tech@acme.ug", role: "technician", managerUserId: people["deye@acme.ug"].profileId });

  const buyer = as("buyer@mail.com");
  await buyer.mutation(api.shop.registerCustomer, { name: "Buyer", phone: "+256 700 000000" });
  const { orderId } = await buyer.mutation(api.shop.placeOrder, {
    items: [{ productId: deye, quantity: 2 }, { productId: lumina, quantity: 1 }], deliveryLocation: "Jinja"
  });
  return { t, tenantId, asOwner, as, people, bm, buyer, deye, lumina, orderId: orderId! };
}

describe("brand support and customers' product problems", () => {
  test("a brand manager lists technician numbers; they take turns; other brands go to customer care", async () => {
    const c = await setup();
    const support = await c.bm.query(api.support.getSupport, { tenantId: c.tenantId });
    expect(support).toMatchObject({ brands: ["deye"], numbers: [], team: [{ name: "tech" }] });
    await c.bm.mutation(api.support.setSupport, {
      tenantId: c.tenantId,
      technicians: [{ name: "", number: "0772 000001", userId: c.people["tech@acme.ug"].profileId }, { name: "Field tech", number: "+256 772 000002" }]
    });
    // A brand manager's numbers wait for the super admin before customers' problems reach them.
    expect((await c.bm.query(api.support.getSupport, { tenantId: c.tenantId })).numbers.map((n) => [n.name, n.number, n.active])).toEqual([
      ["tech", "256772000001", false], ["Field tech", "256772000002", false]
    ]);
    const report = (productId: Id<"products">) => c.buyer.mutation(api.support.reportIssue, { orderId: c.orderId, productId, description: "Not charging" });
    expect((await report(c.deye)).whatsapp).toBe("256700999999");
    const itemSupport = async () => (await c.buyer.query(api.shop.myOrders, {}))[0].items.map((i) => [i.brand, i.support]);
    expect(await itemSupport()).toEqual([["Deye", "care"], ["Lumina", "care"]]);
    expect(await c.asOwner.query(api.support.supportOverview, { tenantId: c.tenantId })).toEqual([
      expect.objectContaining({ name: "deye", brands: ["deye"], waiting: 2 })
    ]);
    // Only the super admin activates.
    const bmId = c.people["deye@acme.ug"].profileId;
    await expect(c.bm.mutation(api.support.setNumberActive, { tenantId: c.tenantId, ownerUserId: bmId, number: "0772 000001", active: true })).rejects.toThrow(/role/);
    for (const number of ["0772 000001", "0772 000002"]) {
      await c.asOwner.mutation(api.support.setNumberActive, { tenantId: c.tenantId, ownerUserId: bmId, number, active: true });
    }
    expect(await itemSupport()).toEqual([["Deye", "technician"], ["Lumina", "care"]]);

    const first = await report(c.deye);
    expect(first).toMatchObject({ whatsapp: "256772000001", sentToName: "tech" });
    expect(first.text).toContain("Panel DEYE-1 (Deye DEYE-1)");
    expect(first.text).toContain("Warranty: 120 months");
    expect(first.text).toContain("Problem: Not charging");
    expect((await report(c.deye)).whatsapp).toBe("256772000002");
    expect((await report(c.deye)).whatsapp).toBe("256772000001");
    // The brand manager changes one number: the new one waits; the unchanged one stays active.
    await c.bm.mutation(api.support.setSupport, {
      tenantId: c.tenantId,
      technicians: [{ name: "tech", number: "0772 000001", userId: c.people["tech@acme.ug"].profileId }, { name: "Field tech", number: "0772 000009" }]
    });
    expect((await c.bm.query(api.support.getSupport, { tenantId: c.tenantId })).numbers.map((n) => n.active)).toEqual([true, false]);
    expect((await report(c.deye)).whatsapp).toBe("256772000001");
    expect((await report(c.deye)).whatsapp).toBe("256772000001");
    // Numbers the super admin enters are active at once, unless they untick them.
    await c.asOwner.mutation(api.support.setSupport, {
      tenantId: c.tenantId, ownerUserId: bmId,
      technicians: [{ name: "HQ", number: "0772 000005" }, { name: "Spare", number: "0772 000006", active: false }]
    });
    expect((await c.asOwner.query(api.support.getSupport, { tenantId: c.tenantId, ownerUserId: bmId })).numbers.map((n) => [n.name, n.active])).toEqual([
      ["HQ", true], ["Spare", false]
    ]);
    expect((await report(c.deye)).whatsapp).toBe("256772000005");
    // Lumina has no brand team with technicians: customer care.
    expect(await report(c.lumina)).toMatchObject({ whatsapp: "256700999999", sentToName: "Acme Solar customer care" });
  });

  test("only the customer's own ordered products, and numbers are checked", async () => {
    const c = await setup();
    const other = c.as("other@mail.com");
    await expect(other.mutation(api.support.reportIssue, { orderId: c.orderId, productId: c.deye, description: "x" })).rejects.toThrow(/Only customers with an account/);
    await other.mutation(api.shop.registerCustomer, { name: "Other", phone: "+256 700 000009" });
    await expect(other.mutation(api.support.reportIssue, { orderId: c.orderId, productId: c.deye, description: "x" })).rejects.toThrow(/Order not found/);
    const { productId: notOrdered } = await c.asOwner.mutation(api.products.createProduct, {
      tenantId: c.tenantId, categoryId: (await c.asOwner.query(api.catalogue.listCategories, { tenantId: c.tenantId })).categories.find((x) => x.key === "pv_panel")!.id,
      name: "Other", brand: "Deye", model: "D9", sku: "DEYE-9", specValues: { rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2 }
    });
    await expect(c.buyer.mutation(api.support.reportIssue, { orderId: c.orderId, productId: notOrdered, description: "x" })).rejects.toThrow(/not in this order/);
    await expect(c.buyer.mutation(api.support.reportIssue, { orderId: c.orderId, productId: c.deye, description: "  " })).rejects.toThrow();

    await expect(c.bm.mutation(api.support.setSupport, { tenantId: c.tenantId, technicians: [{ name: "x", number: "123" }] })).rejects.toThrow(/valid phone/);
    await expect(c.bm.mutation(api.support.setSupport, {
      tenantId: c.tenantId, technicians: [{ name: "Mgr", number: "0772 000003", userId: c.people["mgr@acme.ug"].profileId }]
    })).rejects.toThrow(/technician in this team/);
    await expect(c.bm.mutation(api.support.setSupport, { tenantId: c.tenantId, ownerUserId: c.people["mgr@acme.ug"].profileId, technicians: [] })).rejects.toThrow(/your own team/);
    await expect(c.as("tech@acme.ug").mutation(api.support.setSupport, { tenantId: c.tenantId, technicians: [] })).rejects.toThrow(/role/);
    // The super admin can set any brand manager's numbers.
    expect(await c.asOwner.mutation(api.support.setSupport, {
      tenantId: c.tenantId, ownerUserId: c.people["deye@acme.ug"].profileId, technicians: [{ name: "HQ", number: "0772 000004" }]
    })).toEqual({ count: 1, waiting: 0 });
  });

  test("each team sees and updates its own brands' problems; the customer sees where they stand", async () => {
    const c = await setup();
    await c.buyer.mutation(api.support.reportIssue, { orderId: c.orderId, productId: c.deye, description: "Hot spots" });
    await c.buyer.mutation(api.support.reportIssue, { orderId: c.orderId, productId: c.lumina, description: "Cracked" });
    const brands = async (who: typeof c.bm) => (await who.query(api.support.listIssues, { tenantId: c.tenantId })).map((i) => i.brand);
    expect(await brands(c.bm)).toEqual(["Deye"]);
    expect(await brands(c.as("tech@acme.ug"))).toEqual(["Deye"]);
    expect(await brands(c.as("mgr@acme.ug"))).toEqual(["Lumina"]);
    expect((await brands(c.asOwner)).sort()).toEqual(["Deye", "Lumina"]);
    await expect(c.buyer.query(api.support.listIssues, { tenantId: c.tenantId })).rejects.toThrow();

    const [deyeIssue] = await c.bm.query(api.support.listIssues, { tenantId: c.tenantId });
    expect(deyeIssue.customer).toEqual({ name: "Buyer", phone: "+256 700 000000" });
    const lumIssue = (await c.asOwner.query(api.support.listIssues, { tenantId: c.tenantId })).find((i) => i.brand === "Lumina")!;
    await expect(c.bm.mutation(api.support.setIssueStatus, { tenantId: c.tenantId, issueId: lumIssue.id, status: "resolved" })).rejects.toThrow(/not found/);
    await c.as("tech@acme.ug").mutation(api.support.setIssueStatus, { tenantId: c.tenantId, issueId: deyeIssue.id, status: "in_progress", note: "Visiting Tuesday" });

    const mine = await c.buyer.query(api.support.myIssues, {});
    expect(mine.map((i) => [i.brand, i.status, i.staffNote])).toEqual([
      ["Lumina", "open", null],
      ["Deye", "in_progress", "Visiting Tuesday"]
    ]);
  });
});
