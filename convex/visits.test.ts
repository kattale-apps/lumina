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
      authSubject: userId, email, displayName: email.split("@")[0], status: "active", createdAt: Date.now(), updatedAt: Date.now()
    });
    return { subject: `${userId}|test-session`, profileId };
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

const ID = "0f7a3c2e-9b1d-4c55-8e2a-1234567890ab";
const visitorRows = async (asOwner: ReturnType<T["withIdentity"]>, tenantId: string, extra: Record<string, unknown> = {}) =>
  (await asOwner.query(api.activityLog.activity, { tenantId: tenantId as never, category: "visitors", paginationOpts: { numItems: 50, cursor: null }, ...extra })).page;

describe("visitor tracking", () => {
  test("a visitor's history before sign-up shows under their name once they sign in; staff are not tracked", async () => {
    const { t, tenantId, asOwner } = await setup();
    await t.mutation(api.visits.record, { visitorId: ID, kind: "page", path: "/shop", device: "Chrome on Android" });
    // The same thing again within a minute is not recorded twice; bad ids and kinds are ignored.
    await t.mutation(api.visits.record, { visitorId: ID, kind: "page", path: "/shop" });
    expect(await t.mutation(api.visits.record, { visitorId: "x", kind: "page" })).toEqual({ recorded: false });
    expect(await t.mutation(api.visits.record, { visitorId: ID, kind: "signed_in" })).toEqual({ recorded: false });
    await t.mutation(api.visits.record, { visitorId: ID, kind: "estimate", label: "about 4 kWh a day" });

    let rows = await visitorRows(asOwner, tenantId);
    expect(rows.map((r) => r.summary)).toEqual(["Checked their power needs: about 4 kWh a day", "Opened a page (/shop)"]);
    expect(rows[0]).toMatchObject({ by: "Visitor 0f7a3c", byRole: "visitor", visitorId: ID });

    const buyer = await registerUser(t, "buyer@mail.com");
    const asBuyer = t.withIdentity({ subject: buyer.subject });
    expect(await asBuyer.mutation(api.visits.link, { visitorId: ID })).toEqual({ linked: true });
    expect(await asBuyer.mutation(api.visits.link, { visitorId: ID })).toEqual({ linked: false });
    rows = await visitorRows(asOwner, tenantId);
    expect(rows.map((r) => [r.label, r.by])).toEqual([["Signed up", "buyer"], ["Checked their power needs", "buyer"], ["Opened a page", "buyer"]]);
    expect(await visitorRows(asOwner, tenantId, { visitorId: ID })).toHaveLength(3);

    // Staff browsing the shop are not tracked here.
    expect(await asOwner.mutation(api.visits.record, { visitorId: "1f7a3c2e-9b1d-4c55-8e2a-1234567890ab", kind: "page", path: "/shop" })).toEqual({ recorded: false });
    await expect(asBuyer.query(api.activityLog.activity, { tenantId, category: "visitors", paginationOpts: { numItems: 5, cursor: null } })).rejects.toThrow();
  });
});
