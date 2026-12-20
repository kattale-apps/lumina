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
    const cat = (await t.query(api.shop.catalogue, {}))!;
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
    expect((await t.query(api.shop.catalogue, {}))!.products).toHaveLength(0);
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
    expect((await t.query(api.shop.catalogue, {}))!.products.map((p) => p.brand).sort()).toEqual(["B", "Deye"]);

    // Taking "deye" out hides "Deye" too: the same brand whatever the spelling.
    await asOwner.mutation(api.shopBrands.setBrandInShop, { tenantId, brand: " deye ", shown: false });
    expect((await t.query(api.shop.catalogue, {}))!.products.map((p) => p.brand)).toEqual(["B"]);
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
    expect((await t.query(api.shop.catalogue, {}))!.products).toHaveLength(2);
    expect(await t.query(api.shop.productPage, { productId: deye })).not.toBeNull();
  });

  test("guests and customers order; the server sets the price; staff see who placed it", async () => {
    const { t, asOwner, asCustomer, tenantId, productId } = await setup();
    await t.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 1 }], deliveryLocation: "Jinja", name: "Guest", phone: "+256 700 000222" });
    await asCustomer.mutation(api.shop.registerCustomer, { name: "Buyer", phone: "+256 700 000000" });
    await asCustomer.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 3 }], deliveryLocation: "Mbale" });
    await asOwner.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 2 }], deliveryLocation: "Gulu", name: "Walk-in", phone: "+256 700 000333" });

    const { orders } = await asOwner.query(api.shop.listOrders, { tenantId });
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
    expect(await asOwner.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 1 }], deliveryLocation: "x", website: "spam" })).toEqual({ orderId: null, number: null });
    await expect(asOwner.mutation(api.shop.placeOrder, { items: [{ productId, quantity: 0 }], deliveryLocation: "x" })).rejects.toThrow();

    await asOwner.mutation(api.shop.setOrderStatus, { tenantId, orderId: orders[0].id, status: "confirmed" });
    expect((await asOwner.query(api.shop.listOrders, { tenantId })).orders[0].status).toBe("confirmed");
    // A customer is not staff.
    await expect(asCustomer.query(api.shop.listOrders, { tenantId })).rejects.toThrow();
  });

  test("suppliers give cost and stock; the super admin compares, then gives each item to someone", async () => {
    const { t, asOwner, tenantId, productId } = await setup();
    const cats = (await asOwner.query(api.catalogue.listCategories, { tenantId })).categories;
    const { productId: deye } = await asOwner.mutation(api.products.createProduct, {
      tenantId, categoryId: cats.find((c) => c.key === "pv_panel")!.id, name: "Deye panel", brand: "Deye", model: "D1", sku: "D-1",
      specValues: { rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2, voc_temp_coeff: -0.27, max_system_voltage: 1500 }
    });
    await asOwner.mutation(api.stock.setSellingPrice, { productId: deye, price: 200_000 });
    const person = async (email: string, role: "brand_manager" | "distributor" | "sales_agent", brands?: string[]) => {
      const user = await registerUser(t, email);
      await asOwner.mutation(api.staff.grantAccess, { tenantId, email, role });
      if (brands) {
        const row = (await asOwner.query(api.staff.listStaff, { tenantId })).find((s) => s.email === email)!;
        await asOwner.mutation(api.staff.setBrands, { membershipId: row.membershipId, brands });
      }
      return { ...user, as: t.withIdentity({ subject: user.subject }) };
    };
    const bm = await person("bm@acme.ug", "brand_manager", ["deye"]);
    const dist = await person("dist@acme.ug", "distributor", ["deye"]);
    const agent = await person("agent@acme.ug", "sales_agent");

    // Each supplier keeps their own locations, stock and cost price.
    const { locationId: shop } = await dist.as.mutation(api.suppliers.saveLocation, { tenantId, name: "Dist shop", kind: "shop", location: "Kampala Road", active: true });
    await dist.as.mutation(api.suppliers.setMyCost, { productId: deye, cost: 150_000 });
    await dist.as.mutation(api.suppliers.setMyStock, { productId: deye, locationId: shop, onHand: 10 });
    const { locationId: store } = await bm.as.mutation(api.suppliers.saveLocation, { tenantId, name: "Deye store", kind: "warehouse", location: "Jinja", active: true });
    await bm.as.mutation(api.suppliers.setMyCost, { productId: deye, cost: 140_000 });
    await bm.as.mutation(api.suppliers.setMyStock, { productId: deye, locationId: store, onHand: 2 });
    // Only for their own brands and locations, and never the shop price.
    await expect(dist.as.mutation(api.suppliers.setMyCost, { productId, cost: 1 })).rejects.toThrow(/not one of your brands/);
    await expect(dist.as.mutation(api.suppliers.setMyStock, { productId: deye, locationId: store, onHand: 5 })).rejects.toThrow(/not one of your locations/);
    await expect(dist.as.mutation(api.stock.setSellingPrice, { productId: deye, price: 1 })).rejects.toThrow(/role/);
    await expect(dist.as.query(api.suppliers.supplyOverview, { tenantId })).rejects.toThrow(/role/);
    await expect(agent.as.mutation(api.suppliers.setMyCost, { productId: deye, cost: 1 })).rejects.toThrow(/brand managers and distributors/);
    // Supplier locations are theirs: the company's warehouses and stock tools leave them alone.
    expect((await asOwner.query(api.settings.listWarehouses, { tenantId })).warehouses.map((w) => w.name)).not.toContain("Dist shop");
    await expect(asOwner.mutation(api.stock.adjustStock, { tenantId, productId: deye, warehouseId: shop, delta: 1, reason: "x" })).rejects.toThrow(/supplier's location/);

    // The super admin sees every offer side by side, cheapest first.
    const overview = await asOwner.query(api.suppliers.supplyOverview, { tenantId });
    const deyeRow = overview.products.find((p) => p.sku === "D-1")!;
    expect(deyeRow).toMatchObject({ shopPriceMinor: 200_000, lowestCostMinor: 140_000, suppliers: 2, onHand: 12 });
    expect(deyeRow.offers.map((o) => [o.name, o.costMinor, o.onHand, o.locations.map((l) => l.location)])).toEqual([
      ["bm", 140_000, 2, ["Jinja"]],
      ["dist", 150_000, 10, ["Kampala Road"]]
    ]);

    // One order with two items.
    const placed = await t.mutation(api.shop.placeOrder, {
      items: [{ productId, quantity: 1 }, { productId: deye, quantity: 4 }], deliveryLocation: "Jinja", name: "Guest", phone: "+256 700 000222"
    });
    expect(placed.number).toMatch(/^SO-\d{4}-00001$/);
    const orderId = placed.orderId!;
    const options = await asOwner.query(api.shop.orderOptions, { tenantId, orderId });
    expect(options.lines[1].options.map((o) => [o.name, o.marginMinor, o.enough])).toEqual([["bm", 60_000, false], ["dist", 50_000, true]]);
    expect(options.lines[0].options[0]).toMatchObject({ supplierUserId: null, costMinor: 100_000, marginMinor: 25_000 });

    // The distributor supplies the Deye panels (and handles them); an agent handles the other panel.
    await asOwner.mutation(api.shop.chooseSource, { tenantId, orderId, productId: deye, source: { supplierUserId: dist.profileId } });
    await asOwner.mutation(api.shop.assignItems, { tenantId, orderId, productIds: [productId], userId: agent.profileId });
    await asOwner.mutation(api.shop.chooseSource, { tenantId, orderId, productId, source: {} });

    // Each handler sees only their own items, with the order number and cost, never the shop price
    // or the customer.
    const forDist = await dist.as.query(api.shop.listOrders, { tenantId });
    expect(forDist.admin).toBe(false);
    expect(forDist.mine).toHaveLength(1);
    expect(forDist.mine[0]).toMatchObject({ number: placed.number, deliveryLocation: "Jinja" });
    expect(forDist.mine[0].items).toEqual([expect.objectContaining({ sku: "D-1", quantity: 4, costMinor: 150_000, progress: null })]);
    expect(JSON.stringify(forDist)).not.toMatch(/700 000222|Guest|200000|unitPrice/);
    const forAgent = await agent.as.query(api.shop.listOrders, { tenantId });
    expect(forAgent.mine[0].items.map((i) => [i.sku, i.costMinor])).toEqual([["P-1", 100_000]]);
    expect((await bm.as.query(api.shop.listOrders, { tenantId })).mine).toEqual([]);

    // Handlers move only their own items along; the super admin runs the order.
    await agent.as.mutation(api.shop.setItemProgress, { tenantId, orderId, productId, progress: "ready" });
    await expect(agent.as.mutation(api.shop.setItemProgress, { tenantId, orderId, productId: deye, progress: "ready" })).rejects.toThrow(/not one of yours/);
    await expect(agent.as.mutation(api.shop.assignItems, { tenantId, orderId, userId: agent.profileId })).rejects.toThrow(/role/);
    await expect(agent.as.mutation(api.shop.setOrderStatus, { tenantId, orderId, status: "cancelled" })).rejects.toThrow(/role/);
    await expect(agent.as.query(api.shop.orderOptions, { tenantId, orderId })).rejects.toThrow(/role/);
    const full = await asOwner.query(api.shop.listOrders, { tenantId });
    expect(full.admin).toBe(true);
    expect(full.orders[0].items.map((i) => [i.sku, i.unitPriceMinor, i.source?.name, i.source?.costMinor, i.handler?.name, i.progress])).toEqual([
      ["P-1", 125_000, "Company stock", 100_000, "agent", "ready"],
      ["D-1", 200_000, "dist", 150_000, "dist", null]
    ]);
    expect(full.orders[0].items[1].source?.location).toBe("Dist shop, Kampala Road");

    // Giving an item to someone else takes it from the first handler and starts it afresh.
    await asOwner.mutation(api.shop.assignItems, { tenantId, orderId, productIds: [productId], userId: bm.profileId });
    expect((await agent.as.query(api.shop.listOrders, { tenantId })).mine).toEqual([]);
    expect((await bm.as.query(api.shop.listOrders, { tenantId })).mine[0].items[0]).toMatchObject({ sku: "P-1", progress: null });
  });
});
