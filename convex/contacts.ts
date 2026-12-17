/**
 * Revealing a customer's phone number and email to staff (data loss prevention).
 * See convex/lib/contacts.ts: lists carry masked contacts and a reference; this is the only
 * way to the full details, and every use is in the audit log.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { requireTenantMembership } from "./lib/auth";
import { inScope, scopeForMembership } from "./lib/brandAccess";
import { canAccessOwned, CRM_READERS } from "./lib/crm";
import {
  ALERT_ACTION,
  BLOCKED_ACTION,
  HOUR_MS,
  maskPhone,
  parseContactRef,
  REVEAL_ACTION,
  REVEAL_ALERT_PER_HOUR,
  REVEAL_LIMIT_PER_HOUR,
  type ContactKind
} from "./lib/contacts";
import { LEAD_VIEWERS } from "./leads";
import { ORDER_ADMINS } from "./shop";
import { CUSTOMER_ISSUE_HANDLERS } from "./support";

type Found = { tenantId: Id<"tenants">; name: string; phone: string | null; email: string | null; entityType: string };

const NOT_FOUND = "That record was not found, or you cannot see it.";
export const TOO_MANY =
  "You have opened a lot of customer numbers in the last hour, so more are paused for now. Try again later, or ask the super admin.";

/** Loads the record and checks the signed-in person may see it; returns its contact details. */
async function load(ctx: MutationCtx, kind: ContactKind, id: string): Promise<Found & { profile: Doc<"userProfiles"> }> {
  switch (kind) {
    case "customer": {
      const docId = ctx.db.normalizeId("customers", id);
      const c = docId ? await ctx.db.get(docId) : null;
      if (!c) throw new ConvexError(NOT_FOUND);
      const { membership, profile } = await requireTenantMembership(ctx, c.tenantId, CRM_READERS);
      if (!(await canAccessOwned(ctx, membership, profile, c.ownerUserId))) throw new ConvexError(NOT_FOUND);
      return { tenantId: c.tenantId, name: c.name, phone: c.phone, email: c.email ?? null, entityType: "customer", profile };
    }
    case "lead": {
      const docId = ctx.db.normalizeId("quoteRequests", id);
      const r = docId ? await ctx.db.get(docId) : null;
      if (!r) throw new ConvexError(NOT_FOUND);
      const { profile } = await requireTenantMembership(ctx, r.tenantId, LEAD_VIEWERS);
      return { tenantId: r.tenantId, name: r.name, phone: r.phone, email: r.email ?? null, entityType: "quoteRequest", profile };
    }
    case "item": {
      const docId = ctx.db.normalizeId("itemRequests", id);
      const r = docId ? await ctx.db.get(docId) : null;
      if (!r) throw new ConvexError(NOT_FOUND);
      const { profile } = await requireTenantMembership(ctx, r.tenantId, LEAD_VIEWERS);
      return { tenantId: r.tenantId, name: r.name, phone: r.phone, email: r.email ?? null, entityType: "itemRequest", profile };
    }
    case "issue": {
      const docId = ctx.db.normalizeId("productIssues", id);
      const r = docId ? await ctx.db.get(docId) : null;
      if (!r) throw new ConvexError(NOT_FOUND);
      const { membership, profile } = await requireTenantMembership(ctx, r.tenantId, CUSTOMER_ISSUE_HANDLERS);
      if (!inScope(await scopeForMembership(ctx, membership), r)) throw new ConvexError(NOT_FOUND);
      const account = await ctx.db.get(r.customerAccountId);
      return { tenantId: r.tenantId, name: account?.name ?? "Customer", phone: account?.phone ?? null, email: null, entityType: "productIssue", profile };
    }
    case "order": {
      const docId = ctx.db.normalizeId("shopOrders", id);
      const o = docId ? await ctx.db.get(docId) : null;
      if (!o) throw new ConvexError(NOT_FOUND);
      const { profile } = await requireTenantMembership(ctx, o.tenantId, ORDER_ADMINS);
      return { tenantId: o.tenantId, name: o.customerName, phone: o.customerPhone, email: null, entityType: "shopOrder", profile };
    }
  }
}

/**
 * The full phone number and email behind a masked contact. Logged; the same record again within
 * the hour is not counted twice. Over REVEAL_ALERT_PER_HOUR distinct reveals in an hour the super
 * admin is alerted; over REVEAL_LIMIT_PER_HOUR further reveals are refused for the rest of the hour.
 */
export const reveal = mutation({
  args: { ref: v.string() },
  handler: async (ctx, args) => {
    const parsed = parseContactRef(args.ref);
    if (!parsed) throw new ConvexError(NOT_FOUND);
    const found = await load(ctx, parsed.kind, parsed.id);
    const { profile } = found;
    const now = Date.now();

    const recent = await ctx.db
      .query("auditEvents")
      .withIndex("by_actor_time", (q) => q.eq("actorSubject", profile.authSubject).gte("occurredAt", now - HOUR_MS))
      .take(1000);
    const reveals = recent.filter((e) => e.action === REVEAL_ACTION);
    const contact = { phone: found.phone, email: found.email };
    if (reveals.some((e) => e.entityType === found.entityType && e.entityId === parsed.id)) return contact;

    if (reveals.length >= REVEAL_LIMIT_PER_HOUR) {
      if (!recent.some((e) => e.action === BLOCKED_ACTION)) {
        await recordAudit(ctx, profile, {
          tenantId: found.tenantId,
          action: BLOCKED_ACTION,
          entityType: "userProfile",
          entityId: profile._id,
          summary: `${profile.displayName} was stopped from opening more customer numbers after ${reveals.length} in one hour.`
        });
      }
      throw new ConvexError(TOO_MANY);
    }

    await recordAudit(ctx, profile, {
      tenantId: found.tenantId,
      action: REVEAL_ACTION,
      entityType: found.entityType,
      entityId: parsed.id,
      summary: `${profile.displayName} opened the contact details of ${found.name} (${maskPhone(found.phone)}).`
    });
    if (reveals.length + 1 === REVEAL_ALERT_PER_HOUR) {
      await recordAudit(ctx, profile, {
        tenantId: found.tenantId,
        action: ALERT_ACTION,
        entityType: "userProfile",
        entityId: profile._id,
        summary: `${profile.displayName} opened ${REVEAL_ALERT_PER_HOUR} customers' contact details within one hour.`
      });
    }
    return contact;
  }
});

/** Super admin: alerts of many contacts opened, or reveals stopped, in the last 7 days. */
export const alerts = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { membership } = await requireTenantMembership(ctx, args.tenantId);
    if (membership.role !== "super_admin") return [];
    const since = Date.now() - 7 * 24 * HOUR_MS;
    const events = await ctx.db
      .query("auditEvents")
      .withIndex("by_tenant_time", (q) => q.eq("tenantId", args.tenantId).gte("occurredAt", since))
      .order("desc")
      .take(2000);
    return events
      .filter((e) => e.action === ALERT_ACTION || e.action === BLOCKED_ACTION)
      .slice(0, 10)
      .map((e) => ({ id: e._id, at: e.occurredAt, summary: e.summary, blocked: e.action === BLOCKED_ACTION }));
  }
});
