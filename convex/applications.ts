import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireTenantMembership } from "./lib/auth";
import { recordAudit } from "./lib/audit";
import { currencyExponent } from "./lib/money";
import { CATEGORY_LABELS, connectorInfo } from "./lib/paymentConnectors";
import { addDays, buildSchedule, checkPlanShape, planTotal, ugandaToday } from "./lib/planSchedule";
import { currentStandardTerms, planChargePercent } from "./lib/planTerms";
import { paidSoFar, planShapeArg, planState } from "./payments";

/**
 * Applications (instalments, pay as you use, save up for it with an outside financier), after
 * the buyer paid the non-refundable application fee.
 *
 *  - The super admin gives each application to a finance agent (role "finance_agent").
 *  - The agent (or the super admin) reads it: the order, the buyer's answers, the plan they
 *    proposed, the terms and the reminders they allowed; then approves it with the payment plan
 *    (the buyer's proposal, or changed) or declines it. The fee is never refunded.
 *  - Approved, the plan shows in the buyer's wallet (convex/wallet.ts), where they pay each
 *    payment through Pesapal. "Due and missed" lists who to remind, and how they agreed to be.
 *
 * A finance agent sees only the applications given to them. The super admin also edits the
 * standard terms every application is made under.
 */

type Ctx = QueryCtx | MutationCtx;
const REVIEWERS = ["super_admin", "finance_agent"] as const;
const OPEN: readonly Doc<"paymentPlans">["status"][] = ["awaiting_payment", "awaiting_decision", "approved"];
// The agent's plan: up to ten years of weekly payments, the first within a year.
const MAX_APPROVED_INSTALMENTS = 520;
const MAX_APPROVED_AHEAD_DAYS = 366;
const MAX_AMOUNT = 1e12;
const MAX_CHARGE_PERCENT = 200;
// Shown in "Due and missed" this many days before a payment is due.
const REMIND_DAYS_AHEAD = 3;

async function requireReviewer(ctx: Ctx, tenantId: Id<"tenants">) {
  const access = await requireTenantMembership(ctx, tenantId, REVIEWERS);
  return { ...access, admin: access.membership.role === "super_admin" };
}

async function requireAdmin(ctx: Ctx, tenantId: Id<"tenants">) {
  return await requireTenantMembership(ctx, tenantId, ["super_admin"]);
}

/** An application this reviewer may open: the super admin any, an agent only theirs. */
async function applicationFor(ctx: Ctx, tenantId: Id<"tenants">, planId: Id<"paymentPlans">, viewer: { admin: boolean; profile: Doc<"userProfiles"> }) {
  const plan = await ctx.db.get(planId);
  const visible = plan && plan.tenantId === tenantId && plan.applicationFeeMinor !== undefined && (viewer.admin || plan.assignedTo === viewer.profile._id);
  if (!visible) throw new ConvexError("That application does not exist, or it is not one of yours.");
  return plan;
}

async function ledgerOf(ctx: Ctx, planId: Id<"paymentPlans">) {
  return await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", planId)).collect();
}

async function nameOf(ctx: Ctx, userId: Id<"userProfiles"> | undefined) {
  if (!userId) return null;
  const profile = await ctx.db.get(userId);
  return profile ? profile.displayName || profile.email || "Finance agent" : null;
}

/** The buyer's contact details, for reminders. */
async function contactOf(ctx: Ctx, plan: Doc<"paymentPlans">, order: Doc<"shopOrders"> | null) {
  const account = plan.customerAccountId ? await ctx.db.get(plan.customerAccountId) : null;
  const profile = account?.userId ? await ctx.db.get(account.userId) : null;
  return { phone: order?.customerPhone || account?.phone || "", email: profile?.email ?? "" };
}

async function summary(ctx: Ctx, plan: Doc<"paymentPlans">, now: number) {
  const order = await ctx.db.get(plan.orderId);
  const option = await ctx.db.get(plan.optionId);
  const ledger = await ledgerOf(ctx, plan._id);
  const state = plan.status === "approved" || plan.status === "paid" ? planState(plan, ledger, now) : null;
  return {
    id: plan._id,
    number: order?.number ?? "",
    customerName: order?.customerName ?? "",
    category: plan.category,
    categoryLabel: CATEGORY_LABELS[plan.category],
    optionName: plan.optionName,
    providerName: option?.providerName || connectorInfo(plan.connector)?.name || "",
    sandbox: plan.mode === "sandbox",
    status: plan.status,
    currency: plan.currency,
    exponent: currencyExponent(plan.currency),
    orderTotalMinor: plan.orderTotalMinor,
    applicationFeeMinor: plan.applicationFeeMinor ?? 0,
    feePaid: plan.status !== "awaiting_payment",
    proposal: plan.proposal ?? null,
    proposedTotalMinor: plan.proposedTotalMinor ?? null,
    // The plan charge % of the standard terms the buyer accepted (the agent may change it).
    standardChargePercent: defaultChargePercent(plan),
    assignedTo: plan.assignedTo ?? null,
    assignedToName: await nameOf(ctx, plan.assignedTo),
    onPlan: state ? { totalMinor: state.totalMinor, paidMinor: state.paidMinor, remainingMinor: state.remainingMinor, next: state.next, missedCount: state.missedCount } : null,
    feePaidMinor: paidSoFar(ledger.filter((row) => row.purpose !== "instalment")),
    createdAt: plan.createdAt
  };
}

