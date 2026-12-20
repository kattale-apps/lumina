/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { TWO_STEP_ON, codeHash, sha256Hex } from "./lib/twoStep";

const modules = import.meta.glob("./**/*.*s");
type T = ReturnType<typeof convexTest>;

/** A user with a real Convex Auth session, as after a password sign-in. */
async function signedIn(t: T, email: string) {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email });
    await ctx.db.insert("userProfiles", { authSubject: userId, email, displayName: email.split("@")[0], status: "active", createdAt: Date.now(), updatedAt: Date.now() });
    const sessionId = await ctx.db.insert("authSessions", { userId, expirationTime: Date.now() + 86_400_000 });
    return { subject: `${userId}|${sessionId}`, sessionId };
  });
}

describe("two-step sign-in", () => {
  test("hashing matches standard SHA-256", () => {
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  test("while two-step is off, a super admin gets company data and is never asked for a code", async () => {
    expect(TWO_STEP_ON).toBe(false);
    const t = convexTest(schema, modules);
    const owner = await signedIn(t, "owner@acme.ug");
    const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug" });
    const asOwner = t.withIdentity({ subject: owner.subject });
    expect(await asOwner.query(api.securityReview.current, { tenantId })).toBeTruthy();
    const viewer = await asOwner.query(api.users.viewerContext, {});
    expect(viewer.state === "active" && viewer.twoStep).toBeNull();
    expect(await asOwner.mutation(api.twoStep.start, {})).toEqual({ sent: false });
  });

  // These two run again once TWO_STEP_ON is set back to true.
  test.skipIf(!TWO_STEP_ON)("a super admin's session needs the code before company data; a sales agent's does not", async () => {
    const t = convexTest(schema, modules);
    const owner = await signedIn(t, "owner@acme.ug");
    const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug" });
    const agent = await signedIn(t, "agent@acme.ug");
    await t.mutation(internal.admin.grantMembership, { tenantSlug: "acme", email: "agent@acme.ug", role: "sales_agent" });
    const asOwner = t.withIdentity({ subject: owner.subject });
    const asAgent = t.withIdentity({ subject: agent.subject });

    await expect(asOwner.query(api.securityReview.current, { tenantId })).rejects.toThrow(/sign-in code/);
    const before = await asOwner.query(api.users.viewerContext, {});
    expect(before.state === "active" && before.twoStep).toEqual({ to: "o•••@acme.ug" });
    expect(await asAgent.query(api.customers.listCustomers, { tenantId })).toBeTruthy();

    // The code as the action would store it (the action itself sends it by email or SMS).
    const check = await t.run((ctx) => ctx.db.query("twoStepChecks").first());
    expect(check).toBeNull();
    await asOwner.mutation(api.twoStep.start, {}).catch(() => undefined);
    const created = await t.run((ctx) => ctx.db.query("twoStepChecks").first());
    expect(created?.login).toBe("owner@acme.ug");
    await t.mutation(internal.twoStep.saveCode, { checkId: created!._id, codeHash: codeHash("123456", owner.sessionId), expiresAt: Date.now() + 600_000 });

    await expect(asOwner.mutation(api.twoStep.verify, { code: "000000" })).rejects.toThrow(/not right/);
    expect(await asOwner.mutation(api.twoStep.verify, { code: "123456" })).toEqual({ ok: true });
    expect(await asOwner.query(api.securityReview.current, { tenantId })).toBeTruthy();
    const after = await asOwner.query(api.users.viewerContext, {});
    expect(after.state === "active" && after.twoStep).toBeNull();
  });

  test.skipIf(!TWO_STEP_ON)("five wrong codes use the code up", async () => {
    const t = convexTest(schema, modules);
    const owner = await signedIn(t, "owner@acme.ug");
    await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug" });
    const asOwner = t.withIdentity({ subject: owner.subject });
    await asOwner.mutation(api.twoStep.start, {}).catch(() => undefined);
    const created = await t.run((ctx) => ctx.db.query("twoStepChecks").first());
    await t.mutation(internal.twoStep.saveCode, { checkId: created!._id, codeHash: codeHash("123456", owner.sessionId), expiresAt: Date.now() + 600_000 });
    for (let i = 0; i < 5; i++) await expect(asOwner.mutation(api.twoStep.verify, { code: "111111" })).rejects.toThrow();
    await expect(asOwner.mutation(api.twoStep.verify, { code: "123456" })).rejects.toThrow(/expired or was used up/);
  });
});
