/**
 * After-sales support by brand.
 *
 * A brand manager lists their technicians' WhatsApp numbers. A customer who has a problem with a
 * product they ordered reports it from "My orders": the problem is recorded for the brand's team
 * and the customer's WhatsApp opens to the brand's next technician (they take turns), with the
 * product, order and warranty written in. A brand without technicians falls back to customer care.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { contactRef, maskPhone } from "./lib/contacts";
import { findViewerProfile, requireTenantMembership } from "./lib/auth";
import { inScope, scopeForMembership } from "./lib/brandAccess";
import { requireText } from "./lib/validation";
import { whatsappDigits } from "./lib/whatsapp";

const MAX_TECHNICIANS = 20;
const MAX_ISSUES_PER_DAY = 10;
const DAY = 24 * 60 * 60 * 1000;
/** Staff who see customers' product problems: each for their own brands (admins for all). */
export const ISSUE_VIEWERS = ["super_admin", "brand_manager", "sales_manager", "sales_agent", "technician"] as const;
/** Of those, Solar Switch's own staff, who may see and open the customer's details. */
export const CUSTOMER_ISSUE_HANDLERS = ["super_admin", "sales_manager", "sales_agent", "technician"] as const;

const reference = (id: string) => id.slice(-6).toUpperCase();

async function membershipOf(ctx: QueryCtx, tenantId: Id<"tenants">, userId: Id<"userProfiles">) {
  return await ctx.db
    .query("memberships")
    .withIndex("by_user_tenant", (q) => q.eq("userId", userId).eq("tenantId", tenantId))
    .unique();
}

/**
 * The brand manager whose support numbers are being read or changed: the caller when they are a
 * brand manager, or any brand manager for the super admin.
 */
async function supportOwner(ctx: QueryCtx, tenantId: Id<"tenants">, ownerUserId: Id<"userProfiles"> | undefined) {
  const { profile, membership } = await requireTenantMembership(ctx, tenantId, ["super_admin", "brand_manager"]);
  const owner = membership.role === "brand_manager" ? membership : ownerUserId ? await membershipOf(ctx, tenantId, ownerUserId) : null;
  if (membership.role === "brand_manager" && ownerUserId && ownerUserId !== profile._id) {
    throw new ConvexError("You can only set your own team's support numbers.");
  }
  if (!owner || owner.role !== "brand_manager") throw new ConvexError("Choose a brand manager.");
  return { profile, owner, isAdmin: membership.role === "super_admin" };
}

async function supportRow(ctx: QueryCtx, tenantId: Id<"tenants">, ownerUserId: Id<"userProfiles">) {
  return await ctx.db
    .query("brandSupport")
    .withIndex("by_tenant_owner", (q) => q.eq("tenantId", tenantId).eq("ownerUserId", ownerUserId))
    .unique();
}

const numberView = (t: Doc<"brandSupport">["technicians"][number]) => ({
  name: t.name,
  number: t.number,
  userId: t.userId ?? null,
  active: Boolean(t.active)
});

/** A brand manager's technicians' numbers (with which are active), and the technicians in their team. */
export const getSupport = query({
  args: { tenantId: v.id("tenants"), ownerUserId: v.optional(v.id("userProfiles")) },
  handler: async (ctx, args) => {
    const { owner, isAdmin } = await supportOwner(ctx, args.tenantId, args.ownerUserId);
    const row = await supportRow(ctx, args.tenantId, owner.userId);
    const scope = await scopeForMembership(ctx, owner);
    const team = await ctx.db
      .query("memberships")
      .withIndex("by_tenant_manager", (q) => q.eq("tenantId", args.tenantId).eq("managerUserId", owner.userId))
      .collect();
    const technicians = [];
    for (const m of team) {
      if (m.role !== "technician" || m.status !== "active") continue;
      const p = await ctx.db.get(m.userId);
      if (p) technicians.push({ userId: p._id, name: p.displayName || p.email || "Technician" });
    }
    return {
      // The super admin activates numbers; a brand manager sees whether theirs are active yet.
      canActivate: isAdmin,
      brands: scope ? [...scope].sort() : [],
      numbers: (row?.technicians ?? []).map(numberView),
      team: technicians.sort((a, b) => a.name.localeCompare(b.name))
    };
  }
});

/**
 * Replaces a brand team's technician numbers. A brand manager's new or changed numbers wait for the
 * super admin to activate them (an unchanged number keeps its state); numbers the super admin
 * enters are active unless they untick them. An empty list sends customers to customer care.
 */