/** Applications: the super admin's (all) or an agent's (theirs), newest first. */
export const list = query({
  args: { tenantId: v.id("tenants"), show: v.optional(v.union(v.literal("open"), v.literal("all"))) },
  handler: async (ctx, args) => {
    const viewer = await requireReviewer(ctx, args.tenantId);
    const plans = viewer.admin
      ? await ctx.db.query("paymentPlans").withIndex("by_tenant_time", (q) => q.eq("tenantId", args.tenantId)).order("desc").take(400)
      : await ctx.db.query("paymentPlans").withIndex("by_assignee", (q) => q.eq("assignedTo", viewer.profile._id)).order("desc").take(400);
    const now = Date.now();
    const rows = [];
    for (const plan of plans) {
      if (plan.tenantId !== args.tenantId || plan.applicationFeeMinor === undefined) continue;
      if (args.show !== "all" && !OPEN.includes(plan.status)) continue;
      rows.push(await summary(ctx, plan, now));
      if (rows.length >= 150) break;
    }
    return { admin: viewer.admin, rows };
  }
});

/** One application in full, for its reviewer. */
export const get = query({
  args: { tenantId: v.id("tenants"), planId: v.id("paymentPlans") },
  handler: async (ctx, args) => {
    const viewer = await requireReviewer(ctx, args.tenantId);
    const plan = await applicationFor(ctx, args.tenantId, args.planId, viewer);
    const order = await ctx.db.get(plan.orderId);
    const option = await ctx.db.get(plan.optionId);
    const ledger = await ledgerOf(ctx, plan._id);
    const now = Date.now();
    const state = planState(plan, ledger, now);
    return {
      ...(await summary(ctx, plan, now)),
      admin: viewer.admin,
      today: ugandaToday(now),
      contact: await contactOf(ctx, plan, order),
      deliveryLocation: order?.deliveryLocation ?? "",
      items: order ? order.items.map((i) => ({ name: `${i.brand} ${i.name}`, model: i.model, quantity: i.quantity, unitPriceMinor: i.unitPriceMinor })) : [],
      answers: plan.answers,
      termsVersion: plan.termsVersion,
      termsText: plan.termsText,
      standardTerms: plan.standardTerms ?? null,
      reminderConsent: plan.reminderConsent ?? null,
      limits: { minDepositPercent: option?.minDepositPercent ?? null, maxMonths: option?.maxMonths ?? null },
      providerContact: option?.providerContact ?? null,
      decision: plan.decision ?? null,
      schedule: plan.schedule ? { ...plan.schedule, rows: state!.rows } : null,
      payments: ledger
        .filter((row) => row.kind === "payment" || row.kind === "refund")
        .map((row) => ({ reference: row.reference, kind: row.kind, purpose: row.purpose ?? null, amountMinor: row.amountMinor, status: row.status, at: row.settledAt ?? row.createdAt }))
    };
  }
});

/** Super admin: the finance agents an application can be given to. */
export const financeAgents = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, args.tenantId);
    const members = await ctx.db.query("memberships").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).collect();
    const agents = [];
    for (const m of members) {
      if (m.role !== "finance_agent" || m.status !== "active") continue;
      const profile = await ctx.db.get(m.userId);
      if (profile?.status === "active") agents.push({ userId: profile._id, name: profile.displayName || profile.email || "Finance agent" });
    }
    return agents.sort((a, b) => a.name.localeCompare(b.name));
  }
});

