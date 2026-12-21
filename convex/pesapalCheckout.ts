/**
 * Pesapal behind checkout payment options (connector "pesapal": Checkout with Kattale), and the
 * gateway for application fees (instalments, pay as you use, save up for it: plan.payVia).
 *
 *  - openPage (customer, from /pay/<plan>): creates the payment at Pesapal for what is still owed
 *    on the plan (the pending paymentLedger row, whose reference Pesapal gets as the order id) and
 *    returns Pesapal's payment page, shown in a sheet over our page.
 *  - check (internal): asks Pesapal for a payment's status and records it. Pesapal's IPN
 *    (convex/http.ts, /pesapal/ipn) and the return page both use it; only its answer settles a
 *    payment.
 *  - returnTo (customer, from /pay/return): after paying, Pesapal sends the customer there with the
 *    tracking id; it checks the payment and gives back the plan's page.
 *  - registerIpn (internal, once per key set): `npx convex run pesapalCheckout:registerIpn '{"mode":"sandbox"}'`.
 *
 * Pesapal's own service fee is not part of the bill: Pesapal adds it on its page. A payment counts
 * when Pesapal confirms at least what was asked, in the plan's currency.
 */
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalAction, internalMutation, internalQuery } from "./_generated/server";
import { currencyExponent } from "./lib/money";
import { ipnIdName, majorAmount, pesapalEnv, pesapalReady, registerIpnUrl, submitOrder, transactionStatus, type PesapalMode } from "./lib/pesapal";
import { CHANGED_HOW, openPayment, planForCustomer, recordReversal, settleIfPaid } from "./payments";

const MAX_TRIES_PER_PLAN = 10;
const TRACKING_ID = /^[A-Za-z0-9-]{8,64}$/;
const NOT_AVAILABLE = "Paying online is not available right now. Please try again in a moment, or contact us on WhatsApp.";
const modeArg = v.union(v.literal("sandbox"), v.literal("live"));

/** The pending payment to send to Pesapal (opened if needed), or the page already made for it. */
export const preparePayment = internalMutation({
  args: { planId: v.id("paymentPlans"), key: v.string() },
  handler: async (ctx, args) => {
    const plan = await planForCustomer(ctx, args.planId, args.key);
    // Checkout with Kattale, or an application fee (paid through Pesapal whoever the provider is).
    if ((plan.payVia ?? plan.connector) !== "pesapal") throw new ConvexError("This plan is not paid through Pesapal.");
    // Or an approved application: the payments on its plan, made from the buyer's wallet.
    const onPlan = plan.status === "approved" && plan.applicationFeeMinor !== undefined && plan.schedule !== undefined;
    if (plan.status !== "awaiting_payment" && !onPlan) throw new ConvexError("This plan is not waiting for a payment.");
    const ledger = await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect();
    const pending = ledger.find((row) => row.kind === "payment" && row.status === "pending");
    if (pending?.providerUrl) return { reuse: pending.providerUrl, payment: null };
    // Save in app: the top-up the buyer chose in their wallet (savings.startTopUp), never more.
    const saving = plan.connector === "solar_switch_wallet";
    if (saving && !pending) throw new ConvexError("Choose how much to save first, in your wallet.");
    // Failed tries only: a plan paid in many instalments makes many payments.
    if (!saving && !pending && ledger.filter((row) => row.kind === "payment" && row.status === "failed" && row.note !== CHANGED_HOW).length >= MAX_TRIES_PER_PLAN) {
      throw new ConvexError("Too many tries at paying this order. Please contact us on WhatsApp.");
    }
    const payment = await openPayment(ctx, plan);
    if (!payment) throw new ConvexError("Nothing is owed on this order.");
    const order = await ctx.db.get(plan.orderId);
    return {
      reuse: null,
      payment: {
        ledgerId: payment._id,
        reference: payment.reference,
        mode: plan.mode,
        amountMinor: payment.amountMinor,
        currency: payment.currency,
        number: order?.number ?? payment.reference,
        customerName: order?.customerName ?? "",
        customerPhone: order?.customerPhone ?? "",
        application: plan.applicationFeeMinor !== undefined,
        instalment: payment.purpose === "instalment",
        saving: payment.purpose === "saving",
        part: plan.payInParts === true
      }
    };
  }
});

