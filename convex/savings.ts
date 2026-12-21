import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { findViewerProfile, requireTenantMembership } from "./lib/auth";
import { recordAudit } from "./lib/audit";
import { validatePhone } from "./lib/crm";
import { currencyExponent } from "./lib/money";
import { productPrice } from "./lib/pricing";
import {
  MAX_PENDING_WITHDRAWALS,
  MAX_TOP_UP,
  MAX_TOP_UPS_PER_DAY,
  MIN_TOP_UP,
  MIN_WITHDRAWAL,
  isSaveInApp,
  savingsBalance
} from "./lib/savings";
import { randomKey } from "./payments";
import { moveToGoal, walletBalance, walletRows } from "./generalWallet";
import { hiddenShopBrands, shownInShop } from "./shopBrands";

/**
 * Save in app (convex/lib/savings.ts has the rules): the buyer's top-ups through Pesapal, buying
 * with their savings at the current price, withdrawals (free, paid out by the super admin), and
 * stopping a goal. The buyer's wallet page shows it all (convex/wallet.ts).
 */

type Ctx = QueryCtx | MutationCtx;
const DAY = 24 * 60 * 60 * 1000;

async function viewerAccount(ctx: Ctx) {
  const viewer = await findViewerProfile(ctx);
  if (!viewer?.profile || viewer.profile.status !== "active") return null;
  const account = await ctx.db
    .query("customerAccounts")
    .withIndex("by_user", (q) => q.eq("userId", viewer.profile!._id))
    .first();
  return account ? { account, profile: viewer.profile } : null;
}

/** The signed-in customer's own Save in app goal. */
async function myGoal(ctx: Ctx, planId: Id<"paymentPlans">) {
  const me = await viewerAccount(ctx);
  if (!me) throw new ConvexError("Please sign in to your Solar Switch account.");
  const plan = await ctx.db.get(planId);
  if (!plan || plan.customerAccountId !== me.account._id || !isSaveInApp(plan)) throw new ConvexError("That savings goal does not exist.");
  return { plan, ...me };
}

export async function ledgerOf(ctx: Ctx, planId: Id<"paymentPlans">) {
  return await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", planId)).collect();
}

/** A goal's savings now (what it bought, if bought, is spent). */
export function goalBalance(plan: Doc<"paymentPlans">, ledger: Doc<"paymentLedger">[]) {
  return savingsBalance(ledger, plan.status === "paid" ? plan.amountMinor : 0);
}

/**
 * What the goal's items cost in the shop today: each line's current price, or null when it is
 * no longer sold or has no price. The goal follows this, never the price on the day it started.
 */
export async function currentPrice(ctx: Ctx, order: Doc<"shopOrders">) {
  const hidden = await hiddenShopBrands(ctx, order.tenantId);
  const lines = [];
  let totalMinor = 0;
  let available = true;
  for (const item of order.items) {
    const product = await ctx.db.get(item.productId);
    const category = product ? await ctx.db.get(product.categoryId) : null;
    const sold = product && product.status === "active" && category?.status === "active" && shownInShop(hidden, product);
    const price = sold ? await productPrice(ctx, product) : null;
    const unitPriceMinor = price && price.currency === order.currency ? price.listMinor : null;
    if (unitPriceMinor === null) available = false;
    else totalMinor += unitPriceMinor * item.quantity;
    lines.push({ productId: item.productId, name: `${item.brand} ${item.name}`, model: item.model, quantity: item.quantity, startPriceMinor: item.unitPriceMinor, unitPriceMinor });
  }
  return { lines, totalMinor, available };
}

/**
 * The buyer saves an amount of their choosing: a payment waiting for Pesapal, which the wallet
 * then opens (pesapalCheckout.openPage). A top-up not finished yet is replaced by the new one.
 */
export const startTopUp = mutation({
  args: { planId: v.id("paymentPlans"), amountMinor: v.number() },
  handler: async (ctx, args) => {
    const { plan } = await myGoal(ctx, args.planId);
    if (plan.status !== "awaiting_payment") throw new ConvexError("This goal is closed. Start a new one from the shop.");
    if (!Number.isInteger(args.amountMinor) || args.amountMinor < MIN_TOP_UP || args.amountMinor > MAX_TOP_UP) {
      throw new ConvexError(`Save a whole amount from ${MIN_TOP_UP.toLocaleString("en-US")} to ${MAX_TOP_UP.toLocaleString("en-US")}.`);
    }
    const now = Date.now();
    const ledger = await ledgerOf(ctx, plan._id);
    const tries = ledger.filter((row) => row.kind === "payment" && row.createdAt > now - DAY);
    if (tries.length >= MAX_TOP_UPS_PER_DAY) throw new ConvexError("You have started many top-ups today. Please try again tomorrow, or contact us on WhatsApp.");
    for (const row of ledger) {
      // Money that still arrives for a replaced top-up is recorded all the same (pesapalCheckout).
      if (row.kind === "payment" && row.status === "pending") await ctx.db.patch(row._id, { status: "failed", note: "Replaced by a new top-up", settledAt: now });
    }
    await ctx.db.insert("paymentLedger", {
      tenantId: plan.tenantId,
      planId: plan._id,
      orderId: plan.orderId,
      kind: "payment",
      amountMinor: args.amountMinor,
      currency: plan.currency,
      status: "pending",
      connector: "pesapal",
      mode: plan.mode,
      reference: `SAVE-${randomKey(10)}`,
      purpose: "saving",
      createdAt: now
    });
    return { planId: plan._id, key: plan.accessKey };
  }
});