/** Super admin: gives an application to a finance agent (or takes it back: null). */
export const assign = mutation({
  args: { tenantId: v.id("tenants"), planId: v.id("paymentPlans"), agentUserId: v.union(v.id("userProfiles"), v.null()) },
  handler: async (ctx, args) => {
    const { profile } = await requireAdmin(ctx, args.tenantId);
    const plan = await applicationFor(ctx, args.tenantId, args.planId, { admin: true, profile });
    if (!OPEN.includes(plan.status)) throw new ConvexError("This application is closed.");
    let agentName = "nobody";
    if (args.agentUserId) {
      const membership = await ctx.db
        .query("memberships")
        .withIndex("by_user_tenant", (q) => q.eq("userId", args.agentUserId!).eq("tenantId", args.tenantId))
        .unique();
      if (!membership || membership.role !== "finance_agent" || membership.status !== "active") {
        throw new ConvexError("Choose an active finance agent.");
      }
      agentName = (await nameOf(ctx, args.agentUserId)) ?? "a finance agent";
    }
    const now = Date.now();
    await ctx.db.patch(plan._id, {
      assignedTo: args.agentUserId ?? undefined,
      assignedAt: args.agentUserId ? now : undefined,
      assignedBy: args.agentUserId ? profile.displayName || profile.email || "super admin" : undefined,
      updatedAt: now
    });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "application.assigned",
      entityType: "paymentPlans",
      entityId: plan._id,
      summary: `Gave the application "${plan.optionName}" to ${agentName}`
    });
    return { ok: true };
  }
});

/** The plan charge % an application starts from: the standard terms the buyer accepted. */
function defaultChargePercent(plan: Doc<"paymentPlans">) {
  return plan.standardTerms ? planChargePercent(plan.standardTerms, plan.category) : 0;
}

/**
 * The finance agent's (or super admin's) decision. Approved: with the payment plan (the buyer's
 * proposal or changed: the deposit, due today, the payments, and the plan charge %, which starts
 * from the standard terms and which the agent may change), which goes to the buyer's wallet. The
 * total is the order total plus the charge on the balance after the deposit. Declined: the
 * application fee stays paid (non-refundable).
 */
export const decide = mutation({
  args: {
    tenantId: v.id("tenants"),
    planId: v.id("paymentPlans"),
    outcome: v.union(v.literal("approved"), v.literal("declined")),
    note: v.optional(v.string()),
    plan: v.optional(v.object({ shape: planShapeArg, chargePercent: v.optional(v.number()) }))
  },
  handler: async (ctx, args) => {
    const viewer = await requireReviewer(ctx, args.tenantId);
    const plan = await applicationFor(ctx, args.tenantId, args.planId, viewer);
    if (plan.status !== "awaiting_decision") {
      throw new ConvexError(plan.status === "awaiting_payment" ? "The application fee is not paid yet." : "This application has already been decided.");
    }
    const now = Date.now();
    const today = ugandaToday(now);
    const note = args.note?.trim().slice(0, 1000) || undefined;
    const by = viewer.profile.displayName || viewer.profile.email || (viewer.admin ? "super admin" : "finance agent");
    if (args.outcome === "declined") {
      await ctx.db.patch(plan._id, { status: "declined", decision: { outcome: "declined", note, by, at: now }, updatedAt: now });
    } else {
      if (!args.plan) throw new ConvexError("Set the payment plan to approve.");
      const chargePercent = args.plan.chargePercent ?? defaultChargePercent(plan);
      if (!(chargePercent >= 0 && chargePercent <= MAX_CHARGE_PERCENT)) throw new ConvexError(`The plan charge is a % between 0 and ${MAX_CHARGE_PERCENT}.`);
      const checked = checkPlanShape(args.plan.shape, { totalMinor: plan.orderTotalMinor, minDepositMinor: 0, maxInstalments: MAX_APPROVED_INSTALMENTS, maxAheadDays: MAX_APPROVED_AHEAD_DAYS }, today);
      if (!checked.ok) throw new ConvexError(checked.message);
      const totalMinor = planTotal(plan.orderTotalMinor, checked.plan.depositMinor, chargePercent);
      const items = buildSchedule({ ...checked.plan, totalMinor, startDate: today });
      await ctx.db.patch(plan._id, {
        status: "approved",
        decision: { outcome: "approved", note, by, at: now },
        schedule: { ...checked.plan, chargePercent, totalMinor, items },
        // What the buyer pays in all: the application fee, then the plan.
        amountMinor: (plan.applicationFeeMinor ?? 0) + totalMinor,
        updatedAt: now
      });
    }
    await recordAudit(ctx, viewer.profile, {
      tenantId: args.tenantId,
      action: `application.${args.outcome}`,
      entityType: "paymentPlans",
      entityId: plan._id,
      summary: `${args.outcome === "approved" ? "Approved" : "Declined"} the application "${plan.optionName}"${viewer.admin ? "" : " (finance agent)"}`
    });
    return { ok: true };
  }
});

/**
 * Approved plans with a payment due within a few days, due now or missed: who to remind, how
 * they agreed to be reminded, and how to reach them. An agent sees only theirs.
 */
