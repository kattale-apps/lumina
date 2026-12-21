/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
type T = ReturnType<typeof convexTest>;

async function registerUser(t: T, email: string) {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email });
    await ctx.db.insert("userProfiles", { authSubject: userId, email, displayName: email.split("@")[0], status: "active", createdAt: 1, updatedAt: 1 });
    return { subject: `${userId}|test-session` };
  });
}

async function setup() {
  const t = convexTest(schema, modules);
  const owner = await registerUser(t, "owner@acme.ug");
  const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug" });
  const asOwner = t.withIdentity({ subject: owner.subject });
  await asOwner.mutation(api.estimator.updateEstimatorSettings, { tenantId, enabled: true, tariffPerKwh: 800 });
  return { t, tenantId, asOwner };
}

beforeEach(() => {
  vi.stubEnv("PESAPAL_SANDBOX_CONSUMER_KEY", "key");
  vi.stubEnv("PESAPAL_SANDBOX_CONSUMER_SECRET", "secret");
  vi.stubEnv("PESAPAL_SANDBOX_IPN_ID", "ipn-1");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Checkout placeholders (Coming soon)", () => {
  test("adds one placeholder per button and provider, in test mode and switched off; safe to run again", async () => {
    const { t, tenantId } = await setup();
    const first = await t.mutation(internal.payments.addPlaceholders, { slug: "acme" });
    expect(first.added).toEqual([
      "Pay in full: Pesapal",
      "Pay in full: MicroPay",
      "Pay in instalments: Pesapal",
      "Pay in instalments: MicroPay",
      "Pay as you use: PayPlug",
      "Save up for it: 7Hills SACCO",
      "Save up for it: Solar Switch App wallet"
    ]);
    expect((await t.mutation(internal.payments.addPlaceholders, { slug: "acme" })).added).toEqual([]);
    const rows = await t.run((ctx) => ctx.db.query("paymentOptions").collect());
    expect(rows).toHaveLength(7);
    for (const row of rows) expect(row).toMatchObject({ tenantId, mode: "sandbox", enabled: false, comingSoon: true, name: row.connector === "solar_switch_wallet" ? "Save in app" : "By MoMo, by card" });
    expect(rows.find((r) => r.connector === "sevenhills_sacco")?.description).toMatch(/Solar Switch App wallet/);
  });

  test("placeholders alone make no payment step; beside a live option they show greyed out, in colour, and cannot be used", async () => {
    const { t, tenantId, asOwner } = await setup();
    await t.mutation(internal.payments.addPlaceholders, { slug: "acme" });
    expect((await t.query(api.payments.checkoutOptions, {})).categories).toEqual([]);

    const { optionId: kattale } = await asOwner.mutation(api.payments.saveOption, {
      tenantId, category: "kattale", connector: "pesapal", mode: "sandbox", name: "By card, by MoMo", accountsOnly: false, terms: "Non-refundable.", questions: []
    });
    await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId: kattale, enabled: true });
    const shown = (await t.query(api.payments.checkoutOptions, {})).categories;
    expect(shown.map((c) => c.category)).toEqual(["full", "instalments", "payg", "wallet", "kattale"]);
    const full = shown.find((c) => c.category === "full")!.options;
    expect(full.map((o) => [o.providerName, o.comingSoon, o.color])).toEqual([
      ["Pesapal", true, "#1d64c4"],
      ["MicroPay", true, "#c2570c"]
    ]);
    expect(shown.find((c) => c.category === "kattale")!.options[0]).toMatchObject({ comingSoon: false, color: "#1d64c4" });

    // A placeholder of a provider not connected can never be switched on or used to pay.
    const micropay = full[1].id;
    await expect(asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId: micropay, enabled: true })).rejects.toThrow(/not connected yet/);
    // Pesapal is connected for Pay in full: its placeholder can go live once switched on.
    await asOwner.mutation(api.payments.setOptionEnabled, { tenantId, optionId: full[0].id, enabled: true });
    const live = (await t.query(api.payments.checkoutOptions, {})).categories.find((c) => c.category === "full")!.options;
    expect(live.map((o) => [o.providerName, o.comingSoon])).toEqual([["Pesapal", false], ["MicroPay", true]]);
  });

  test("the super admin can add or change a placeholder; Pesapal is not placeable where it is neither live nor Coming soon", async () => {
    const { t, tenantId, asOwner } = await setup();
    const { optionId } = await asOwner.mutation(api.payments.saveOption, {
      tenantId, category: "full", connector: "pesapal", mode: "sandbox", name: "Mobile money or card", accountsOnly: false, terms: "Soon.", questions: [], comingSoon: true
    });
    await asOwner.mutation(api.payments.saveOption, {
      tenantId, optionId, category: "full", connector: "pesapal", mode: "sandbox", name: "Card or MoMo", accountsOnly: false, terms: "Soon.", questions: [], comingSoon: false
    });
    expect(await t.run((ctx) => ctx.db.get(optionId))).toMatchObject({ name: "Card or MoMo", comingSoon: false, enabled: false });
    await expect(
      asOwner.mutation(api.payments.saveOption, { tenantId, category: "payg", connector: "pesapal", mode: "sandbox", name: "X", accountsOnly: true, terms: "T", questions: [] })
    ).rejects.toThrow(/cannot be used for "Pay as you use"/);
  });
});