/**
 * Buys the goal's items at today's shop price: with the goal's own savings first (saved before
 * the wallet had one balance), then the wallet balance.
 */
export const buyWithSavings = mutation({
  args: { planId: v.id("paymentPlans") },
  handler: async (ctx, args) => {
    const { plan, profile, account } = await myGoal(ctx, args.planId);
    if (plan.status !== "awaiting_payment") throw new ConvexError("This goal is closed.");
    const order = await ctx.db.get(plan.orderId);
    if (!order || order.status === "cancelled") throw new ConvexError("This order is no longer open.");
    const price = await currentPrice(ctx, order);
    if (!price.available) throw new ConvexError("One of the items is not available right now. Contact us, or withdraw your savings.");
    const balance = goalBalance(plan, await ledgerOf(ctx, plan._id));
    const fromGoal = Math.min(Math.max(0, balance.availableMinor), price.totalMinor);
    const fromWallet = price.totalMinor - fromGoal;
    const wallet = walletBalance(await walletRows(ctx, account._id), plan.mode);
    if (fromWallet > Math.max(0, wallet.availableMinor)) throw new ConvexError("Your wallet balance does not cover today's price yet.");
    await moveToGoal(ctx, account, plan, fromWallet);
    const now = Date.now();
    await ctx.db.patch(order._id, {
      items: order.items.map((item, i) => ({ ...item, unitPriceMinor: price.lines[i].unitPriceMinor! })),
      totalMinor: price.totalMinor,
      payment: { status: "paid", paidAt: now, paidBy: "Save in app", reference: `savings ${plan._id}` },
      updatedAt: now
    });
    await ctx.db.patch(plan._id, { status: "paid", orderTotalMinor: price.totalMinor, amountMinor: price.totalMinor, updatedAt: now });
    await recordAudit(ctx, profile, {
      tenantId: plan.tenantId,
      action: "savings.bought",
      entityType: "paymentPlans",
      entityId: plan._id,
      summary: `Bought order ${order.number ?? ""} with Save in app savings`
    });
    return { totalMinor: price.totalMinor, leftMinor: Math.max(0, balance.availableMinor) + Math.max(0, wallet.availableMinor) - price.totalMinor };
  }
});

/** The buyer asks for some or all of their savings back, to their mobile money. Free of charge. */
export const requestWithdrawal = mutation({
  args: { planId: v.id("paymentPlans"), amountMinor: v.number(), phone: v.string() },
  handler: async (ctx, args) => {
    const { plan } = await myGoal(ctx, args.planId);
    const ledger = await ledgerOf(ctx, plan._id);
    const balance = goalBalance(plan, ledger);
    if (!Number.isInteger(args.amountMinor) || args.amountMinor < Math.min(MIN_WITHDRAWAL, balance.availableMinor) || args.amountMinor < 1) {
      throw new ConvexError(`Withdraw a whole amount of at least ${MIN_WITHDRAWAL.toLocaleString("en-US")} (or all your savings, if less).`);
    }
    if (args.amountMinor > balance.availableMinor) throw new ConvexError("That is more than your savings available.");
    if (ledger.filter((row) => row.purpose === "withdrawal" && row.status === "pending").length >= MAX_PENDING_WITHDRAWALS) {
      throw new ConvexError("You have withdrawals waiting already. We will pay them out soon.");
    }
    const phone = validatePhone(args.phone);
    const now = Date.now();
    await ctx.db.insert("paymentLedger", {
      tenantId: plan.tenantId,
      planId: plan._id,
      orderId: plan.orderId,
      kind: "refund",
      amountMinor: args.amountMinor,
      currency: plan.currency,
      status: "pending",
      connector: "mobile_money",
      mode: plan.mode,
      reference: `WDR-${randomKey(10)}`,
      purpose: "withdrawal",
      payoutTo: phone,
      note: "Withdrawal requested (free of charge)",
      createdAt: now
    });
    return { ok: true };
  }
});

