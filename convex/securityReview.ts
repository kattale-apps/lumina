/**
 * The quarterly security review (data protection policy: access review every 3 months).
 *
 * The super admin opens a checklist the app fills in from its own records: staff who have not
 * been active for a while, who holds super admin rights, who opened the most customer contacts,
 * who has not passed the data protection module, and whether the automatic deletions are keeping
 * up. They act on it (remove roles on Staff & roles) and press "Review done", which is recorded in
 * the audit log with the figures at that moment: the evidence that the review took place.
 */
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { requireTenantMembership } from "./lib/auth";
import { ALERT_ACTION, BLOCKED_ACTION, REVEAL_ACTION } from "./lib/contacts";

const DAY = 24 * 60 * 60 * 1000;
/** A review is due this long after the last one. */
export const REVIEW_EVERY_DAYS = 90;
/** Staff with nothing in the audit log for this long are listed as inactive. */
export const INACTIVE_DAYS = 60;
export const REVIEW_ACTION = "security.review_completed";
const DATA_MODULE = "m5";

async function lastReview(ctx: QueryCtx, tenantId: Id<"tenants">) {
  const e = await ctx.db
    .query("auditEvents")
    .withIndex("by_entity", (q) => q.eq("entityType", "securityReview").eq("entityId", tenantId))
    .order("desc")
    .first();
  if (!e) return null;
  const by = e.actorUserId ? await ctx.db.get(e.actorUserId) : null;
  return { at: e.occurredAt, by: by?.displayName ?? "Someone", notes: (e.metadata as { notes?: string } | undefined)?.notes ?? null };
}

/** Everything the review checks, as it stands now. */
async function findings(ctx: QueryCtx, tenantId: Id<"tenants">) {
  const now = Date.now();
  const members = await ctx.db.query("memberships").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect();
  const passedData = new Set(
    (await ctx.db.query("academyAttempts").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect())
      .filter((a) => a.moduleKey === DATA_MODULE && a.passed)
      .map((a) => a.userId as string)
  );

  const staff = [];
  for (const m of members) {
    if (m.status !== "active") continue;
    const person = await ctx.db.get(m.userId);
    if (!person) continue;
    const last = await ctx.db
      .query("auditEvents")
      .withIndex("by_actor_time", (q) => q.eq("actorSubject", person.authSubject))
      .order("desc")
      .first();
    staff.push({
      userId: m.userId,
      name: person.displayName || person.email || "Unnamed",
      role: m.role as string,
      lastActive: last?.occurredAt ?? null,
      passedDataModule: passedData.has(m.userId)
    });
  }
  const inactive = staff.filter((s) => s.lastActive === null || s.lastActive < now - INACTIVE_DAYS * DAY);
  const superAdmins = staff.filter((s) => s.role === "super_admin");
  const untrained = staff.filter((s) => !s.passedDataModule);

  // Customer contacts opened in the last 90 days, per person.
  const events = await ctx.db
    .query("auditEvents")
    .withIndex("by_tenant_time", (q) => q.eq("tenantId", tenantId).gte("occurredAt", now - REVIEW_EVERY_DAYS * DAY))
    .order("desc")
    .take(8000);
  const opened = new Map<string, number>();
  let alerts = 0;
  let blocks = 0;
  for (const e of events) {
    if (e.action === REVEAL_ACTION && e.actorUserId) opened.set(e.actorUserId, (opened.get(e.actorUserId) ?? 0) + 1);
    if (e.action === ALERT_ACTION) alerts++;
    if (e.action === BLOCKED_ACTION) blocks++;
  }
  const topOpeners = [];
  for (const [userId, count] of [...opened.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)) {
    const p = await ctx.db.get(userId as Id<"userProfiles">);
    topOpeners.push({ name: p?.displayName ?? "Unknown", count });
  }

  // The automatic deletions: nothing should be left past its period (with a day's margin).
  const staleSignUps = (await ctx.db.query("userProfiles").withIndex("by_pending", (q) => q.eq("pendingVerification", true)).take(200))
    .filter((p) => p.createdAt < now - 2 * 60 * 60 * 1000).length;
  const staleVisits = (await ctx.db.query("visitorEvents").withIndex("by_time", (q) => q.lt("at", now - 91 * DAY)).take(200))
    .filter((e) => !e.userId && e.tenantId === tenantId).length;

  return {
    staffCount: staff.length,
    inactive,
    superAdmins,
    untrained,
    contacts: { opened: [...opened.values()].reduce((a, b) => a + b, 0), alerts, blocks, topOpeners },
    retention: { staleSignUps, staleVisits, ok: staleSignUps === 0 && staleVisits === 0 }
  };
}

/** Super admin: the review checklist, and when the last review was done. */
export const current = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    const last = await lastReview(ctx, args.tenantId);
    const dueAt = last ? last.at + REVIEW_EVERY_DAYS * 24 * 60 * 60 * 1000 : null;
    return {
      last,
      dueAt,
      overdue: dueAt === null || dueAt < Date.now(),
      inactiveDays: INACTIVE_DAYS,
      ...(await findings(ctx, args.tenantId))
    };
  }
});

/** Super admin: is a review due? For the reminder on the workspace home. */
export const due = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { membership } = await requireTenantMembership(ctx, args.tenantId);
    if (membership.role !== "super_admin") return null;
    const last = await lastReview(ctx, args.tenantId);
    const dueAt = last ? last.at + REVIEW_EVERY_DAYS * 24 * 60 * 60 * 1000 : null;
    return { lastAt: last?.at ?? null, dueAt, overdue: dueAt === null || dueAt < Date.now() };
  }
});

/** Super admin: records that the review was done, with the figures as they stood. */
export const complete = mutation({
  args: { tenantId: v.id("tenants"), notes: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { profile } = await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    const f = await findings(ctx, args.tenantId);
    const notes = args.notes?.trim().slice(0, 2000) || undefined;
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: REVIEW_ACTION,
      entityType: "securityReview",
      entityId: args.tenantId,
      summary: `${profile.displayName} completed the quarterly security review: ${f.staffCount} staff, ${f.inactive.length} inactive, ${f.superAdmins.length} super admin(s), ${f.untrained.length} without data protection training, ${f.contacts.opened} contact openings, ${f.contacts.alerts} alert(s).`,
      metadata: {
        notes,
        staff: f.staffCount,
        inactive: f.inactive.map((s) => s.name),
        superAdmins: f.superAdmins.map((s) => s.name),
        untrained: f.untrained.map((s) => s.name),
        contacts: f.contacts,
        retention: f.retention
      }
    });
    return { ok: true };
  }
});
