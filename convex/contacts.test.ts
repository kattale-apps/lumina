/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { maskEmail, maskPhone, maskPhonesIn, parseContactRef, REVEAL_ALERT_PER_HOUR, REVEAL_LIMIT_PER_HOUR } from "./lib/contacts";

const modules = import.meta.glob("./**/*.*s");
type T = ReturnType<typeof convexTest>;

async function registerUser(t: T, email: string) {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email });
    const profileId = await ctx.db.insert("userProfiles", { authSubject: userId, email, displayName: email.split("@")[0], status: "active", createdAt: Date.now(), updatedAt: Date.now() });
    return { subject: `${userId}|s`, profileId };
  });
}

async function setup() {
  const t = convexTest(schema, modules);
  const owner = await registerUser(t, "owner@acme.ug");
  const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, { companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug" });
  const agentUser = await registerUser(t, "agent@acme.ug");
  await t.mutation(internal.admin.grantMembership, { tenantSlug: "acme", email: "agent@acme.ug", role: "sales_agent" });
  const otherUser = await registerUser(t, "other@acme.ug");
  await t.mutation(internal.admin.grantMembership, { tenantSlug: "acme", email: "other@acme.ug", role: "sales_agent" });
  const addCustomers = (owner: Id<"userProfiles">, n: number) =>
    t.run(async (ctx) => {
      const ids: Id<"customers">[] = [];
      for (let i = 0; i < n; i++) {
        ids.push(await ctx.db.insert("customers", {
          tenantId, name: `Customer ${i}`, phone: `+2567010${String(i).padStart(5, "0")}`, email: `c${i}@mail.ug`, type: "residential",
          status: "active", ownerUserId: owner, createdAt: Date.now(), createdBy: "test", updatedAt: Date.now()
        }));
      }
      return ids;
    });
  return {
    t, tenantId, addCustomers,
    asOwner: t.withIdentity({ subject: owner.subject }),
    agent: t.withIdentity({ subject: agentUser.subject }), agentId: agentUser.profileId,
    other: t.withIdentity({ subject: otherUser.subject })
  };
}

describe("masking", () => {
  test("numbers and emails keep only enough to recognise them", () => {
    expect(maskPhone("+256 772 123456")).toBe("0772 •••• 56");
    expect(maskPhone("0701234567")).toBe("0701 •••• 67");
    expect(maskPhone("")).toBe("");
    expect(maskEmail("john.k@gmail.com")).toBe("j•••@gmail.com");
    expect(maskPhonesIn("0772 123456 · Kampala")).toBe("0772 •••• 56 · Kampala");
    expect(parseContactRef("lead:abc")).toBeNull();
    expect(parseContactRef("spaceship:k97a0000000000000000000000000000")).toBeNull();
  });
});

describe("revealing a customer's contact details", () => {
  test("lists are masked; the owner of the record can reveal it and it is logged", async () => {
    const c = await setup();
    const [id] = await c.addCustomers(c.agentId, 1);
    const list = await c.agent.query(api.customers.listCustomers, { tenantId: c.tenantId });
    expect(list.customers[0]).toMatchObject({ phone: "0701 •••• 00", email: "c•••@mail.ug", contactRef: `customer:${id}` });
    expect(JSON.stringify(list)).not.toContain("701000000");

    expect(await c.agent.mutation(api.contacts.reveal, { ref: `customer:${id}` })).toEqual({ phone: "+256701000000", email: "c0@mail.ug" });
    // Another agent cannot open someone else's customer.
    await expect(c.other.mutation(api.contacts.reveal, { ref: `customer:${id}` })).rejects.toThrow(/not found/);
    const log = await c.t.run((ctx) => ctx.db.query("auditEvents").collect());
    expect(log.filter((e) => e.action === "contact.revealed")).toHaveLength(1);
    // The same record again within the hour is not counted twice.
    await c.agent.mutation(api.contacts.reveal, { ref: `customer:${id}` });
    expect((await c.t.run((ctx) => ctx.db.query("auditEvents").collect())).filter((e) => e.action === "contact.revealed")).toHaveLength(1);
  });

  test("many reveals in an hour alert the super admin, then are refused", async () => {
    const c = await setup();
    const ids = await c.addCustomers(c.agentId, REVEAL_LIMIT_PER_HOUR + 1);
    for (const id of ids.slice(0, REVEAL_LIMIT_PER_HOUR)) await c.agent.mutation(api.contacts.reveal, { ref: `customer:${id}` });
    await expect(c.agent.mutation(api.contacts.reveal, { ref: `customer:${ids[REVEAL_LIMIT_PER_HOUR]}` })).rejects.toThrow(/paused/);

    const alerts = await c.asOwner.query(api.contacts.alerts, { tenantId: c.tenantId });
    expect(alerts.map((a) => a.blocked).sort()).toEqual([false, true]);
    expect(alerts.find((a) => !a.blocked)!.summary).toContain(`${REVEAL_ALERT_PER_HOUR} customers`);
    // Only the super admin sees the alerts.
    expect(await c.agent.query(api.contacts.alerts, { tenantId: c.tenantId })).toEqual([]);
  });
});
