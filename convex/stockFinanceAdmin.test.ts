/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { acceptInvites } from "./access";
import { requireEnabledShop, requireFinanceAgent } from "./stockFinanceAdmin";
import { DEFAULT_SETTINGS } from "./lib/stockFinance";

const modules = import.meta.glob("./**/*.*s");

type T = ReturnType<typeof convexTest>;

/** A signed-in account: an auth user, its profile, and any invitations taken up. */
async function account(t: T, email: string) {
  const { userId, profileId } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email });
    const profileId = await ctx.db.insert("userProfiles", { authSubject: userId, email, displayName: email.split("@")[0], status: "active", createdAt: Date.now(), updatedAt: Date.now() });
    await acceptInvites(ctx, (await ctx.db.get(profileId))!);
    return { userId, profileId };
  });
  return { profileId, as: t.withIdentity({ subject: `${userId}|s` }) };
}

async function setup() {
  const t = convexTest(schema, modules);
  const owner = await account(t, "owner@acme.ug");
  const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug" });
  const asOwner = owner.as;
  const member = async (email: string, role: "reseller" | "technician" | "sales_agent") => {
    await asOwner.mutation(api.staff.grantAccess, { tenantId, email, role });
    return await account(t, email);
  };
  const shopA = await member("shop.a@acme.ug", "reseller");
  const shopB = await member("shop.b@acme.ug", "reseller");
  const tech = await member("tech@acme.ug", "technician");
  return { t, tenantId, asOwner, ownerId: owner.profileId, shopA, shopB, tech };
}

const enabledShop = (t: T, tenantId: Id<"tenants">, shopUserId: Id<"userProfiles">) =>
  t.run((ctx) => requireEnabledShop(ctx, tenantId, shopUserId));

describe("Stock Finance: super admin settings", () => {
  test("the defaults apply until the super admin saves settings; only the super admin can see or change them", async () => {
    const { tenantId, asOwner, shopA } = await setup();
    expect(await asOwner.query(api.stockFinanceAdmin.settings, { tenantId })).toMatchObject({ settings: DEFAULT_SETTINGS, saved: false });

    await asOwner.mutation(api.stockFinanceAdmin.updateSettings, { tenantId, ...DEFAULT_SETTINGS, startingCap: 3, serviceFeeBps: 150 });
    expect(await asOwner.query(api.stockFinanceAdmin.settings, { tenantId })).toMatchObject({ settings: { startingCap: 3, serviceFeeBps: 150, maxCap: 80 }, saved: true });

    await expect(asOwner.mutation(api.stockFinanceAdmin.updateSettings, { tenantId, ...DEFAULT_SETTINGS, maxCap: 2 })).rejects.toThrow(/maximum cap/);
    await expect(shopA.as.query(api.stockFinanceAdmin.settings, { tenantId })).rejects.toThrow(/role/);
    await expect(shopA.as.mutation(api.stockFinanceAdmin.updateSettings, { tenantId, ...DEFAULT_SETTINGS })).rejects.toThrow(/role/);
  });
});

