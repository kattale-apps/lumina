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

/**
 * A company selling Lumina, Deye and Felicity. The super admin makes deye@ a brand manager for
 * Deye; sm@, agent@ and tech@ have accounts but no access yet; other@ is a company sales manager.
 */
async function setup() {
  const t = convexTest(schema, modules);
  const owner = await registerUser(t, "owner@acme.ug");
  const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme", slug: "acme", adminEmail: "owner@acme.ug" });
  const asOwner = t.withIdentity({ subject: owner.subject });
  const people: Record<string, { subject: string; profileId: Id<"userProfiles"> }> = {};
  for (const email of ["deye@acme.ug", "sm@acme.ug", "agent@acme.ug", "tech@acme.ug", "other@acme.ug"]) {
    people[email] = await registerUser(t, email);
  }
  const as = (email: string) => t.withIdentity({ subject: people[email].subject });

  await asOwner.mutation(api.catalogue.loadStandardCategories, { tenantId });
  const panel = (await asOwner.query(api.catalogue.listCategories, { tenantId })).categories.find((c) => c.key === "pv_panel")!.id;
  const products: Record<string, Id<"products">> = {};
  for (const [sku, brand] of [["LUM-1", "Lumina"], ["DEYE-1", "DEYE"], ["DEYE-2", "Deye Solar"], ["FEL-1", "Felicity"]]) {
    products[sku] = (await asOwner.mutation(api.products.createProduct, {
      tenantId, categoryId: panel, name: `Panel ${sku}`, brand, model: sku, sku,
      specValues: { rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2 }
    })).productId;
  }

  await asOwner.mutation(api.staff.grantAccess, { tenantId, email: "deye@acme.ug", role: "brand_manager" });
  await asOwner.mutation(api.staff.grantAccess, { tenantId, email: "other@acme.ug", role: "sales_manager" });
  const staff = await asOwner.query(api.staff.listStaff, { tenantId });
  const bmMembership = staff.find((s) => s.email === "deye@acme.ug")!.membershipId as Id<"memberships">;
  return { t, tenantId, asOwner, as, people, products, panel, bmMembership, bm: as("deye@acme.ug") };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

const skus = async (who: Ctx["bm"], c: Ctx) =>
  (await who.query(api.products.productIndex, { tenantId: c.tenantId })).products.map((p: { sku: string }) => p.sku).sort();
const row = async (c: Ctx, email: string) => (await c.asOwner.query(api.staff.listStaff, { tenantId: c.tenantId })).find((s) => s.email === email)!;

/** The super admin builds the Deye team: a sales manager, an agent under them, and a technician. */
async function buildTeam(c: Ctx) {
  const bm = c.people["deye@acme.ug"].profileId;
  await c.asOwner.mutation(api.staff.setBrands, { membershipId: c.bmMembership, brands: ["deye"] });
  await c.asOwner.mutation(api.staff.grantAccess, { tenantId: c.tenantId, email: "sm@acme.ug", role: "sales_manager", managerUserId: bm });
  await c.asOwner.mutation(api.staff.grantAccess, {
    tenantId: c.tenantId, email: "agent@acme.ug", role: "sales_agent", managerUserId: c.people["sm@acme.ug"].profileId
  });
  await c.asOwner.mutation(api.staff.grantAccess, { tenantId: c.tenantId, email: "tech@acme.ug", role: "technician", managerUserId: bm });
}

describe("brand managers", () => {
  test("see no brand until the super admin gives them theirs, never Lumina by default", async () => {
    const c = await setup();
    expect(await skus(c.bm, c)).toEqual([]);
    await expect(c.asOwner.mutation(api.staff.setBrands, { membershipId: c.bmMembership, brands: null })).rejects.toThrow(/brands this brand manager runs/);
    await c.asOwner.mutation(api.staff.setBrands, { membershipId: c.bmMembership, brands: ["Deye"] });
    expect(await skus(c.bm, c)).toEqual(["DEYE-1", "DEYE-2"]);
    expect((await c.bm.query(api.staff.teamContext, { tenantId: c.tenantId }))).toMatchObject({
      role: "brand_manager", isAdmin: false, canManage: false, brands: ["deye"], roleOptions: []
    });
  });

  test("the super admin assigns sales managers, agents and technicians; they all see the brand manager's brands", async () => {
    const c = await setup();
    await buildTeam(c);
    for (const email of ["sm@acme.ug", "agent@acme.ug", "tech@acme.ug"]) {
      expect(await skus(c.as(email), c)).toEqual(["DEYE-1", "DEYE-2"]);
    }
    // A company sales manager outside the team still starts on Lumina.
    expect(await skus(c.as("other@acme.ug"), c)).toEqual(["LUM-1"]);
    // When the brand manager gets another brand, the whole team follows.
    await c.asOwner.mutation(api.staff.setBrands, { membershipId: c.bmMembership, brands: ["deye", "felicity"] });
    expect(await skus(c.as("agent@acme.ug"), c)).toEqual(["DEYE-1", "DEYE-2", "FEL-1"]);
    // The brand manager sees their assigned team, and only them.
    const team = (await c.bm.query(api.staff.listStaff, { tenantId: c.tenantId })).map((s) => s.email).sort();
    expect(team).toEqual(["agent@acme.ug", "deye@acme.ug", "sm@acme.ug", "tech@acme.ug"]);
    expect((await row(c, "agent@acme.ug")).teamLeadUserId).toBe(c.people["deye@acme.ug"].profileId);
    // An invited email joins the team it was assigned to when it signs up.
    await c.asOwner.mutation(api.staff.grantAccess, {
      tenantId: c.tenantId, email: "new@acme.ug", role: "sales_agent", managerUserId: c.people["deye@acme.ug"].profileId
    });
    const invite = await c.t.run(async (ctx) => (await ctx.db.query("staffInvites").collect()).find((i) => i.email === "new@acme.ug")!);
    expect(invite.managerUserId).toBe(c.people["deye@acme.ug"].profileId);
  });

  test("cannot create, assign or change anyone, technicians included; only look at their team", async () => {
    const c = await setup();
    await buildTeam(c);
    for (const role of ["sales_manager", "sales_agent", "technician", "brand_manager", "super_admin"] as const) {
      await expect(c.bm.mutation(api.staff.grantAccess, { tenantId: c.tenantId, email: "x@acme.ug", role })).rejects.toThrow(/role/);
    }
    const agent = (await row(c, "agent@acme.ug")).membershipId as Id<"memberships">;
    const tech = (await row(c, "tech@acme.ug")).membershipId as Id<"memberships">;
    await expect(c.bm.mutation(api.staff.setAccess, { membershipId: agent, status: "suspended" })).rejects.toThrow(/role/);
    await expect(c.bm.mutation(api.staff.changeRole, { membershipId: agent, role: "technician" })).rejects.toThrow(/role/);
    await expect(c.bm.mutation(api.staff.setManager, { membershipId: agent, managerUserId: c.people["deye@acme.ug"].profileId })).rejects.toThrow(/role/);
    await expect(c.bm.mutation(api.staff.setBrands, { membershipId: tech, brands: ["deye"] })).rejects.toThrow(/role/);
    await expect(c.bm.mutation(api.staff.setCatalogueEditor, { membershipId: agent, canEdit: true })).rejects.toThrow(/role/);
    await expect(c.bm.query(api.staff.brandChoices, { tenantId: c.tenantId })).rejects.toThrow(/role/);
    await expect(c.bm.query(api.access.listInvites, { tenantId: c.tenantId })).rejects.toThrow(/role/);
    // Ordinary staff do not see the staff list at all.
    await expect(c.as("sm@acme.ug").query(api.staff.listStaff, { tenantId: c.tenantId })).rejects.toThrow(/role/);
    // The super admin keeps every right: narrowing, moving and suspending team members.
    await expect(c.asOwner.mutation(api.staff.setBrands, { membershipId: agent, brands: ["lumina"] })).rejects.toThrow(/does not have lumina/);
    expect(await c.asOwner.mutation(api.staff.changeRole, { membershipId: agent, role: "technician" })).toEqual({ changed: true });
    // A technician cannot report to a sales manager, so they move up to the brand manager.
    expect((await row(c, "agent@acme.ug")).managerUserId).toBe(c.people["deye@acme.ug"].profileId);
    expect(await c.asOwner.mutation(api.staff.setAccess, { membershipId: tech, status: "suspended" })).toEqual({ changed: true });
  });

  test("edit their own brands' products, cost prices and files, and nobody else's", async () => {
    const c = await setup();
    await buildTeam(c);
    const update = (who: Ctx["bm"], sku: string, brand: string, extra: Record<string, unknown> = {}) =>
      who.mutation(api.products.updateProduct, {
        productId: c.products[sku], name: `Panel ${sku} v2`, brand, model: sku, sku, warrantyMonths: 120,
        description: "Tier 1 panel", specValues: { rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2 }, status: "active", ...extra
      });
    expect(await update(c.bm, "DEYE-1", "DEYE")).toEqual({ changed: true });
    await expect(update(c.bm, "LUM-1", "Lumina")).rejects.toThrow(/not one of your brands/);
    await expect(update(c.bm, "DEYE-1", "Lumina")).rejects.toThrow(/own brands/);
    // Decided 2026-12-02: brand managers give their cost price; only the super admin sets the shop price.
    expect(await c.bm.mutation(api.suppliers.setMyCost, { productId: c.products["DEYE-1"], cost: 400000 })).toEqual({ changed: true });
    await expect(c.bm.mutation(api.suppliers.setMyCost, { productId: c.products["LUM-1"], cost: 1 })).rejects.toThrow(/not one of your brands/);
    await expect(c.bm.mutation(api.stock.setSellingPrice, { productId: c.products["DEYE-1"], price: 450000 })).rejects.toThrow(/role/);
    expect(await c.bm.mutation(api.files.generateUploadUrl, { tenantId: c.tenantId, productId: c.products["DEYE-2"] })).toBeTruthy();
    await expect(c.bm.mutation(api.files.generateUploadUrl, { tenantId: c.tenantId, productId: c.products["FEL-1"] })).rejects.toThrow(/not one of your brands/);
    // New products only in their own brands.
    const created = await c.bm.mutation(api.products.createProduct, {
      tenantId: c.tenantId, categoryId: c.panel, name: "Deye panel", brand: "Deye", model: "D600", sku: "DEYE-3",
      specValues: { rated_power: 600, voc: 51, vmp: 43, isc: 14.5, imp: 14 }
    });
    expect(created.productId).toBeTruthy();
    await expect(c.bm.mutation(api.products.createProduct, {
      tenantId: c.tenantId, categoryId: c.panel, name: "Other", brand: "Felicity", model: "F1", sku: "FEL-9",
      specValues: { rated_power: 600, voc: 51, vmp: 43, isc: 14.5, imp: 14 }
    })).rejects.toThrow(/own brands/);
    // The company's own cost stays an admin matter.
    await expect(c.bm.mutation(api.products.setCost, { productId: c.products["DEYE-1"], currency: "UGX", amount: 100 })).rejects.toThrow(/role/);
  });

  test("delete a product: gone from their catalogue, kept for the super admin as discontinued", async () => {
    const c = await setup();
    await buildTeam(c);
    const mine = async () => (await c.bm.query(api.brandCatalogue.myProducts, { tenantId: c.tenantId })).products.map((p) => p.sku).sort();
    expect(await mine()).toEqual(["DEYE-1", "DEYE-2"]);

    // Not their brand, or not a brand manager: refused.
    await expect(c.bm.mutation(api.products.discontinueProduct, { productId: c.products["LUM-1"] })).rejects.toThrow(/not one of your brands/);
    await expect(c.asOwner.mutation(api.products.discontinueProduct, { productId: c.products["DEYE-1"] })).rejects.toThrow(/Only a brand manager/);

    await c.bm.mutation(api.products.discontinueProduct, { productId: c.products["DEYE-1"] });
    expect(await mine()).toEqual(["DEYE-2"]);
    // Off sale, and no longer theirs to edit.
    await expect(c.bm.mutation(api.stock.setProductAvailability, { productId: c.products["DEYE-1"], forSale: true })).rejects.toThrow(/deleted/);
    // The super admin still sees it, marked.
    const owners = (await c.asOwner.query(api.brandCatalogue.myProducts, { tenantId: c.tenantId })).products.find((p) => p.sku === "DEYE-1")!;
    expect(owners).toMatchObject({ status: "archived", discontinued: { byName: "deye" } });
    const card = (await c.asOwner.query(api.products.productDetails, { tenantId: c.tenantId, ids: [c.products["DEYE-1"]] })).products[0];
    expect(card.discontinued?.byName).toBe("deye");

    // Restored by the super admin: back in the brand catalogue, still off sale.
    await c.asOwner.mutation(api.products.restoreDiscontinued, { productId: c.products["DEYE-1"] });
    expect(await mine()).toEqual(["DEYE-1", "DEYE-2"]);
    expect((await c.bm.query(api.brandCatalogue.myProducts, { tenantId: c.tenantId })).products.find((p) => p.sku === "DEYE-1")).toMatchObject({ status: "archived", discontinued: null });
  });

  test("the cheapest supplier cost prices the product; the company cost only when no supplier has one; history kept", async () => {
    const c = await setup();
    await c.asOwner.mutation(api.staff.setBrands, { membershipId: c.bmMembership, brands: ["deye"] });
    const id = c.products["DEYE-1"];
    const card = async () => (await c.asOwner.query(api.products.productDetails, { tenantId: c.tenantId, ids: [id] })).products[0];
    await c.asOwner.mutation(api.margins.setMarginRule, { tenantId: c.tenantId, scope: "default", marginPercent: 20, floorMarginPercent: 10 });

    await c.asOwner.mutation(api.products.setCost, { productId: id, currency: "UGX", amount: 1_000_000 });
    expect((await card()).pricing?.cost).toMatchObject({ from: "company", amountMinor: 1_000_000 });
    expect(Number((await card()).listPrice?.amount)).toBe(1_200_000);

    // The brand manager's cost takes over, and the shop price follows it.
    await c.bm.mutation(api.suppliers.setMyCost, { productId: id, cost: 900_000 });
    expect((await card()).pricing?.cost).toMatchObject({ from: "supplier", amountMinor: 900_000, supplierName: "deye" });
    expect(Number((await card()).listPrice?.amount)).toBe(1_080_000);

    // Removed: back to the company cost.
    await c.bm.mutation(api.suppliers.setMyCost, { productId: id, cost: null });
    expect(Number((await card()).listPrice?.amount)).toBe(1_200_000);

    const history = await c.asOwner.query(api.products.priceHistory, { productId: id });
    expect(history.map((h) => [h.shopPrice === null ? null : Number(h.shopPrice), h.costFrom])).toEqual([
      [1_200_000, "company"],
      [1_080_000, "supplier"],
      [1_200_000, "company"],
      [null, null]
    ]);
    expect(history[1]).toMatchObject({ supplier: "deye", by: "deye", marginPercent: 20 });
  });

  test("the super admin can let chosen sales staff in the team edit products too", async () => {
    const c = await setup();
    await buildTeam(c);
    const sm = (await row(c, "sm@acme.ug")).membershipId as Id<"memberships">;
    const setCost = (who: Ctx["bm"]) => who.mutation(api.suppliers.setMyCost, { productId: c.products["DEYE-1"], cost: 400000 });
    await expect(setCost(c.as("sm@acme.ug"))).rejects.toThrow(/brand managers and distributors/);
    await c.asOwner.mutation(api.staff.setCatalogueEditor, { membershipId: sm, canEdit: true });
    expect((await row(c, "sm@acme.ug")).canEditCatalogue).toBe(true);
    // They enter the cost for their brand manager: one cost per supplier, shared by the team.
    expect(await setCost(c.as("sm@acme.ug"))).toEqual({ changed: true });
    expect(await setCost(c.bm)).toEqual({ changed: false });
    await expect(c.as("sm@acme.ug").mutation(api.suppliers.setMyCost, { productId: c.products["LUM-1"], cost: 1 })).rejects.toThrow(/not one of your brands/);
    // Technicians and company staff outside a brand team are not given product editing.
    const tech = (await row(c, "tech@acme.ug")).membershipId as Id<"memberships">;
    await expect(c.asOwner.mutation(api.staff.setCatalogueEditor, { membershipId: tech, canEdit: true })).rejects.toThrow(/sales managers and sales agents/);
    const other = (await row(c, "other@acme.ug")).membershipId as Id<"memberships">;
    await expect(c.asOwner.mutation(api.staff.setCatalogueEditor, { membershipId: other, canEdit: true })).rejects.toThrow(/brand manager's or distributor's team/);
  });
});

describe("distributors", () => {
  test("the super admin gives a distributor brands and a team; the team works within those brands", async () => {
    const c = await setup();
    const dist = await registerUser(c.t, "dist@acme.ug");
    await c.asOwner.mutation(api.staff.grantAccess, { tenantId: c.tenantId, email: "dist@acme.ug", role: "distributor" });
    const distRow = await row(c, "dist@acme.ug");
    await expect(c.asOwner.mutation(api.staff.setBrands, { membershipId: distRow.membershipId, brands: null })).rejects.toThrow(/brands this distributor supplies/);
    // A brand with no products yet can be given too.
    await c.asOwner.mutation(api.staff.setBrands, { membershipId: distRow.membershipId, brands: ["felicity", "growatt"] });
    const asDist = c.t.withIdentity({ subject: dist.subject });
    expect(await skus(asDist, c)).toEqual(["FEL-1"]);

    // Decided 2026-12-02: distributors can have staff below them, assigned by the super admin.
    await c.asOwner.mutation(api.staff.grantAccess, { tenantId: c.tenantId, email: "sm@acme.ug", role: "sales_manager", managerUserId: dist.profileId });
    await c.asOwner.mutation(api.staff.grantAccess, {
      tenantId: c.tenantId, email: "agent@acme.ug", role: "sales_agent", managerUserId: c.people["sm@acme.ug"].profileId
    });
    await c.asOwner.mutation(api.staff.grantAccess, { tenantId: c.tenantId, email: "tech@acme.ug", role: "technician", managerUserId: dist.profileId });
    expect(await skus(c.as("agent@acme.ug"), c)).toEqual(["FEL-1"]);
    expect((await row(c, "agent@acme.ug")).teamLeadUserId).toBe(dist.profileId);
    // The distributor sees their own team, read only; only the super admin changes it.
    const team = await asDist.query(api.staff.listStaff, { tenantId: c.tenantId });
    expect(team.map((p) => p.email).sort()).toEqual(["agent@acme.ug", "dist@acme.ug", "sm@acme.ug", "tech@acme.ug"]);
    await expect(asDist.mutation(api.staff.grantAccess, { tenantId: c.tenantId, email: "other@acme.ug", role: "sales_agent" })).rejects.toThrow();

    // A sales manager in the team, once allowed, enters cost and stock for the distributor.
    const sm = (await row(c, "sm@acme.ug")).membershipId as Id<"memberships">;
    await c.asOwner.mutation(api.staff.setCatalogueEditor, { membershipId: sm, canEdit: true });
    expect(await c.as("sm@acme.ug").mutation(api.suppliers.setMyCost, { productId: c.products["FEL-1"], cost: 300000 })).toEqual({ changed: true });
    expect(await asDist.mutation(api.suppliers.setMyCost, { productId: c.products["FEL-1"], cost: 300000 })).toEqual({ changed: false });
  });

  test("a brand manager uploads a sheet: new SKUs added, known ones updated, their cost prices the product", async () => {
    const c = await setup();
    await c.asOwner.mutation(api.staff.setBrands, { membershipId: c.bmMembership, brands: ["deye"] });
    await c.asOwner.mutation(api.margins.setMarginRule, { tenantId: c.tenantId, scope: "default", marginPercent: 20, floorMarginPercent: 10 });
    const specs = { rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2 };
    const row = (line: number, sku: string, brand: string, cost?: number) => ({ line, name: `Panel ${sku}`, brand, model: sku, sku, warrantyMonths: 120, cost, specValues: specs });

    // Another brand's row stops the whole sheet, naming the row.
    await expect(c.bm.mutation(api.brandUpload.uploadProducts, {
      tenantId: c.tenantId, categoryId: c.panel, rows: [row(2, "DEYE-9", "Deye", 500_000), row(3, "FEL-9", "Felicity")]
    })).rejects.toThrow(/Row 3 \(FEL-9\): Felicity is not one of your brands/);
    expect((await c.t.run((ctx) => ctx.db.query("products").collect())).map((p) => p.sku)).not.toContain("DEYE-9");

    const result = await c.bm.mutation(api.brandUpload.uploadProducts, {
      tenantId: c.tenantId, categoryId: c.panel, rows: [row(2, "DEYE-9", "Deye", 500_000), row(3, "DEYE-1", "DEYE", 400_000)]
    });
    expect(result).toEqual({ created: 1, updated: 1, unchanged: 0, costs: 2 });
    const card = (await c.asOwner.query(api.products.productDetails, { tenantId: c.tenantId, ids: [c.products["DEYE-1"]] })).products[0];
    expect(card).toMatchObject({ name: "Panel DEYE-1", warrantyMonths: 120 });
    expect(Number(card.listPrice?.amount)).toBe(480_000);

    // Distributors cannot upload products.
    const dist = await registerUser(c.t, "dist@acme.ug");
    await c.asOwner.mutation(api.staff.grantAccess, { tenantId: c.tenantId, email: "dist@acme.ug", role: "distributor" });
    const asDist = c.t.withIdentity({ subject: dist.subject });
    await expect(asDist.mutation(api.brandUpload.uploadProducts, { tenantId: c.tenantId, categoryId: c.panel, rows: [row(2, "DEYE-8", "Deye")] })).rejects.toThrow(/Distributors set only/);
  });

  test("the super admin uploads a sheet with a brand manager's cost prices", async () => {
    const c = await setup();
    await c.asOwner.mutation(api.margins.setMarginRule, { tenantId: c.tenantId, scope: "default", marginPercent: 20, floorMarginPercent: 10 });
    const bmUser = (await c.t.run((ctx) => ctx.db.get(c.bmMembership)))!.userId;
    const specs = { rated_power: 585, voc: 52, vmp: 43, isc: 14, imp: 13.5 };
    const row = { line: 2, name: "Panel 585W", brand: "Deye", model: "D-585", sku: "DEYE-585", cost: 360_000, specValues: specs };
    // Not their brand yet: refused, nothing saved.
    await c.asOwner.mutation(api.staff.setBrands, { membershipId: c.bmMembership, brands: ["felicity"] });
    await expect(c.asOwner.mutation(api.brandUpload.uploadProducts, { tenantId: c.tenantId, categoryId: c.panel, costsFor: bmUser, rows: [row] })).rejects.toThrow(/Give them the brand on Staff first/);
    await c.asOwner.mutation(api.staff.setBrands, { membershipId: c.bmMembership, brands: ["deye"] });
    expect(await c.asOwner.mutation(api.brandUpload.uploadProducts, { tenantId: c.tenantId, categoryId: c.panel, costsFor: bmUser, rows: [row] })).toMatchObject({ created: 1, costs: 1 });
    const id = (await c.t.run((ctx) => ctx.db.query("products").withIndex("by_tenant_sku", (q) => q.eq("tenantId", c.tenantId).eq("sku", "DEYE-585")).unique()))!._id;
    const card = (await c.asOwner.query(api.products.productDetails, { tenantId: c.tenantId, ids: [id] })).products[0];
    expect(card.pricing?.cost).toMatchObject({ from: "supplier", amountMinor: 360_000, supplierName: "deye" });
    expect(Number(card.listPrice?.amount)).toBe(432_000);
    // Only the super admin may name someone else.
    await expect(c.bm.mutation(api.brandUpload.uploadProducts, { tenantId: c.tenantId, categoryId: c.panel, costsFor: bmUser, rows: [{ ...row, sku: "DEYE-586" }] })).rejects.toThrow(/Only the super admin/);
  });

  test("a distributor picks the brands they distribute from the catalogue", async () => {
    const c = await setup();
    const dist = await registerUser(c.t, "dist@acme.ug");
    await c.asOwner.mutation(api.staff.grantAccess, { tenantId: c.tenantId, email: "dist@acme.ug", role: "distributor" });
    const asDist = c.t.withIdentity({ subject: dist.subject });
    expect((await asDist.query(api.staff.myBrandChoices, { tenantId: c.tenantId })).brands.map((b) => b.key)).toEqual(["deye", "deye solar", "felicity", "lumina"]);
    await expect(asDist.mutation(api.staff.setMyBrands, { tenantId: c.tenantId, brands: ["growatt"] })).rejects.toThrow(/Not in the catalogue yet: growatt/);
    await asDist.mutation(api.staff.setMyBrands, { tenantId: c.tenantId, brands: ["Felicity"] });
    expect(await skus(asDist, c)).toEqual(["FEL-1"]);
    await expect(c.bm.mutation(api.staff.setMyBrands, { tenantId: c.tenantId, brands: ["deye"] })).rejects.toThrow();
  });

  test("distributors give only their own cost, stock and locations; the product stays the brand manager's", async () => {
    const c = await setup();
    const dist = await registerUser(c.t, "dist@acme.ug");
    await c.asOwner.mutation(api.staff.grantAccess, { tenantId: c.tenantId, email: "dist@acme.ug", role: "distributor" });
    await c.asOwner.mutation(api.staff.setBrands, { membershipId: (await row(c, "dist@acme.ug")).membershipId, brands: ["deye"] });
    const asDist = c.t.withIdentity({ subject: dist.subject });
    const id = c.products["DEYE-1"];

    const view = await asDist.query(api.brandCatalogue.myProducts, { tenantId: c.tenantId });
    expect(view.editsDetails).toBe(false);
    expect(view.products.map((p) => p.sku).sort()).toEqual(["DEYE-1", "DEYE-2"]);

    const product = (await c.t.run((ctx) => ctx.db.get(id)))!;
    await expect(asDist.mutation(api.products.updateProduct, {
      productId: id, name: "Renamed", brand: product.brand, model: product.model, sku: product.sku, warrantyMonths: 60,
      specValues: product.specValues as Record<string, number>, status: "active"
    })).rejects.toThrow(/Distributors set only/);
    await expect(asDist.mutation(api.products.createProduct, {
      tenantId: c.tenantId, categoryId: c.panel, name: "New", brand: "Deye", model: "X", sku: "X-1",
      specValues: { rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2 }
    })).rejects.toThrow(/Distributors set only/);
    await expect(asDist.mutation(api.stock.setProductAvailability, { productId: id, forSale: false })).rejects.toThrow(/Distributors set only/);

    // Their own price, places and stock are theirs to give.
    const { locationId } = await asDist.mutation(api.suppliers.saveLocation, { tenantId: c.tenantId, name: "Dist shop", kind: "shop", location: "Jinja", active: true });
    expect(await asDist.mutation(api.suppliers.setMyCost, { productId: id, cost: 950_000 })).toEqual({ changed: true });
    await asDist.mutation(api.suppliers.setMyItemStock, { productId: id, inStock: true, places: [{ locationId, onHand: 4 }] });
    expect((await c.t.run((ctx) => ctx.db.get(id)))!.name).toBe(product.name);

    // The brand manager still edits the product.
    await c.asOwner.mutation(api.staff.setBrands, { membershipId: c.bmMembership, brands: ["deye"] });
    expect((await c.bm.query(api.brandCatalogue.myProducts, { tenantId: c.tenantId })).editsDetails).toBe(true);
  });
});
