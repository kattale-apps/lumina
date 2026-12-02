/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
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
  const customer = await registerUser(t, "buyer@mail.com");
  return { t, tenantId, asOwner, productId, asCustomer: t.withIdentity({ subject: customer.subject }) };
}

describe("shop: the public storefront", () => {
  test("anyone sees products with list prices, specs and warranty; never cost or margin", async () => {
    const { t, asOwner, asCustomer, productId, tenantId } = await setup();
    // Decided 2026-12-01: the shop is the brands' public storefront, prices included.
    expect(await t.query(api.shop.shopAccess, {})).toMatchObject({ public: true });
    const cat = await t.query(api.shop.catalogue, {});
    expect(cat.products).toHaveLength(1);
    const details = await t.query(api.shop.catalogueDetails, { ids: [productId] });
    expect(details[0].priceMinor).toBe(125_000);
    expect((await asCustomer.query(api.shop.catalogueDetails, { ids: [productId] }))[0].priceMinor).toBe(125_000);

    await asOwner.mutation(api.products.updateProduct, {
      productId, name: "Panel", brand: "B", model: "M1", sku: "P-1", warrantyMonths: 300, description: "Mono PERC",
      specValues: { rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2, voc_temp_coeff: -0.27, max_system_voltage: 1500 }, status: "active"
    });
    const page = await t.query(api.shop.productPage, { productId });
    expect(page).toMatchObject({ name: "Panel", brand: "B", warrantyMonths: 300, description: "Mono PERC", priceMinor: 125_000 });
    expect(page!.specs).toContainEqual(expect.objectContaining({ value: "550", unit: expect.any(String) }));
    expect(JSON.stringify(cat) + JSON.stringify(details) + JSON.stringify(page)).not.toMatch(/cost|margin|floor/i);
    // Products taken off sale disappear from the storefront.
    await asOwner.mutation(api.stock.setProductAvailability, { productId, forSale: false });
    expect(await t.query(api.shop.productPage, { productId })).toBeNull();
    expect((await t.query(api.shop.catalogue, {})).products).toHaveLength(0);
    void tenantId;
  });

  test("the super admin chooses which brands the shop shows", async () => {
    const { t, asOwner, tenantId, productId } = await setup();
    const cats = (await asOwner.query(api.catalogue.listCategories, { tenantId })).categories;
    const { productId: deye } = await asOwner.mutation(api.products.createProduct, {
      tenantId, categoryId: cats.find((c) => c.key === "pv_panel")!.id, name: "Deye panel", brand: "Deye", model: "D1", sku: "D-1",
      specValues: { rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2, voc_temp_coeff: -0.27, max_system_voltage: 1500 }
    });
    await asOwner.mutation(api.stock.setSellingPrice, { productId: deye, price: 200_000 });
    // Every brand is shown until the super admin takes one out.
    expect((await t.query(api.shop.catalogue, {})).products.map((p) => p.brand).sort()).toEqual(["B", "Deye"]);

    // Taking "deye" out hides "Deye" too: the same brand whatever the spelling.
    await asOwner.mutation(api.shopBrands.setBrandInShop, { tenantId, brand: " deye ", shown: false });
    expect((await t.query(api.shop.catalogue, {})).products.map((p) => p.brand)).toEqual(["B"]);
    expect(await t.query(api.shop.productPage, { productId: deye })).toBeNull();
    expect(await t.query(api.shop.catalogueDetails, { ids: [deye, productId] })).toHaveLength(1);
    await expect(t.mutation(api.shop.placeOrder, {
      items: [{ productId: deye, quantity: 1 }], deliveryLocation: "Jinja", name: "Guest", phone: "+256 700 000222"
    })).rejects.toThrow(/no longer available/);
    expect((await asOwner.query(api.brandLogos.editableBrands, { tenantId })).map((b) => [b.name, b.inShop])).toEqual([["B", true], ["Deye", false]]);

    // Only the super admin decides, not a brand manager, even for their own brand.
    const bm = await registerUser(t, "bm@acme.ug");
    await asOwner.mutation(api.staff.grantAccess, { tenantId, email: "bm@acme.ug", role: "brand_manager" });
    const bmRow = (await asOwner.query(api.staff.listStaff, { tenantId })).find((s) => s.email === "bm@acme.ug")!;
    await asOwner.mutation(api.staff.setBrands, { membershipId: bmRow.membershipId, brands: ["deye"] });
    await expect(t.withIdentity({ subject: bm.subject }).mutation(api.shopBrands.setBrandInShop, { tenantId, brand: "Deye", shown: true })).rejects.toThrow();

    // Putting it back shows it again; repeating a choice changes nothing.
    expect(await asOwner.mutation(api.shopBrands.setBrandInShop, { tenantId, brand: "Deye", shown: true })).toEqual({ changed: true });
    expect(await asOwner.mutation(api.shopBrands.setBrandInShop, { tenantId, brand: "Deye", shown: true })).toEqual({ changed: false });
    expect((await t.query(api.shop.catalogue, {})).products).toHaveLength(2);
    expect(await t.query(api.shop.productPage, { productId: deye })).not.toBeNull();
  });

  test("guests and customers order; the server sets the price; staff see who placed it", async () => {
    const { t, asOwner, asCustomer, tenantId, productId } = await setup();
    await t.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 1 }], deliveryLocation: "Jinja", name: "Guest", phone: "+256 700 000222" });
    await asCustomer.mutation(api.shop.registerCustomer, { name: "Buyer", phone: "+256 700 000000" });
    await asCustomer.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 3 }], deliveryLocation: "Mbale" });
    await asOwner.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 2 }], deliveryLocation: "Gulu", name: "Walk-in", phone: "+256 700 000333" });

    const orders = await asOwner.query(api.shop.listOrders, { tenantId });
    expect(orders.map((o) => [o.deliveryLocation, o.originator.kind, o.totalMinor])).toEqual([
      ["Gulu", "staff", 250_000],
      ["Mbale", "customer", 375_000],
      ["Jinja", "guest", 125_000]
    ]);
    expect(orders[0].originator).toMatchObject({ staffName: "owner", name: "Walk-in", phone: "+256 700 000333" });
    expect(orders[1].originator).toMatchObject({ name: "Buyer", email: "buyer@mail.com" });
    // The customer sees their own order with its warranty.
    const mine = await asCustomer.query(api.shop.myOrders, {});
    expect(mine).toHaveLength(1);
    expect(mine[0].items[0]).toMatchObject({ name: "Panel", quantity: 3 });

    // Bots fill the hidden field; nothing is stored. Bad quantities are refused.
    expect(await asOwner.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 1 }], deliveryLocation: "x", website: "spam" })).toEqual({ orderId: null });
    await expect(asOwner.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 0 }], deliveryLocation: "x" })).rejects.toThrow();

    await asOwner.mutation(api.shop.setOrderStatus, { tenantId, orderId: orders[0].id, status: "confirmed" });
    expect((await asOwner.query(api.shop.listOrders, { tenantId }))[0].status).toBe("confirmed");
    // A customer is not staff.
    await expect(asCustomer.query(api.shop.listOrders, { tenantId })).rejects.toThrow();
  });

  test("a brand team sees only its own lines of an order, and claims it to coordinate", async () => {
    const { t, asOwner, tenantId, productId } = await setup();
    const cats = (await asOwner.query(api.catalogue.listCategories, { tenantId })).categories;
    const { productId: deye } = await asOwner.mutation(api.products.createProduct, {
      tenantId, categoryId: cats.find((c) => c.key === "pv_panel")!.id, name: "Deye panel", brand: "Deye", model: "D1", sku: "D-1",
      specValues: { rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2, voc_temp_coeff: -0.27, max_system_voltage: 1500 }
    });
    await asOwner.mutation(api.stock.setSellingPrice, { productId: deye, price: 200_000 });
    const bm = await registerUser(t, "bm@acme.ug");
    const agent = await registerUser(t, "agent@acme.ug");
    await asOwner.mutation(api.staff.grantAccess, { tenantId, email: "bm@acme.ug", role: "brand_manager" });
    const bmRow = (await asOwner.query(api.staff.listStaff, { tenantId })).find((s) => s.email === "bm@acme.ug")!;
    await asOwner.mutation(api.staff.setBrands, { membershipId: bmRow.membershipId, brands: ["deye"] });
    const asBm = t.withIdentity({ subject: bm.subject });
    const asAgent = t.withIdentity({ subject: agent.subject });
    await asOwner.mutation(api.staff.grantAccess, { tenantId, email: "agent@acme.ug", role: "sales_agent", managerUserId: bm.profileId });

    // One order for a whole system: a Deye panel with another brand's panel.
    await t.mutation(api.shop.placeOrder, {
      items: [{ productId, quantity: 1 }, { productId: deye, quantity: 4 }], deliveryLocation: "Jinja", name: "Guest", phone: "+256 700 000222"
    });
    const seen = await asAgent.query(api.shop.listOrders, { tenantId });
    expect(seen).toHaveLength(1);
    expect(seen[0].items.map((i) => i.sku)).toEqual(["D-1"]);
    expect(seen[0]).toMatchObject({ totalMinor: 800_000, otherItems: 1, claims: [] });
    expect((await asOwner.query(api.shop.listOrders, { tenantId }))[0].items).toHaveLength(2);

    await asAgent.mutation(api.shop.claimOrder, { tenantId, orderId: seen[0].id });
    const forBm = await asBm.query(api.shop.listOrders, { tenantId });
    expect(forBm[0].claims).toEqual([expect.objectContaining({ name: "agent", brands: ["deye"], isMe: false })]);
    expect((await asAgent.query(api.shop.listOrders, { tenantId }))[0].claimedByMe).toBe(true);
    await asAgent.mutation(api.shop.releaseOrder, { tenantId, orderId: seen[0].id });
    expect((await asBm.query(api.shop.listOrders, { tenantId }))[0].claims).toEqual([]);

    // An order without the team's brands is not theirs.
    await t.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 1 }], deliveryLocation: "Mbale", name: "Guest", phone: "+256 700 000222" });
    const other = (await asOwner.query(api.shop.listOrders, { tenantId }))[0];
    expect((await asAgent.query(api.shop.listOrders, { tenantId }))).toHaveLength(1);
    await expect(asAgent.mutation(api.shop.claimOrder, { tenantId, orderId: other.id })).rejects.toThrow(/none of your brands/);
    await expect(asAgent.mutation(api.shop.setOrderStatus, { tenantId, orderId: other.id, status: "cancelled" })).rejects.toThrow(/none of your brands/);
  });
});