export const dueList = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const viewer = await requireReviewer(ctx, args.tenantId);
    const plans = await ctx.db
      .query("paymentPlans")
      .withIndex("by_tenant_status", (q) => q.eq("tenantId", args.tenantId).eq("status", "approved"))
      .take(500);
    const now = Date.now();
    const soon = addDays(ugandaToday(now), REMIND_DAYS_AHEAD);
    const rows = [];
    for (const plan of plans) {
      if (!viewer.admin && plan.assignedTo !== viewer.profile._id) continue;
      const state = planState(plan, await ledgerOf(ctx, plan._id), now);
      if (!state?.next || (state.missedCount === 0 && state.dueNowMinor === 0 && state.next.dueDate > soon)) continue;
      const order = await ctx.db.get(plan.orderId);
      rows.push({
        id: plan._id,
        number: order?.number ?? "",
        customerName: order?.customerName ?? "",
        optionName: plan.optionName,
        currency: plan.currency,
        exponent: currencyExponent(plan.currency),
        next: state.next,
        dueNowMinor: state.dueNowMinor,
        missedCount: state.missedCount,
        consent: plan.reminderConsent ?? { call: false, sms: false, email: false, inApp: true },
        contact: await contactOf(ctx, plan, order),
        assignedToName: await nameOf(ctx, plan.assignedTo)
      });
    }
    return rows.sort((a, b) => b.missedCount - a.missedCount || a.next.dueDate.localeCompare(b.next.dueDate));
  }
});

// ------------------------------------------------------------------ standard terms

/** Super admin: the standard terms for payment plans now in force. */
export const standardTerms = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, args.tenantId);
    const tenant = await ctx.db.get(args.tenantId);
    return { ...(await currentStandardTerms(ctx, args.tenantId)), currency: tenant?.defaultCurrency ?? "UGX" };
  }
});

const wholeIn = (value: number, max: number) => Number.isInteger(value) && value >= 0 && value <= max;

/** Super admin: new standard terms (a new version; plans keep the version their buyer accepted). */
export const saveStandardTerms = mutation({
  args: {
    tenantId: v.id("tenants"),
    text: v.string(),
    graceDays: v.number(),
    lateFeeMinor: v.number(),
    cancellationFeePercent: v.number(),
    cancellationFeeFixedMinor: v.number(),
    instalmentsChargePercent: v.number(),
    paygChargePercent: v.number()
  },
  handler: async (ctx, args) => {
    const { profile } = await requireAdmin(ctx, args.tenantId);
    const text = args.text.trim();
    if (text.length < 20 || text.length > 20000) throw new ConvexError("Write the standard terms (20 to 20,000 characters).");
    if (!wholeIn(args.graceDays, 90)) throw new ConvexError("The grace period is a whole number of days, 0 to 90.");
    if (!wholeIn(args.lateFeeMinor, MAX_AMOUNT)) throw new ConvexError("Enter the late fee as a whole amount (0 for none).");
    if (!(args.cancellationFeePercent >= 0 && args.cancellationFeePercent <= 100)) throw new ConvexError("The cancellation fee % is between 0 and 100.");
    if (!wholeIn(args.cancellationFeeFixedMinor, MAX_AMOUNT)) throw new ConvexError("Enter the fixed cancellation fee as a whole amount (0 for none).");
    for (const percent of [args.instalmentsChargePercent, args.paygChargePercent]) {
      if (!(percent >= 0 && percent <= MAX_CHARGE_PERCENT)) throw new ConvexError(`The plan charge is a % between 0 and ${MAX_CHARGE_PERCENT}.`);
    }
    const current = await currentStandardTerms(ctx, args.tenantId);
    const same =
      current.text === text &&
      current.graceDays === args.graceDays &&
      current.lateFeeMinor === args.lateFeeMinor &&
      current.cancellationFeePercent === args.cancellationFeePercent &&
      current.cancellationFeeFixedMinor === args.cancellationFeeFixedMinor &&
      current.instalmentsChargePercent === args.instalmentsChargePercent &&
      current.paygChargePercent === args.paygChargePercent;
    if (same) return { version: current.version };
    const version = current.version + 1;
    await ctx.db.insert("standardPlanTerms", {
      tenantId: args.tenantId,
      version,
      text,
      graceDays: args.graceDays,
      lateFeeMinor: args.lateFeeMinor,
      cancellationFeePercent: args.cancellationFeePercent,
      cancellationFeeFixedMinor: args.cancellationFeeFixedMinor,
      instalmentsChargePercent: args.instalmentsChargePercent,
      paygChargePercent: args.paygChargePercent,
      createdAt: Date.now(),
      createdBy: profile.displayName || profile.email || "super admin"
    });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "standardPlanTerms.saved",
      entityType: "standardPlanTerms",
      entityId: String(version),
      summary: `Saved version ${version} of the standard terms for payment plans`
    });
    return { version };
  }
});