export const savePage = internalMutation({
  args: { ledgerId: v.id("paymentLedger"), trackingId: v.string(), providerUrl: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.ledgerId);
    if (!row || row.status !== "pending") return;
    await ctx.db.patch(row._id, { trackingId: args.trackingId, providerUrl: args.providerUrl });
  }
});

/** The customer's "Pay now": Pesapal's payment page for what is still owed. */
export const openPage = action({
  args: { planId: v.id("paymentPlans"), key: v.string() },
  handler: async (ctx, args): Promise<{ url: string }> => {
    const { reuse, payment: prepared } = await ctx.runMutation(internal.pesapalCheckout.preparePayment, args);
    if (reuse) return { url: reuse };
    if (!prepared) throw new ConvexError(NOT_AVAILABLE);
    const env = pesapalEnv(prepared.mode, process.env);
    if (!pesapalReady(env)) throw new ConvexError(NOT_AVAILABLE);
    let created: { trackingId: string; redirectUrl: string };
    try {
      created = await submitOrder(
        {
          reference: prepared.reference,
          currency: prepared.currency,
          amount: majorAmount(prepared.amountMinor, currencyExponent(prepared.currency)),
          description: prepared.saving
            ? `Solar Switch savings, order ${prepared.number}`
            : prepared.instalment
            ? `Solar Switch payment plan, order ${prepared.number}`
            : prepared.application
              ? `Solar Switch application fee, order ${prepared.number}`
              : prepared.part
                ? `Solar Switch order ${prepared.number}, part payment`
                : `Solar Switch order ${prepared.number}`,
          customerName: prepared.customerName,
          customerPhone: prepared.customerPhone
        },
        env
      );
    } catch (error) {
      console.error("Pesapal SubmitOrderRequest failed", error);
      throw new ConvexError(NOT_AVAILABLE);
    }
    await ctx.runMutation(internal.pesapalCheckout.savePage, { ledgerId: prepared.ledgerId, trackingId: created.trackingId, providerUrl: created.redirectUrl });
    return { url: created.redirectUrl };
  }
});

export const paymentByTracking = internalQuery({
  args: { trackingId: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("paymentLedger").withIndex("by_tracking", (q) => q.eq("trackingId", args.trackingId)).unique();
    return row ? { mode: row.mode as PesapalMode, planId: row.planId } : null;
  }
});

const pesapalStatus = v.union(v.literal("pending"), v.literal("completed"), v.literal("failed"), v.literal("reversed"));

/** Records Pesapal's answer about one payment. Safe to run any number of times. */
export const recordStatus = internalMutation({
  args: {
    trackingId: v.string(),
    status: pesapalStatus,
    amount: v.union(v.number(), v.null()),
    currency: v.union(v.string(), v.null()),
    method: v.optional(v.string()),
    account: v.optional(v.string()),
    confirmationCode: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("paymentLedger").withIndex("by_tracking", (q) => q.eq("trackingId", args.trackingId)).unique();
    if (!row) return null;
    const how = [args.method, args.account].filter(Boolean).join(" ");
    // A payment first reported failed can still go through on the same Pesapal page: money that
    // arrived is always recorded.
    if (args.status === "completed" && (row.status === "pending" || row.status === "failed")) {
      // At least what was asked, in the plan's currency. Pesapal's own fee is its business, so a
      // larger amount is accepted; a smaller one or another currency never settles the payment.
      const paidMinor = args.amount === null ? null : Math.round(args.amount * 10 ** currencyExponent(row.currency));
      if (paidMinor === null || paidMinor < row.amountMinor || (args.currency ?? "").toUpperCase() !== row.currency.toUpperCase()) {
        console.error(`Pesapal ${row.reference}: confirmed ${args.currency} ${args.amount}, expected ${row.currency} ${row.amountMinor}. Not settled.`);
        return { status: "pending" as const, planId: row.planId };
      }
      await ctx.db.patch(row._id, {
        status: "succeeded",
        providerReference: args.confirmationCode ?? row.trackingId,
        note: `Pesapal${how ? `: ${how}` : ""}${paidMinor > row.amountMinor ? ` (Pesapal took ${args.currency} ${args.amount} with its fee)` : ""}`,
        settledAt: Date.now()
      });
      const plan = await ctx.db.get(row.planId);
      if (plan?.status === "awaiting_payment" || (plan?.status === "approved" && row.purpose === "instalment")) await settleIfPaid(ctx, row.planId, `Pesapal ${args.confirmationCode ?? row.reference}`);
      else console.error(`Pesapal ${row.reference}: paid on a plan that is ${plan?.status ?? "gone"}. Recorded; check it on the Payments page.`);
      return { status: "completed" as const, planId: row.planId };
    }
    if (args.status === "failed" && row.status === "pending") {
      // A failed attempt: the next "Pay now" opens a new payment for what is owed.
      await ctx.db.patch(row._id, { status: "failed", note: `Pesapal: payment failed${how ? ` (${how})` : ""}`, settledAt: Date.now() });
      return { status: "failed" as const, planId: row.planId };
    }
    if (args.status === "reversed" && row.status === "succeeded") {
      await recordReversal(ctx, row, "Reversed by Pesapal (chargeback)");
      return { status: "reversed" as const, planId: row.planId };
    }
    const now: "pending" | "completed" | "failed" = row.status === "succeeded" ? "completed" : row.status === "failed" ? "failed" : "pending";
    return { status: args.status === "reversed" ? ("reversed" as const) : now, planId: row.planId };
  }
});

