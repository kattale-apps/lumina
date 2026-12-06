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
  const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug" });
  const asOwner = t.withIdentity({ subject: owner.subject });
  await asOwner.mutation(api.catalogue.loadStandardCategories, { tenantId });
  const cats = (await asOwner.query(api.catalogue.listCategories, { tenantId })).categories;
  const { productId } = await asOwner.mutation(api.products.createProduct, {
    tenantId, categoryId: cats.find((c) => c.key === "pv_panel")!.id, name: "Deye panel", brand: "Deye", model: "D1", sku: "D-1",
    specValues: { rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2, voc_temp_coeff: -0.27, max_system_voltage: 1500 }
  });
  const user = await registerUser(t, "dist@acme.ug");
  await asOwner.mutation(api.staff.grantAccess, { tenantId, email: "dist@acme.ug", role: "distributor" });
  const row = (await asOwner.query(api.staff.listStaff, { tenantId })).find((s) => s.email === "dist@acme.ug")!;
  await asOwner.mutation(api.staff.setBrands, { membershipId: row.membershipId, brands: ["deye"] });
  return { t, tenantId, productId, owner: asOwner, dist: t.withIdentity({ subject: user.subject }) };
}

describe("supplier stock: the In stock box on an item", () => {
  test("in stock at the places listed, none elsewhere; unticked, none anywhere", async () => {
    const { tenantId, productId, dist } = await setup();
    const { locationId: shop } = await dist.mutation(api.suppliers.saveLocation, { tenantId, name: "Shop", kind: "shop", location: "Kampala Road", active: true });
    const { locationId: store } = await dist.mutation(api.suppliers.saveLocation, { tenantId, name: "Store", kind: "warehouse", location: "Jinja", active: true });
    const stock = async () => (await dist.query(api.brandCatalogue.myProducts, { tenantId })).products[0].myStock;

    await dist.mutation(api.suppliers.setMyItemStock, { productId, inStock: true, places: [{ locationId: shop, onHand: 4 }, { locationId: store, onHand: 6 }] });
    expect(await stock()).toEqual({ [shop]: 4, [store]: 6 });
    // A place left out has none now.
    await dist.mutation(api.suppliers.setMyItemStock, { productId, inStock: true, places: [{ locationId: store, onHand: 2 }] });
    expect(await stock()).toEqual({ [shop]: 0, [store]: 2 });
    // Saving the same again changes nothing.
    expect(await dist.mutation(api.suppliers.setMyItemStock, { productId, inStock: true, places: [{ locationId: store, onHand: 2 }] })).toEqual({ changed: false });

    // Mistakes save nothing.
    await expect(dist.mutation(api.suppliers.setMyItemStock, { productId, inStock: true, places: [] })).rejects.toThrow(/where the stock is/);
    await expect(dist.mutation(api.suppliers.setMyItemStock, { productId, inStock: true, places: [{ locationId: shop, onHand: 0 }] })).rejects.toThrow(/1 or more/);
    await expect(dist.mutation(api.suppliers.setMyItemStock, {
      productId, inStock: true, places: [{ locationId: shop, onHand: 1 }, { locationId: shop, onHand: 2 }]
    })).rejects.toThrow(/twice/);
    await expect(dist.mutation(api.suppliers.setMyItemStock, { productId, inStock: true, places: [{ locationId: shop, onHand: 1.5 }] })).rejects.toThrow(/whole number/);
    expect(await stock()).toEqual({ [shop]: 0, [store]: 2 });

    // Unticked: none anywhere.
    await dist.mutation(api.suppliers.setMyItemStock, { productId, inStock: false, places: [] });
    expect(await stock()).toEqual({ [shop]: 0, [store]: 0 });
  });

  test("in stock with no quantity: the place is listed, the count stays empty", async () => {
    const { tenantId, productId, owner, dist } = await setup();
    const { locationId: shop } = await dist.mutation(api.suppliers.saveLocation, { tenantId, name: "Shop", kind: "shop", location: "Kampala Road", active: true });
    const { locationId: store } = await dist.mutation(api.suppliers.saveLocation, { tenantId, name: "Store", kind: "warehouse", location: "Jinja", active: true });
    const mine = async () => (await dist.query(api.brandCatalogue.myProducts, { tenantId })).products[0];

    await dist.mutation(api.suppliers.setMyItemStock, { productId, inStock: true, places: [{ locationId: shop }, { locationId: store, onHand: 3 }] });
    expect((await mine()).myStock).toEqual({ [shop]: 0, [store]: 3 });
    expect((await mine()).myUncounted).toEqual([shop]);
    // The super admin sees the shop as in stock, not counted.
    const row = (await owner.query(api.suppliers.supplyOverview, { tenantId })).products[0];
    expect(row.uncounted).toBe(true);
    expect(row.onHand).toBe(3);
    expect(row.offers[0].locations.find((l) => l.warehouseId === shop)).toMatchObject({ onHand: 0, uncounted: true });
    // Same again changes nothing.
    expect(await dist.mutation(api.suppliers.setMyItemStock, { productId, inStock: true, places: [{ locationId: shop }, { locationId: store, onHand: 3 }] })).toEqual({ changed: false });

    // Giving a count clears the mark; unticking clears everything.
    await dist.mutation(api.suppliers.setMyItemStock, { productId, inStock: true, places: [{ locationId: shop, onHand: 2 }] });
    expect((await mine()).myUncounted).toEqual([]);
    expect((await mine()).myStock).toEqual({ [shop]: 2, [store]: 0 });
    await dist.mutation(api.suppliers.setMyItemStock, { productId, inStock: true, places: [{ locationId: store }] });
    await dist.mutation(api.suppliers.setMyItemStock, { productId, inStock: false, places: [] });
    expect((await mine()).myUncounted).toEqual([]);
    expect((await mine()).myStock).toEqual({ [shop]: 0, [store]: 0 });
  });

  test("only the supplier's own open places", async () => {
    const { t, tenantId, productId, dist } = await setup();
    const { locationId: closed } = await dist.mutation(api.suppliers.saveLocation, { tenantId, name: "Old shop", kind: "shop", location: "Mbale", active: true });
    await dist.mutation(api.suppliers.saveLocation, { tenantId, locationId: closed, name: "Old shop", kind: "shop", location: "Mbale", active: false });
    await expect(dist.mutation(api.suppliers.setMyItemStock, { productId, inStock: true, places: [{ locationId: closed, onHand: 3 }] })).rejects.toThrow(/open warehouses or shops/);
    const company = await t.run((ctx) => ctx.db.query("warehouses").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).first());
    if (company && !company.ownerUserId) {
      await expect(dist.mutation(api.suppliers.setMyItemStock, { productId, inStock: true, places: [{ locationId: company._id, onHand: 3 }] })).rejects.toThrow(/open warehouses or shops/);
    }
  });
});