export const setSupport = mutation({
  args: {
    tenantId: v.id("tenants"),
    ownerUserId: v.optional(v.id("userProfiles")),
    technicians: v.array(v.object({
      name: v.string(),
      number: v.string(),
      userId: v.optional(v.id("userProfiles")),
      // Super admin only; ignored for a brand manager.
      active: v.optional(v.boolean())
    }))
  },
  handler: async (ctx, args) => {
    const { profile, owner, isAdmin } = await supportOwner(ctx, args.tenantId, args.ownerUserId);
    if (args.technicians.length > MAX_TECHNICIANS) throw new ConvexError(`At most ${MAX_TECHNICIANS} numbers.`);
    const row = await supportRow(ctx, args.tenantId, owner.userId);
    const before = new Map((row?.technicians ?? []).map((t) => [t.number, t]));
    const now = Date.now();
    const seen = new Set<string>();
    const technicians = [];
    for (const [i, t] of args.technicians.entries()) {
      const number = whatsappDigits(t.number);
      if (!number) throw new ConvexError(`Number ${i + 1}: enter a valid phone number, e.g. +256 700 000000.`);
      if (seen.has(number)) throw new ConvexError(`Number ${i + 1} is already in the list.`);
      seen.add(number);
      if (t.userId) {
        const m = await membershipOf(ctx, args.tenantId, t.userId);
        if (!m || m.status !== "active" || m.role !== "technician" || m.managerUserId !== owner.userId) {
          throw new ConvexError(`Number ${i + 1}: choose a technician in this team.`);
        }
      }
      const name = t.name.trim() || (t.userId ? (await ctx.db.get(t.userId))?.displayName ?? "" : "");
      if (!name) throw new ConvexError(`Number ${i + 1}: give it a name, e.g. the technician's name.`);
      const previous = before.get(number);
      const active = isAdmin ? t.active ?? true : Boolean(previous?.active);
      technicians.push({
        name: name.slice(0, 60),
        number,
        userId: t.userId,
        active,
        activatedAt: active ? (previous?.active ? previous.activatedAt : now) : undefined
      });
    }
    const fields = { technicians, updatedAt: now, updatedBy: profile.authSubject };
    const id = row
      ? (await ctx.db.patch(row._id, fields), row._id)
      : await ctx.db.insert("brandSupport", { tenantId: args.tenantId, ownerUserId: owner.userId, turn: 0, ...fields });
    const waiting = technicians.filter((t) => !t.active).length;
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "support.numbers_set",
      entityType: "brandSupport",
      entityId: id,
      summary: `${technicians.length} technician WhatsApp number(s) for customer support${waiting ? `, ${waiting} waiting for activation` : ""}.`
    });
    return { count: technicians.length, waiting };
  }
});

/** The super admin activates (or deactivates) one technician number for customers' problems. */
export const setNumberActive = mutation({
  args: { tenantId: v.id("tenants"), ownerUserId: v.id("userProfiles"), number: v.string(), active: v.boolean() },
  handler: async (ctx, args) => {
    const { profile } = await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    const row = await supportRow(ctx, args.tenantId, args.ownerUserId);
    const number = whatsappDigits(args.number);
    const index = row && number ? row.technicians.findIndex((t) => t.number === number) : -1;
    if (!row || index < 0) throw new ConvexError("That number is not in this team's list.");
    const current = row.technicians[index];
    if (Boolean(current.active) === args.active) return { changed: false };
    const technicians = row.technicians.map((t, i) =>
      i === index ? { ...t, active: args.active, activatedAt: args.active ? Date.now() : undefined } : t
    );
    await ctx.db.patch(row._id, { technicians, updatedAt: Date.now(), updatedBy: profile.authSubject });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: args.active ? "support.number_activated" : "support.number_deactivated",
      entityType: "brandSupport",
      entityId: row._id,
      summary: `${current.name} (+${current.number}) ${args.active ? "activated" : "deactivated"} for customers' product problems.`
    });
    return { changed: true };
  }
});

/** Super admin: every brand manager's support numbers, with how many wait for activation. */
export const supportOverview = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    const managers = await ctx.db
      .query("memberships")
      .withIndex("by_tenant_role", (q) => q.eq("tenantId", args.tenantId).eq("role", "brand_manager"))
      .collect();
    const out = [];
    for (const m of managers) {
      if (m.status !== "active") continue;
      const p = await ctx.db.get(m.userId);
      const row = await supportRow(ctx, args.tenantId, m.userId);
      const scope = await scopeForMembership(ctx, m);
      const numbers = (row?.technicians ?? []).map(numberView);
      out.push({
        userId: m.userId,
        name: p?.displayName || p?.email || "Brand manager",
        brands: scope ? [...scope].sort() : [],
        numbers,
        waiting: numbers.filter((n) => !n.active).length
      });
    }
    return out.sort((a, b) => b.waiting - a.waiting || a.name.localeCompare(b.name));
  }
});