/** Asks Pesapal about one payment and records the answer. null: not a payment of ours. */
export const check = internalAction({
  args: { trackingId: v.string() },
  handler: async (ctx, args): Promise<{ status: "pending" | "completed" | "failed" | "reversed"; planId: Id<"paymentPlans"> } | null> => {
    const known = await ctx.runQuery(internal.pesapalCheckout.paymentByTracking, args);
    if (!known) return null;
    const result = await transactionStatus(args.trackingId, pesapalEnv(known.mode, process.env));
    return await ctx.runMutation(internal.pesapalCheckout.recordStatus, { trackingId: args.trackingId, ...result });
  }
});

export const planLink = internalQuery({
  args: { planId: v.id("paymentPlans") },
  handler: async (ctx, args) => {
    const plan = await ctx.db.get(args.planId);
    return plan ? { planId: plan._id, key: plan.accessKey } : null;
  }
});

/**
 * The return page (/pay/return?OrderTrackingId=…): checks the payment and gives back its plan's
 * page. The tracking id is Pesapal's id for a payment this customer just made: whoever holds it
 * was on that payment page, so it opens the plan as the plan's own link does.
 */
export const returnTo = action({
  args: { trackingId: v.string() },
  handler: async (ctx, args): Promise<{ planId: Id<"paymentPlans">; key: string } | null> => {
    if (!TRACKING_ID.test(args.trackingId)) return null;
    const known = await ctx.runQuery(internal.pesapalCheckout.paymentByTracking, args);
    if (!known) return null;
    try {
      await ctx.runAction(internal.pesapalCheckout.check, args);
    } catch (error) {
      // The plan's page still shows where things stand; the IPN will settle it.
      console.error("Pesapal status check failed on return", error);
    }
    return await ctx.runQuery(internal.pesapalCheckout.planLink, { planId: known.planId });
  }
});

/** Run once for each key set: prints the ipn_id to save as PESAPAL_<MODE>_IPN_ID. */
export const registerIpn = internalAction({
  args: { mode: modeArg, url: v.optional(v.string()) },
  handler: async (_ctx, args) => {
    const url = args.url ?? `${process.env.CONVEX_SITE_URL}/pesapal/ipn`;
    const ipnId = await registerIpnUrl(url, { ...pesapalEnv(args.mode, process.env), PESAPAL_IPN_ID: "not needed to register" });
    const name = ipnIdName(args.mode, process.env);
    console.log(`Pesapal (${args.mode}) IPN registered for ${url}: ${ipnId}. Save it: npx convex env set ${name} ${ipnId}`);
    return { url, ipnId, envName: name };
  }
});
