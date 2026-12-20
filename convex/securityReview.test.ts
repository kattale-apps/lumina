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
    await ctx.db.insert("userProfiles", { authSubject: userId, email, displayName: email.split("@")[0], status: "active", createdAt: Date.now(), updatedAt: Date.now() });
    return { subject: `${userId}|s` };
  });
}

describe("quarterly security review", () => {
  test("lists inactive and untrained staff, records the review, and is for the super admin only", async () => {
    const t = convexTest(schema, modules);
    const owner = await registerUser(t, "owner@acme.ug");
    const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug" });
    const agent = await registerUser(t, "agent@acme.ug");
    await t.mutation(internal.admin.grantMembership, { tenantSlug: "acme", email: "agent@acme.ug", role: "sales_agent" });
    const asOwner = t.withIdentity({ subject: owner.subject });
    const asAgent = t.withIdentity({ subject: agent.subject });

    expect(await asOwner.query(api.securityReview.due, { tenantId })).toMatchObject({ lastAt: null, overdue: true });
    const before = await asOwner.query(api.securityReview.current, { tenantId });
    expect(before.last).toBeNull();
    expect(before.superAdmins.map((s) => s.name)).toEqual(["owner"]);
    expect(before.untrained.map((s) => s.name).sort()).toEqual(["agent", "owner"]);
    expect(before.inactive.map((s) => s.name)).toContain("agent");

    await asOwner.mutation(api.securityReview.complete, { tenantId, notes: "Checked backups." });
    const after = await asOwner.query(api.securityReview.current, { tenantId });
    expect(after.last).toMatchObject({ by: "owner", notes: "Checked backups." });
    expect(after.overdue).toBe(false);
    expect((await asOwner.query(api.securityReview.due, { tenantId }))?.overdue).toBe(false);

    await expect(asAgent.query(api.securityReview.current, { tenantId })).rejects.toThrow();
    await expect(asAgent.mutation(api.securityReview.complete, { tenantId })).rejects.toThrow();
    expect(await asAgent.query(api.securityReview.due, { tenantId })).toBeNull();
  });
});