/** The company whose public side is open, its customer care number, and the signed-in customer. */
async function customerContext(ctx: QueryCtx) {
  const settings = await ctx.db
    .query("publicEstimatorSettings")
    .withIndex("by_enabled", (q) => q.eq("enabled", true))
    .first();
  const tenant = settings ? await ctx.db.get(settings.tenantId) : null;
  const viewer = await findViewerProfile(ctx);
  const profile = viewer?.profile && viewer.profile.status === "active" ? viewer.profile : null;
  const account = profile
    ? await ctx.db.query("customerAccounts").withIndex("by_user", (q) => q.eq("userId", profile._id)).first()
    : null;
  return { settings, tenant: tenant?.status === "active" ? tenant : null, profile, account };
}

/**
 * The brand team covering this brand that has active (super-admin-activated) technician numbers,
 * with those numbers. Read only.
 */
export async function activeSupportFor(ctx: QueryCtx, tenantId: Id<"tenants">, brand: string) {
  const rows = await ctx.db.query("brandSupport").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect();
  for (const row of rows) {
    const active = row.technicians.filter((t) => t.active);
    if (active.length === 0) continue;
    const owner = await membershipOf(ctx, tenantId, row.ownerUserId);
    if (!owner || owner.status !== "active" || owner.role !== "brand_manager") continue;
    if (!inScope(await scopeForMembership(ctx, owner), { brand })) continue;
    return { row, active };
  }
  return null;
}

/** The next active technician of the brand team covering this brand (they take turns), if any. */
async function nextTechnician(ctx: MutationCtx, tenantId: Id<"tenants">, brand: string) {
  const found = await activeSupportFor(ctx, tenantId, brand);
  if (!found) return null;
  const technician = found.active[found.row.turn % found.active.length];
  await ctx.db.patch(found.row._id, { turn: found.row.turn + 1 });
  return { name: technician.name, number: technician.number, userId: technician.userId };
}

/**
 * A customer reports a problem with a product from one of their orders. Records it for the brand's
 * team and returns the WhatsApp number to send it to (the brand's next technician, else customer
 * care) with the message written in.
 */
export const reportIssue = mutation({
  args: { orderId: v.id("shopOrders"), productId: v.id("products"), description: v.string() },
  handler: async (ctx, args) => {
    const { settings, tenant, profile, account } = await customerContext(ctx);
    if (!profile) throw new ConvexError("Please sign in first.");
    if (!account || !tenant || account.tenantId !== tenant._id) throw new ConvexError("Only customers with an account can report a problem.");
    const order = await ctx.db.get(args.orderId);
    if (!order || order.customerAccountId !== account._id) throw new ConvexError("Order not found.");
    const item = order.items.find((i) => i.productId === args.productId);
    if (!item) throw new ConvexError("That product is not in this order.");
    if (order.status === "cancelled") throw new ConvexError("This order was cancelled.");
    const description = requireText(args.description, "What is wrong", 1000);

    const now = Date.now();
    const recent = await ctx.db
      .query("productIssues")
      .withIndex("by_customer_time", (q) => q.eq("customerAccountId", account._id).gte("createdAt", now - DAY))
      .collect();
    if (recent.length >= MAX_ISSUES_PER_DAY) throw new ConvexError("You have reported many problems today. Please call us.");

    const technician = await nextTechnician(ctx, tenant._id, item.brand);
    const care = settings?.supportWhatsappNumber ?? settings?.whatsappNumber ?? null;
    const sentTo = technician ?? (care ? { name: `${tenant.name} customer care`, number: care } : undefined);

    const issueId = await ctx.db.insert("productIssues", {
      tenantId: tenant._id,
      customerAccountId: account._id,
      orderId: order._id,
      productId: item.productId,
      productName: item.name,
      brand: item.brand,
      model: item.model,
      description,
      status: "open",
      sentTo,
      createdAt: now,
      updatedAt: now
    });
    const product = await ctx.db.get(item.productId);
    const ordered = new Date(order.createdAt).toISOString().slice(0, 10);
    const text = [
      `Hello${technician ? ` ${technician.name}` : ""}, I need help with a ${item.brand} product I bought from ${tenant.name}.`,
      "",
      `Product: ${item.name} (${item.brand} ${item.model})`,
      `Ordered: ${ordered}, order ${reference(order._id)}`,
      product?.warrantyMonths ? `Warranty: ${product.warrantyMonths} months` : "",
      `Problem: ${description}`,
      "",
      `Name: ${account.name}`,
      `Phone: ${account.phone ?? order.customerPhone}`,
      `Reference: ${reference(issueId)}`
    ].filter((line, i, all) => line !== "" || all[i - 1] !== "").join("\n");
    return { issueId, reference: reference(issueId), whatsapp: sentTo?.number ?? null, sentToName: sentTo?.name ?? null, text };
  }
});

