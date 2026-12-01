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
    await ctx.db.insert("userProfiles", {
      authSubject: userId, email, displayName: email.split("@")[0], status: "active",
      createdAt: Date.now(), updatedAt: Date.now()
    });
    return { subject: `${userId}|test-session` };
  });
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1]);

async function setup() {
  const t = convexTest(schema, modules);
  const owner = await registerUser(t, "owner@acme.ug");
  const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme", slug: "acme", adminEmail: "owner@acme.ug" });
  const asOwner = t.withIdentity({ subject: owner.subject });
  await asOwner.mutation(api.estimator.updateEstimatorSettings, { tenantId, enabled: true, tariffPerKwh: 800 });
  await asOwner.mutation(api.catalogue.loadStandardCategories, { tenantId });
  const panel = (await asOwner.query(api.catalogue.listCategories, { tenantId })).categories.find((c) => c.key === "pv_panel")!.id;
  for (const [sku, brand] of [["D-1", "DEYE"], ["L-1", "Lumina"]]) {
    await asOwner.mutation(api.products.createProduct, {
      tenantId, categoryId: panel, name: sku, brand, model: sku, sku, specValues: { rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2 }
    });
  }
  const bmUser = await registerUser(t, "deye@acme.ug");
  const agentUser = await registerUser(t, "agent@acme.ug");
  await asOwner.mutation(api.staff.grantAccess, { tenantId, email: "deye@acme.ug", role: "brand_manager" });
  await asOwner.mutation(api.staff.grantAccess, { tenantId, email: "agent@acme.ug", role: "sales_agent" });
  const bmRow = (await asOwner.query(api.staff.listStaff, { tenantId })).find((s) => s.email === "deye@acme.ug")!;
  await asOwner.mutation(api.staff.setBrands, { membershipId: bmRow.membershipId, brands: ["deye"] });
  const store = (bytes: Uint8Array) => t.run(async (ctx) => await ctx.storage.store(new Blob([bytes as unknown as BlobPart], { type: "image/png" })));
  return { t, tenantId, asOwner, bm: t.withIdentity({ subject: bmUser.subject }), agent: t.withIdentity({ subject: agentUser.subject }), store };
}

describe("brand logos", () => {
  test("a brand manager sets their own brands' logos; the super admin any; the shop shows them", async () => {
    const c = await setup();
    expect((await c.bm.query(api.brandLogos.editableBrands, { tenantId: c.tenantId })).map((b) => b.key)).toEqual(["deye"]);
    expect((await c.asOwner.query(api.brandLogos.editableBrands, { tenantId: c.tenantId })).map((b) => b.key)).toEqual(["deye", "lumina"]);

    expect(await c.bm.mutation(api.brandLogos.logoUploadUrl, { tenantId: c.tenantId, brand: "Deye" })).toBeTruthy();
    await expect(c.bm.mutation(api.brandLogos.logoUploadUrl, { tenantId: c.tenantId, brand: "Lumina" })).rejects.toThrow(/your own brands/);
    await expect(c.agent.mutation(api.brandLogos.logoUploadUrl, { tenantId: c.tenantId, brand: "Lumina" })).rejects.toThrow(/role/);

    await c.bm.action(api.brandLogos.setLogo, { tenantId: c.tenantId, brand: "DEYE", storageId: await c.store(PNG) });
    await c.asOwner.action(api.brandLogos.setLogo, { tenantId: c.tenantId, brand: "lumina", storageId: await c.store(PNG) });
    const logos = await c.t.query(api.brandLogos.shopLogos, {});
    expect(Object.keys(logos).sort()).toEqual(["deye", "lumina"]);
    // Setting it again replaces the old image.
    await c.bm.action(api.brandLogos.setLogo, { tenantId: c.tenantId, brand: "Deye", storageId: await c.store(PNG) });
    expect(await c.t.run(async (ctx) => (await ctx.db.query("brandLogos").collect()).length)).toBe(2);

    await expect(c.bm.mutation(api.brandLogos.removeLogo, { tenantId: c.tenantId, brand: "Lumina" })).rejects.toThrow(/your own brands/);
    expect(await c.bm.mutation(api.brandLogos.removeLogo, { tenantId: c.tenantId, brand: "Deye" })).toEqual({ removed: true });
    expect(Object.keys(await c.t.query(api.brandLogos.shopLogos, {}))).toEqual(["lumina"]);
  });

  test("only real images are accepted", async () => {
    const c = await setup();
    const notImage = await c.store(new TextEncoder().encode("<svg onload=alert(1)>"));
    await expect(c.bm.action(api.brandLogos.setLogo, { tenantId: c.tenantId, brand: "Deye", storageId: notImage })).rejects.toThrow(/PNG, JPEG or WebP/);
    expect(await c.t.run(async (ctx) => await ctx.storage.get(notImage))).toBeNull();
  });
});
