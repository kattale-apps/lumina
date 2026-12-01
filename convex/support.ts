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
import { findViewerProfile, requireTenantMembership } from "./lib/auth";
import { inScope, scopeForMembership } from "./lib/brandAccess";
import { requireText } from "./lib/validation";
import { whatsappDigits } from "./lib/whatsapp";

const MAX_TECHNICIANS = 20;
const MAX_ISSUES_PER_DAY = 10;
const DAY = 24 * 60 * 60 * 1000;
/** Staff who see customers' product problems: each for their own brands (admins for all). */
const ISSUE_VIEWERS = ["super_admin", "brand_manager", "sales_manager", "sales_agent", "technician"] as const;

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
  return { profile, owner };
}

/** A brand manager's technicians' numbers, and the technicians in their team who can be linked. */
export const getSupport = query({
  args: { tenantId: v.id("tenants"), ownerUserId: v.optional(v.id("userProfiles")) },
  handler: async (ctx, args) => {
    const { owner } = await supportOwner(ctx, args.tenantId, args.ownerUserId);
    const row = await ctx.db
      .query("brandSupport")
      .withIndex("by_tenant_owner", (q) => q.eq("tenantId", args.tenantId).eq("ownerUserId", owner.userId))
      .unique();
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
      brands: scope ? [...scope].sort() : [],
      numbers: (row?.technicians ?? []).map((t) => ({ name: t.name, number: t.number, userId: t.userId ?? null })),
      team: technicians.sort((a, b) => a.name.localeCompare(b.name))
    };
  }
});

/** Replaces a brand team's technician numbers. An empty list sends its customers to customer care. */
export const setSupport = mutation({
  args: {
    tenantId: v.id("tenants"),
    ownerUserId: v.optional(v.id("userProfiles")),
    technicians: v.array(v.object({ name: v.string(), number: v.string(), userId: v.optional(v.id("userProfiles")) }))
  },
  handler: async (ctx, args) => {
    const { profile, owner } = await supportOwner(ctx, args.tenantId, args.ownerUserId);
    if (args.technicians.length > MAX_TECHNICIANS) throw new ConvexError(`At most ${MAX_TECHNICIANS} numbers.`);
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
      technicians.push({ name: name.slice(0, 60), number, userId: t.userId });
    }
    const row = await ctx.db
      .query("brandSupport")
      .withIndex("by_tenant_owner", (q) => q.eq("tenantId", args.tenantId).eq("ownerUserId", owner.userId))
      .unique();
    const fields = { technicians, updatedAt: Date.now(), updatedBy: profile.authSubject };
    const id = row
      ? (await ctx.db.patch(row._id, fields), row._id)
      : await ctx.db.insert("brandSupport", { tenantId: args.tenantId, ownerUserId: owner.userId, turn: 0, ...fields });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "support.numbers_set",
      entityType: "brandSupport",
      entityId: id,
      summary: `${technicians.length} technician WhatsApp number(s) for customer support.`
    });
    return { count: technicians.length };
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

/** The next technician of the brand team covering this brand (they take turns), if any. */
async function nextTechnician(ctx: MutationCtx, tenantId: Id<"tenants">, brand: string) {
  const rows = await ctx.db.query("brandSupport").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect();
  for (const row of rows) {
    if (row.technicians.length === 0) continue;
    const owner = await membershipOf(ctx, tenantId, row.ownerUserId);
    if (!owner || owner.status !== "active" || owner.role !== "brand_manager") continue;
    if (!inScope(await scopeForMembership(ctx, owner), { brand })) continue;
    const technician = row.technicians[row.turn % row.technicians.length];
    await ctx.db.patch(row._id, { turn: row.turn + 1 });
    return technician;
  }
  return null;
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
      `Phone: ${account.phone}`,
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
    const { scope } = await issueViewer(ctx, args.tenantId);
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
        customer: { name: account?.name ?? "Customer", phone: account?.phone ?? null },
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