/** The signed-in customer's reported problems and where each stands. */
export const myIssues = query({
  args: {},
  handler: async (ctx) => {
    const { account } = await customerContext(ctx);
    if (!account) return [];
    const rows = await ctx.db
      .query("productIssues")
      .withIndex("by_customer_time", (q) => q.eq("customerAccountId", account._id))
      .order("desc")
      .take(50);
    return rows.map((r) => ({
      id: r._id,
      reference: reference(r._id),
      orderId: r.orderId,
      productId: r.productId,
      productName: r.productName,
      brand: r.brand,
      description: r.description,
      status: r.status,
      sentToName: r.sentTo?.name ?? null,
      staffNote: r.staffNote ?? null,
      createdAt: r.createdAt
    }));
  }
});

async function issueViewer(ctx: QueryCtx, tenantId: Id<"tenants">) {
  const access = await requireTenantMembership(ctx, tenantId, ISSUE_VIEWERS);
  return { ...access, scope: await scopeForMembership(ctx, access.membership) };
}

/** Staff: customers' product problems for the viewer's brands (every brand for admins). */
export const listIssues = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { scope, membership } = await issueViewer(ctx, args.tenantId);
    // Solar Switch staff handle customers; a brand manager (a partner business) sees the product
    // and the fault, never who reported it.
    const partner = !CUSTOMER_ISSUE_HANDLERS.includes(membership.role as (typeof CUSTOMER_ISSUE_HANDLERS)[number]);
    const rows = await ctx.db
      .query("productIssues")
      .withIndex("by_tenant_time", (q) => q.eq("tenantId", args.tenantId))
      .order("desc")
      .take(300);
    const out = [];
    for (const r of rows) {
      if (!inScope(scope, r)) continue;
      const account = await ctx.db.get(r.customerAccountId);
      out.push({
        id: r._id,
        reference: reference(r._id),
        orderReference: reference(r.orderId),
        productName: r.productName,
        brand: r.brand,
        model: r.model,
        description: r.description,
        status: r.status,
        // Masked: the full number comes from contacts.reveal, which is logged.
        customer: partner
          ? { name: "Customer (details kept by Solar Switch)", phone: null, contactRef: contactRef("issue", r._id) }
          : { name: account?.name ?? "Customer", phone: account?.phone ? maskPhone(account.phone) : null, contactRef: contactRef("issue", r._id) },
        sentTo: r.sentTo ? { name: r.sentTo.name, number: r.sentTo.number } : null,
        staffNote: r.staffNote ?? null,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt
      });
    }
    return out;
  }
});

/** Moves a problem along (open, being handled, resolved), with an optional note the customer sees. */
export const setIssueStatus = mutation({
  args: {
    tenantId: v.id("tenants"),
    issueId: v.id("productIssues"),
    status: v.union(v.literal("open"), v.literal("in_progress"), v.literal("resolved")),
    note: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    const { profile, scope } = await issueViewer(ctx, args.tenantId);
    const issue: Doc<"productIssues"> | null = await ctx.db.get(args.issueId);
    if (!issue || issue.tenantId !== args.tenantId || !inScope(scope, issue)) throw new ConvexError("Problem not found.");
    const staffNote = args.note === undefined ? issue.staffNote : args.note.trim() ? requireText(args.note, "Note", 500) : undefined;
    await ctx.db.patch(issue._id, { status: args.status, staffNote, updatedAt: Date.now(), updatedBy: profile.authSubject });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "support.issue_status",
      entityType: "productIssues",
      entityId: issue._id,
      summary: `Problem ${reference(issue._id)} (${issue.brand} ${issue.productName}) set to ${args.status}.`
    });
    return { ok: true };
  }
});