/** The buyer stops saving toward this order. Nothing else changes: their savings stay theirs. */
export const stopSaving = mutation({
  args: { planId: v.id("paymentPlans") },
  handler: async (ctx, args) => {
    const { plan } = await myGoal(ctx, args.planId);
    if (plan.status !== "awaiting_payment") throw new ConvexError("This goal is already closed.");
    const now = Date.now();
    await ctx.db.patch(plan._id, { status: "cancelled", updatedAt: now });
    const order = await ctx.db.get(plan.orderId);
    if (order && order.status !== "cancelled") await ctx.db.patch(order._id, { status: "cancelled", updatedAt: now });
    return { ok: true };
  }
});

// ------------------------------------------------------------------ super admin

/** Super admin: withdrawals waiting to be paid out (and the latest ones done), oldest first. */
export const adminWithdrawals = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    const rows = await ctx.db
      .query("paymentLedger")
      .withIndex("by_tenant_purpose", (q) => q.eq("tenantId", args.tenantId).eq("purpose", "withdrawal"))
      .order("desc")
      .take(100);
    const out: {
      id: Id<"paymentLedger"> | Id<"walletLedger">;
      reference: string;
      amountMinor: number;
      currency: string;
      exponent: number;
      status: "pending" | "succeeded" | "failed";
      payoutTo: string;
      customerName: string;
      number: string;
      sandbox: boolean;
      providerReference: string | null;
      note: string | null;
      createdAt: number;
      settledAt: number | null;
    }[] = [];
    // Withdrawals from the wallet balance (convex/generalWallet.ts): no order number.
    const fromWallet = await ctx.db
      .query("walletLedger")
      .withIndex("by_tenant_kind", (q) => q.eq("tenantId", args.tenantId).eq("kind", "withdrawal"))
      .order("desc")
      .take(100);
    for (const row of fromWallet) {
      const account = await ctx.db.get(row.customerAccountId);
      out.push({
        id: row._id,
        reference: row.reference,
        amountMinor: row.amountMinor,
        currency: row.currency,
        exponent: currencyExponent(row.currency),
        status: row.status,
        payoutTo: row.payoutTo ?? "",
        customerName: account?.name ?? "",
        number: "",
        sandbox: row.mode === "sandbox",
        providerReference: row.providerReference ?? null,
        note: row.note ?? null,
        createdAt: row.createdAt,
        settledAt: row.settledAt ?? null
      });
    }
    for (const row of rows) {
      const order = await ctx.db.get(row.orderId);
      out.push({
        id: row._id,
        reference: row.reference,
        amountMinor: row.amountMinor,
        currency: row.currency,
        exponent: currencyExponent(row.currency),
        status: row.status,
        payoutTo: row.payoutTo ?? "",
        customerName: order?.customerName ?? "",
        number: order?.number ?? "",
        sandbox: row.mode === "sandbox",
        providerReference: row.providerReference ?? null,
        note: row.note ?? null,
        createdAt: row.createdAt,
        settledAt: row.settledAt ?? null
      });
    }
    return out.sort((a, b) => Number(a.status !== "pending") - Number(b.status !== "pending") || a.createdAt - b.createdAt);
  }
});

/** Super admin: a withdrawal paid out (with the mobile money reference) or not (the money stays saved). */
export const settleWithdrawal = mutation({
  args: {
    tenantId: v.id("tenants"),
    // A goal's withdrawal (paymentLedger) or one from the wallet balance (walletLedger).
    ledgerId: v.union(v.id("paymentLedger"), v.id("walletLedger")),
    outcome: v.union(v.literal("paid"), v.literal("not_paid")),
    reference: v.optional(v.string()),
    note: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    const { profile } = await requireTenantMembership(ctx, args.tenantId, ["super_admin"]);
    const row = await ctx.db.get(args.ledgerId);
    const withdrawal = row && ("purpose" in row ? row.purpose === "withdrawal" : "kind" in row && row.kind === "withdrawal");
    if (!row || row.tenantId !== args.tenantId || !withdrawal) throw new ConvexError("That withdrawal does not exist.");
    if (row.status !== "pending") throw new ConvexError("This withdrawal has already been settled.");
    const reference = args.reference?.trim().slice(0, 100);
    if (args.outcome === "paid" && !reference) throw new ConvexError("Enter the mobile money transaction reference.");
    const note = args.note?.trim().slice(0, 300);
    await ctx.db.patch(row._id, {
      status: args.outcome === "paid" ? "succeeded" : "failed",
      providerReference: reference || undefined,
      note: args.outcome === "paid" ? `Paid out to ${row.payoutTo ?? "the customer"}${note ? `: ${note}` : ""}` : `Not paid out; the money stays in the savings${note ? `: ${note}` : ""}`,
      settledAt: Date.now()
    });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: `savings.withdrawal.${args.outcome}`,
      entityType: "customerAccountId" in row ? "walletLedger" : "paymentLedger",
      entityId: row._id,
      summary: `${args.outcome === "paid" ? "Paid out" : "Did not pay out"} a wallet withdrawal (${row.reference})`
    });
    return { ok: true };
  }
});