describe("Stock Finance: switched on per shop", () => {
  test("off for every shop until switched on; a shop that is off is 'not found'; only that shop is affected", async () => {
    const { t, tenantId, asOwner, shopA, shopB } = await setup();
    await expect(enabledShop(t, tenantId, shopA.profileId)).rejects.toThrow("Not found.");
    expect(await shopA.as.query(api.stockFinanceAdmin.myAccess, { tenantId })).toMatchObject({ shopEnabled: false });

    await asOwner.mutation(api.stockFinanceAdmin.setShopEnabled, { tenantId, shopUserId: shopA.profileId, enabled: true, reason: "Pilot shop" });
    await expect(enabledShop(t, tenantId, shopA.profileId)).resolves.toMatchObject({ rates: { serviceFeeBps: 100, warehousingFeeBps: 200, inviteLimit: 10 } });
    expect(await shopA.as.query(api.stockFinanceAdmin.myAccess, { tenantId })).toMatchObject({ shopEnabled: true });
    // The other shop still sees nothing.
    await expect(enabledShop(t, tenantId, shopB.profileId)).rejects.toThrow("Not found.");
    expect(await shopB.as.query(api.stockFinanceAdmin.myAccess, { tenantId })).toMatchObject({ shopEnabled: false });

    const list = await asOwner.query(api.stockFinanceAdmin.shops, { tenantId });
    expect(list.map((s) => [s.name, s.enabled])).toEqual([["shop.a", true], ["shop.b", false]]);
    expect(list[0]).toMatchObject({ reason: "Pilot shop", financiers: 0 });

    await asOwner.mutation(api.stockFinanceAdmin.setShopEnabled, { tenantId, shopUserId: shopA.profileId, enabled: false, reason: "Pause" });
    await expect(enabledShop(t, tenantId, shopA.profileId)).rejects.toThrow("Not found.");

    const audit = await t.run((ctx) => ctx.db.query("auditEvents").collect());
    expect(audit.filter((a) => a.action.startsWith("stock_finance.")).map((a) => a.action)).toEqual(["stock_finance.enabled", "stock_finance.disabled"]);
  });

  test("only reseller shops, only by the super admin; a suspended reseller cannot be switched on", async () => {
    const { t, tenantId, asOwner, shopA, tech } = await setup();
    await expect(asOwner.mutation(api.stockFinanceAdmin.setShopEnabled, { tenantId, shopUserId: tech.profileId, enabled: true })).rejects.toThrow(/reseller shop/);
    await expect(shopA.as.mutation(api.stockFinanceAdmin.setShopEnabled, { tenantId, shopUserId: shopA.profileId, enabled: true })).rejects.toThrow(/role/);

    await t.run(async (ctx) => {
      const m = await ctx.db.query("memberships").withIndex("by_user_tenant", (q) => q.eq("userId", shopA.profileId).eq("tenantId", tenantId)).unique();
      await ctx.db.patch(m!._id, { status: "suspended" });
    });
    await expect(asOwner.mutation(api.stockFinanceAdmin.setShopEnabled, { tenantId, shopUserId: shopA.profileId, enabled: true })).rejects.toThrow(/not active/);
  });

  test("a shop can have its own fee rates and invite limit; clearing them goes back to the company's", async () => {
    const { t, tenantId, asOwner, shopA } = await setup();
    await asOwner.mutation(api.stockFinanceAdmin.setShopEnabled, { tenantId, shopUserId: shopA.profileId, enabled: true });
    await asOwner.mutation(api.stockFinanceAdmin.setShopOverrides, { tenantId, shopUserId: shopA.profileId, serviceFeeBps: 50, warehousingFeeBps: null, inviteLimit: 3 });
    await expect(enabledShop(t, tenantId, shopA.profileId)).resolves.toMatchObject({ rates: { serviceFeeBps: 50, warehousingFeeBps: 200, inviteLimit: 3 } });

    await expect(asOwner.mutation(api.stockFinanceAdmin.setShopOverrides, { tenantId, shopUserId: shopA.profileId, serviceFeeBps: 6000, warehousingFeeBps: null, inviteLimit: null })).rejects.toThrow(/0% to 50%/);

    await asOwner.mutation(api.stockFinanceAdmin.setShopOverrides, { tenantId, shopUserId: shopA.profileId, serviceFeeBps: null, warehousingFeeBps: null, inviteLimit: null });
    await expect(enabledShop(t, tenantId, shopA.profileId)).resolves.toMatchObject({ rates: { serviceFeeBps: 100, warehousingFeeBps: 200, inviteLimit: 10 } });
  });
});

describe("Stock Finance: finance agents and the financier role", () => {
  test("the super admin marks finance agents; only they pass the finance agent check", async () => {
    const { tenantId, asOwner, shopA, tech } = await setup();
    const choices = await asOwner.query(api.stockFinanceAdmin.financeAgentChoices, { tenantId });
    const techRow = choices.find((c) => c.email === "tech@acme.ug")!;
    expect(techRow.financeAgent).toBe(false);

    await asOwner.mutation(api.stockFinanceAdmin.setFinanceAgent, { membershipId: techRow.membershipId, on: true });
    expect(await tech.as.query(api.stockFinanceAdmin.myAccess, { tenantId })).toMatchObject({ financeAgent: true });
    await expect(tech.as.run((ctx) => requireFinanceAgent(ctx, tenantId))).resolves.toBeTruthy();
    await expect(shopA.as.run((ctx) => requireFinanceAgent(ctx, tenantId))).rejects.toThrow(/Only finance agents/);

    // A reseller cannot make anyone a finance agent.
    await expect(shopA.as.mutation(api.stockFinanceAdmin.setFinanceAgent, { membershipId: techRow.membershipId, on: false })).rejects.toThrow(/role/);

    await asOwner.mutation(api.stockFinanceAdmin.setFinanceAgent, { membershipId: techRow.membershipId, on: false });
    expect(await tech.as.query(api.stockFinanceAdmin.myAccess, { tenantId })).toMatchObject({ financeAgent: false });
  });

  test("stock financiers cannot be invited or made from the staff pages", async () => {
    const { t, tenantId, asOwner, tech } = await setup();
    await expect(asOwner.mutation(api.staff.grantAccess, { tenantId, email: "friend@mail.com", role: "stock_financier" })).rejects.toThrow(/added by their shop/);
    const membershipId = await t.run(async (ctx) =>
      (await ctx.db.query("memberships").withIndex("by_user_tenant", (q) => q.eq("userId", tech.profileId).eq("tenantId", tenantId)).unique())!._id
    );
    await expect(asOwner.mutation(api.staff.changeRole, { membershipId, role: "stock_financier" })).rejects.toThrow(/added by their shop/);
  });
});
