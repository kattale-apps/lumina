import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { findViewerProfile, requireTenantMembership } from "./lib/auth";
import { recordAudit } from "./lib/audit";
import { currencyExponent } from "./lib/money";
import {
  CATEGORY_LABELS,
  CONNECTORS,
  PAYMENT_CATEGORIES,
  checkAnswers,
  checkQuestions,
  APPLICATION_FEE_GATEWAY,
  applicationFeeFor,
  canGoLive,
  connectorInfo,
  feeFor,
  fitsTotal,
  placeableIn,
  takesApplicationFee,
  type ApplicationFeeRule,
  type PaymentCategory,
  type Question
} from "./lib/paymentConnectors";
import { MAX_CONTRIBUTION, MIN_CONTRIBUTION, QUICK_CONTRIBUTIONS, checkContribution, kattaleTakes, providerFeeEstimate } from "./lib/kattale";
import { pesapalEnv, pesapalReady } from "./lib/pesapal";
import { MAX_FIRST_PAYMENT_DAYS, checkPlanShape, maxInstalments, minDeposit, planTotal, scheduleState, ugandaToday } from "./lib/planSchedule";
import { currentStandardTerms, planChargePercent } from "./lib/planTerms";
import { SAVE_IN_APP, isSaveInApp, savingsBalance } from "./lib/savings";
import { momoLimitMinor, momoParts, partAmount } from "./lib/momoLimit";
import { starterTerms } from "./lib/starterTerms";
import { ORDER_ARGS, changeableOrder, createShopOrder, openShopCompany } from "./shop";

const frequencyArg = v.union(v.literal("weekly"), v.literal("monthly"));
export const planShapeArg = v.object({ depositMinor: v.number(), instalments: v.number(), frequency: frequencyArg, firstDueDate: v.string() });

/**
 * Checkout payments (phase 1 of the checkout payment options plan).
 *
 * Checkout shows up to four payment categories (pay in full, instalments, pay as you use, save up
 * for it); each holds the payment options the super admin switched on. Choosing one: the customer
 * accepts its terms (the version is kept on the plan), answers its questions, and the order is
 * placed with a payment plan. Money in and out is recorded in paymentLedger.
 *
 * With no payment option switched on, the shop works exactly as before (order placed, staff
 * confirm it), so this can go to the live site switched off.
 */

const categoryArg = v.union(v.literal("full"), v.literal("instalments"), v.literal("payg"), v.literal("wallet"), v.literal("kattale"));
const questionArg = v.object({
  key: v.string(),
  label: v.string(),
  type: v.union(
    v.literal("text"), v.literal("number"), v.literal("date"), v.literal("phone"),
    v.literal("nationalId"), v.literal("choice"), v.literal("address"), v.literal("consent")
  ),
  required: v.boolean(),
  options: v.optional(v.array(v.string())),
  help: v.optional(v.string())
});

const MAX_TERMS = 20000;
const LONG_TERM: readonly PaymentCategory[] = ["instalments", "wallet"];
const CONSENT_KEY = "share_consent";

export function randomKey(length: number) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

async function requirePaymentsAdmin(ctx: QueryCtx, tenantId: Id<"tenants">) {
  return await requireTenantMembership(ctx, tenantId, ["super_admin"]);
}

/** Whether a connector has what it needs to take money in this mode (Pesapal: its keys). */
function connected(connector: string, mode: "sandbox" | "live") {
  // Save in app takes its top-ups through Pesapal.
  if (connector === "pesapal" || connector === SAVE_IN_APP) return pesapalReady(pesapalEnv(mode, process.env));
  return true;
}

/** How an application option works out its fee (% and/or fixed), or null (not an application, or not set). */
function applicationFeeOf(option: Doc<"paymentOptions">): ApplicationFeeRule | null {
  if (!takesApplicationFee(option)) return null;
  const rule = { percent: option.applicationFeePercent ?? 0, fixedMinor: option.applicationFeeFixedMinor ?? 0 };
  return rule.percent > 0 || rule.fixedMinor > 0 ? rule : null;
}

/** Whether an option can be shown to customers right now. */
export function usable(option: Doc<"paymentOptions">) {
  const info = connectorInfo(option.connector);
  if (!option.enabled || !info || !canGoLive(info, option.category)) return false;
  // An application takes only its fee, through Pesapal: it needs the fee set and Pesapal's keys.
  if (takesApplicationFee(option)) return applicationFeeOf(option) !== null && connected(APPLICATION_FEE_GATEWAY, option.mode);
  return connected(option.connector, option.mode);
}

function publicOption(option: Doc<"paymentOptions">) {
  const application = takesApplicationFee(option);
  return {
    // Checkout with Kattale: the contribution the buyer must add, and the provider's fee rate for
    // the estimate shown before paying (null: no rate set, the buyer is only told a fee applies).
    contribution: option.category === "kattale" ? { min: MIN_CONTRIBUTION, max: MAX_CONTRIBUTION, quick: [...QUICK_CONTRIBUTIONS] } : null,
    providerFeePercent: option.providerFeePercent ?? null,
    // An application (instalments, pay as you use, save up for it with an outside provider): the
    // non-refundable application fee %, the only thing paid at checkout, and who takes it.
    application,
    applicationFee: applicationFeeOf(option),
    payThrough: application ? (connectorInfo(APPLICATION_FEE_GATEWAY)?.name ?? "") : (connectorInfo(option.connector)?.name ?? ""),
    // Save in app: no fee, nothing paid at checkout; the buyer saves from their wallet.
    saveInApp: isSaveInApp(option),
    // A placeholder shown greyed out ("Coming soon"); it can never be chosen.
    comingSoon: !usable(option),
    // The provider's colour, to colour-code the boxes.
    color: connectorInfo(option.connector)?.color ?? "#6b7280",
    id: option._id,
    category: option.category,
    name: option.name,
    description: option.description ?? "",
    providerName: option.providerName ?? "",
    connectorName: connectorInfo(option.connector)?.name ?? "",
    kind: connectorInfo(option.connector)?.kind ?? "gateway",
    sandbox: option.mode === "sandbox",
    feePercent: option.feePercent ?? 0,
    feeFixedMinor: option.feeFixedMinor ?? 0,
    minTotalMinor: option.minTotalMinor ?? null,
    maxTotalMinor: option.maxTotalMinor ?? null,
    minDepositPercent: option.minDepositPercent ?? null,
    // An application: the longest plan the buyer may propose (null: the default).
    maxMonths: option.maxMonths ?? null,
    accountsOnly: option.accountsOnly,
    termsVersion: option.termsVersion,
    terms: option.terms,
    questions: option.questions
  };
}

/**
 * The payment categories and options checkout shows for the open shop (empty = no payment step).
 * Options switched on can be chosen; placeholders ("Coming soon", not switched on) are listed
 * greyed out beside them. Placeholders alone never make a payment step: with nothing switched
 * on, the shop works as before.
 */
export const checkoutOptions = query({
  args: {},
  handler: async (ctx) => {
    const tenant = await openShopCompany(ctx);
    if (!tenant) return { categories: [], standardTerms: null };
    const categories = [];
    let anyLive = false;
    for (const category of PAYMENT_CATEGORIES) {
      // The Academy contribution is in shillings: no Kattale button for a shop in another currency.
      if (category === "kattale" && !kattaleTakes(tenant.defaultCurrency)) continue;
      const rows = await ctx.db
        .query("paymentOptions")
        .withIndex("by_tenant_category", (q) => q.eq("tenantId", tenant._id).eq("category", category))
        .collect();
      const live = rows.filter(usable);
      if (live.length) anyLive = true;
      const options = [...live, ...rows.filter((o) => o.comingSoon && !usable(o))]
        .sort((a, b) => Number(!usable(a)) - Number(!usable(b)) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
        .map(publicOption);
      if (options.length) categories.push({ category, options });
    }
    // The standard terms every application is made under (reminders, missed payments, cancelling).
    const standardTerms = anyLive && categories.some((c) => c.options.some((o) => o.application && !o.comingSoon)) ? await currentStandardTerms(ctx, tenant._id) : null;
    return { categories: anyLive ? categories : [], standardTerms };
  }
});

async function signedInCustomer(ctx: QueryCtx) {
  const viewer = await findViewerProfile(ctx);
  if (!viewer?.profile || viewer.profile.status !== "active") return null;
  return await ctx.db
    .query("customerAccounts")
    .withIndex("by_user", (q) => q.eq("userId", viewer.profile!._id))
    .first();
}

/**
 * Checkout with a payment option: places the order and its payment plan together. The terms
 * version the customer read must still be the option's current one.
 */
export const startCheckout = mutation({
  args: {
    ...ORDER_ARGS,
    optionId: v.id("paymentOptions"),
    termsVersion: v.number(),
    answers: v.array(v.object({ key: v.string(), value: v.string() })),
    // Checkout with Kattale only: the buyer's contribution to the Solar Switch App Academy, in
    // shillings (UGX has no minor units). Required there, refused anywhere else.
    contributionMinor: v.optional(v.number()),
    // An application only (instalments, pay as you use, save up for it with an outside provider):
    // the plan the buyer proposes, the version of the standard terms they accepted, and the
    // reminders they allow (in the app always). Required there, refused anywhere else.
    proposal: v.optional(planShapeArg),
    standardTermsVersion: v.optional(v.number()),
    reminderConsent: v.optional(v.object({ call: v.boolean(), sms: v.boolean(), email: v.boolean() }))
  },
  handler: async (ctx, args) => {
    if (args.website) return null;
    const option = await ctx.db.get(args.optionId);
    if (!option || !usable(option)) throw new ConvexError("This payment option is not available any more. Please choose another.");
    if (option.category !== "kattale" && args.contributionMinor !== undefined) {
      throw new ConvexError("A contribution to the Academy is only taken with Checkout with Kattale.");
    }
    if (option.termsVersion !== args.termsVersion) {
      throw new ConvexError("The terms for this payment option have just changed. Please read and accept them again.");
    }
    const application = takesApplicationFee(option);
    if (!application && (args.proposal || args.standardTermsVersion !== undefined || args.reminderConsent)) {
      throw new ConvexError("A proposed payment plan is only taken with an application.");
    }
    const standard = application ? await currentStandardTerms(ctx, option.tenantId) : null;
    if (application) {
      if (!args.proposal) throw new ConvexError("Please propose your payment plan: the deposit, how many payments and how often.");
      if (!args.reminderConsent) throw new ConvexError("Please choose how we may remind you about your payments.");
      if (args.standardTermsVersion !== standard!.version) {
        throw new ConvexError("The standard terms for payment plans have just changed. Please read and accept them again.");
      }
    }
    if (args.answers.length > 40) throw new ConvexError("Too many answers.");
    const checked = checkAnswers(option.questions as Question[], Object.fromEntries(args.answers.map((a) => [a.key, a.value])));
    if (!checked.ok) throw new ConvexError(checked.message);
    if (option.accountsOnly && !(await signedInCustomer(ctx))) {
      throw new ConvexError("Please sign in to your Solar Switch account to use this payment option.");
    }

    const placed = await createShopOrder(ctx, args);
    if (placed.tenant._id !== option.tenantId) throw new ConvexError("This payment option is not available any more. Please choose another.");
    if (option.accountsOnly && !placed.account) {
      // A member of staff ordering for someone else: long-term plans belong to the customer's own account.
      throw new ConvexError("This payment option is only for customers paying from their own account.");
    }
    if (!fitsTotal(placed.totalMinor, option)) throw new ConvexError("This payment option does not take an order of this amount. Please choose another.");
    // Save in app: savings belong to the buyer's own account; no fee of any kind.
    const saving = isSaveInApp(option);
    if (saving && !placed.account) throw new ConvexError("Save in app is only for customers saving from their own account.");
    let contributionMinor: number | undefined;
    if (option.category === "kattale") {
      const contribution = checkContribution(args.contributionMinor, placed.currency);
      if (!contribution.ok) throw new ConvexError(contribution.message);
      contributionMinor = contribution.amount;
    }

    const info = connectorInfo(option.connector)!;
    const now = Date.now();
    // An application: the buyer pays only the application fee now (through Pesapal); the order
    // total, on the plan the buyer proposes, is what the provider is asked to approve.
    let proposal: Doc<"paymentPlans">["proposal"];
    if (application) {
      const p = args.proposal!;
      const checkedPlan = checkPlanShape(
        p,
        {
          totalMinor: placed.totalMinor,
          minDepositMinor: minDeposit(placed.totalMinor, option.minDepositPercent),
          maxInstalments: maxInstalments(p.frequency, option.maxMonths),
          maxAheadDays: MAX_FIRST_PAYMENT_DAYS
        },
        ugandaToday(now)
      );
      if (!checkedPlan.ok) throw new ConvexError(checkedPlan.message);
      proposal = checkedPlan.plan;
    }
    // With the plan charge of the standard terms (instalments, pay as you use).
    const proposedTotalMinor = proposal ? planTotal(placed.totalMinor, proposal.depositMinor, planChargePercent(standard!, option.category)) : undefined;
    const feeRule = applicationFeeOf(option);
    if (application && feeRule === null) throw new ConvexError("This payment option is not available any more. Please choose another.");
    const applicationFeeMinor = application ? applicationFeeFor(placed.totalMinor, feeRule!) : undefined;
    const feeMinor = application || saving ? 0 : feeFor(placed.totalMinor, option);
    const planId = await ctx.db.insert("paymentPlans", {
      tenantId: option.tenantId,
      orderId: placed.orderId,
      optionId: option._id,
      category: option.category,
      connector: option.connector,
      mode: option.mode,
      optionName: option.name,
      customerAccountId: placed.account?._id,
      currency: placed.currency,
      orderTotalMinor: placed.totalMinor,
      feeMinor,
      contributionMinor,
      applicationFeeMinor,
      payVia: application || saving ? APPLICATION_FEE_GATEWAY : undefined,
      amountMinor: applicationFeeMinor ?? placed.totalMinor + feeMinor + (contributionMinor ?? 0),
      status: !application && info.kind === "financier" ? "awaiting_decision" : "awaiting_payment",
      termsVersion: option.termsVersion,
      termsText: option.terms,
      termsAcceptedAt: now,
      answers: checked.answers,
      proposal,
      proposedTotalMinor,
      standardTerms: standard ? { ...standard, acceptedAt: now } : undefined,
      reminderConsent: args.reminderConsent ? { ...args.reminderConsent, inApp: true } : undefined,
      accessKey: randomKey(24),
      createdAt: now,
      updatedAt: now
    });
    await ctx.db.patch(placed.orderId, { paymentPlanId: planId, payment: { status: "awaiting" }, updatedAt: now });
    if (application || info.kind === "gateway" || info.kind === "test") {
      await openPayment(ctx, (await ctx.db.get(planId))!);
    }
    const plan = (await ctx.db.get(planId))!;
    // Save in app: the buyer goes to their wallet to save.
    return { orderId: placed.orderId, number: placed.number, planId, accessKey: plan.accessKey, saveInApp: saving };
  }
});

/**
 * A pending payment of what is still owed, for a gateway to take (sandbox: the test page). An
 * approved application: the payment due now on its plan (everything due by today, or else the
 * next payment).
 */
export async function openPayment(ctx: MutationCtx, plan: Doc<"paymentPlans">) {
  const ledger = await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect();
  const pending = ledger.find((row) => row.kind === "payment" && row.status === "pending");
  if (pending) return pending;
  const application = plan.applicationFeeMinor !== undefined;
  const onPlan = application && plan.status === "approved" && plan.schedule !== undefined;
  const due = onPlan ? planState(plan, ledger, Date.now())!.payNextMinor : plan.amountMinor - paidSoFar(ledger);
  if (due <= 0) return null;
  // Mobile money in parts: at most the limit in one payment.
  const owed = partAmount(due, momoLimitMinor(plan.currency), plan.payInParts === true);
  const id = await ctx.db.insert("paymentLedger", {
    tenantId: plan.tenantId,
    planId: plan._id,
    orderId: plan.orderId,
    kind: "payment",
    amountMinor: owed,
    currency: plan.currency,
    status: "pending",
    connector: plan.payVia ?? plan.connector,
    mode: plan.mode,
    reference: `PAY-${randomKey(10)}`,
    purpose: application ? (onPlan ? "instalment" : "application_fee") : undefined,
    createdAt: Date.now()
  });
  return await ctx.db.get(id);
}

export function paidSoFar(ledger: Doc<"paymentLedger">[]) {
  let paid = 0;
  for (const row of ledger) {
    if (row.status !== "succeeded") continue;
    if (row.kind === "payment") paid += row.amountMinor;
    if (row.kind === "refund") paid -= row.amountMinor;
  }
  return paid;
}

/** What has been paid toward an approved application's plan (its fee not included). */
export function paidOnPlan(ledger: Doc<"paymentLedger">[]) {
  return paidSoFar(ledger.filter((row) => row.purpose === "instalment"));
}

/** Where each payment of an approved application stands today (null: no approved plan). */
export function planState(plan: Doc<"paymentPlans">, ledger: Doc<"paymentLedger">[], now: number) {
  if (!plan.schedule) return null;
  return scheduleState(plan.schedule.items, paidOnPlan(ledger), ugandaToday(now), plan.standardTerms?.graceDays ?? 0);
}

export async function planForCustomer(ctx: QueryCtx, planId: Id<"paymentPlans">, key: string) {
  const plan = await ctx.db.get(planId);
  // The key is the plan's secret: the same answer for a missing plan and a wrong key.
  if (!plan || key.length !== plan.accessKey.length || key !== plan.accessKey) throw new ConvexError("This payment link is not valid.");
  return plan;
}

/** The customer's payment page: where the plan stands, and (sandbox test option) the test buttons. */
export const planStatus = query({
  args: { planId: v.id("paymentPlans"), key: v.string() },
  handler: async (ctx, args) => {
    const plan = await planForCustomer(ctx, args.planId, args.key);
    const order = await ctx.db.get(plan.orderId);
    const ledger = await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect();
    const settings = await ctx.db
      .query("publicEstimatorSettings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", plan.tenantId))
      .unique();
    const option = await ctx.db.get(plan.optionId);
    // An approved application: the next payment on its plan; otherwise what is still owed.
    const onPlan = plan.status === "approved" ? planState(plan, ledger, Date.now()) : null;
    const saving = isSaveInApp(plan);
    // Save in app: top-ups start from the wallet, never from here.
    const due = saving ? 0 : onPlan ? onPlan.payNextMinor : Math.max(0, plan.amountMinor - paidSoFar(ledger));
    const payOnline = (plan.payVia ?? plan.connector) === "pesapal" && (plan.status === "awaiting_payment" || onPlan !== null) && due > 0;
    // Mobile money takes at most UGX 5,000,000 in one payment: above that the buyer chooses card
    // (one payment) or mobile money in parts.
    const limit = momoLimitMinor(plan.currency);
    const overLimit = payOnline && limit !== null && due > limit;
    const owed = partAmount(due, limit, overLimit && plan.payInParts === true);
    return {
      savings: saving ? savingsBalance(ledger, plan.status === "paid" ? plan.amountMinor : 0) : null,
      // Checkout with Kattale: the Academy contribution (part of amountMinor).
      contributionMinor: plan.contributionMinor ?? 0,
      // A gateway with its own payment page (Pesapal): the "Pay now" button, and its own service
      // fee, which it adds on that page (not part of the bill): the rate and the likely amount.
      payOnline,
      payNowMinor: owed,
      // Above the mobile money limit: the limit, what is due in all, how many parts it takes, and
      // the buyer's choice (null: not chosen yet; Pay now waits for it).
      momo: overLimit ? { limitMinor: limit, dueMinor: due, parts: momoParts(due, limit), inParts: plan.payInParts ?? null } : null,
      // An approved application's plan: its total, what is paid toward it, and the next payment.
      onPlan: onPlan ? { totalMinor: onPlan.totalMinor, paidMinor: onPlan.paidMinor, remainingMinor: onPlan.remainingMinor, next: onPlan.next, missedCount: onPlan.missedCount } : null,
      providerName: connectorInfo(plan.payVia ?? plan.connector)?.name ?? "",
      // An application: its non-refundable fee (the whole of amountMinor) and who decides on it.
      applicationFeeMinor: plan.applicationFeeMinor ?? null,
      financierName: option?.providerName || connectorInfo(plan.connector)?.name || "",
      providerFeePercent: option?.providerFeePercent ?? null,
      providerFeeEstimateMinor: providerFeeEstimate(owed, option?.providerFeePercent),
      number: order?.number ?? null,
      category: plan.category,
      categoryLabel: CATEGORY_LABELS[plan.category],
      optionName: plan.optionName,
      kind: connectorInfo(plan.connector)?.kind ?? "gateway",
      sandbox: plan.mode === "sandbox",
      status: plan.status,
      currency: plan.currency,
      exponent: currencyExponent(plan.currency),
      orderTotalMinor: plan.orderTotalMinor,
      feeMinor: plan.feeMinor,
      amountMinor: plan.amountMinor,
      paidMinor: paidSoFar(ledger),
      termsVersion: plan.termsVersion,
      decision: plan.decision ? plan.decision.outcome : null,
      payments: ledger
        .filter((row) => (row.kind === "payment" || row.kind === "refund") && row.note !== CHANGED_HOW)
        .map((row) => ({ reference: row.reference, kind: row.kind, amountMinor: row.amountMinor, status: row.status, at: row.settledAt ?? row.createdAt })),
      canTest: plan.connector === "test" && plan.mode === "sandbox" && plan.status === "awaiting_payment",
      whatsappNumber: settings?.supportWhatsappNumber ?? settings?.whatsappNumber ?? null
    };
  }
});

/**
 * On the payment page: the order's items, when the signed-in buyer can still change them (their
 * own order, nothing paid or on its way). Null otherwise.
 */
export const changeInfo = query({
  args: { planId: v.id("paymentPlans"), key: v.string() },
  handler: async (ctx, args) => {
    const plan = await planForCustomer(ctx, args.planId, args.key);
    const order = await ctx.db.get(plan.orderId);
    const viewer = await findViewerProfile(ctx);
    if (!order || !viewer?.profile || !order.customerAccountId) return null;
    const account = await ctx.db.get(order.customerAccountId);
    if (!account || account.userId !== viewer.profile._id) return null;
    if (!(await changeableOrder(ctx, order))) return null;
    return {
      orderId: order._id,
      number: order.number ?? "",
      deliveryLocation: order.deliveryLocation,
      note: order.note ?? "",
      items: order.items.map((i) => ({ productId: i.productId, quantity: i.quantity }))
    };
  }
});

/**
 * Above the mobile money limit: the buyer pays by mobile money in parts (true) or by card in one
 * payment (false). A payment opened for the other amount and not paid yet is closed, so the next
 * "Pay now" asks for the right amount (money that still arrives on its page is recorded).
 */
/** The note on a payment closed because the buyer changed how to pay: not a failed try. */
export const CHANGED_HOW = "Changed how to pay";

export const choosePayInParts = mutation({
  // null: back to choosing.
  args: { planId: v.id("paymentPlans"), key: v.string(), inParts: v.union(v.boolean(), v.null()) },
  handler: async (ctx, args) => {
    const plan = await planForCustomer(ctx, args.planId, args.key);
    if ((plan.payVia ?? plan.connector) !== "pesapal") throw new ConvexError("This plan is not paid through Pesapal.");
    const onPlan = plan.status === "approved" && plan.applicationFeeMinor !== undefined && plan.schedule !== undefined;
    if (plan.status !== "awaiting_payment" && !onPlan) throw new ConvexError("This plan is not waiting for a payment.");
    const inParts = args.inParts ?? undefined;
    if (plan.payInParts === inParts) return { ok: true };
    const now = Date.now();
    await ctx.db.patch(plan._id, { payInParts: inParts, updatedAt: now });
    const ledger = await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect();
    const pending = ledger.find((row) => row.kind === "payment" && row.status === "pending");
    if (pending) await ctx.db.patch(pending._id, { status: "failed", note: CHANGED_HOW, settledAt: now });
    return { ok: true };
  }
});

/**
 * Sandbox test option only: settles the pending payment as the customer chose, as a real
 * provider's confirmation would. A failed payment can be tried again.
 */
export const sandboxSettle = mutation({
  args: { planId: v.id("paymentPlans"), key: v.string(), outcome: v.union(v.literal("succeeded"), v.literal("failed")) },
  handler: async (ctx, args) => {
    const plan = await planForCustomer(ctx, args.planId, args.key);
    if (plan.connector !== "test" || plan.mode !== "sandbox") throw new ConvexError("Only sandbox test payments can be settled here.");
    if (plan.status !== "awaiting_payment") throw new ConvexError("This plan is not waiting for a payment.");
    const pending = await openPayment(ctx, plan);
    if (!pending) throw new ConvexError("Nothing is owed on this plan.");
    const now = Date.now();
    await ctx.db.patch(pending._id, {
      status: args.outcome,
      providerReference: `SANDBOX-${randomKey(8)}`,
      note: args.outcome === "succeeded" ? "Sandbox: payment succeeded" : "Sandbox: payment failed",
      settledAt: now
    });
    if (args.outcome === "succeeded") await settleIfPaid(ctx, plan._id, `sandbox ${pending.reference}`);
    return { ok: true };
  }
});

/**
 * Marks the plan and its order paid once the ledger covers the whole amount. A plan with an
 * Academy contribution (Checkout with Kattale) credits it, in full, to the Academy fund.
 */
export async function settleIfPaid(ctx: MutationCtx, planId: Id<"paymentPlans">, reference: string) {
  const plan = (await ctx.db.get(planId))!;
  // Save in app: a top-up only adds to the savings; the buyer chooses when to buy.
  if (isSaveInApp(plan)) return false;
  const ledger = await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", planId)).collect();
  const now = Date.now();
  if (plan.applicationFeeMinor !== undefined) {
    if (plan.status === "awaiting_payment") {
      // An application: the fee is paid, so the application goes to the provider for its
      // decision. The order itself is not paid.
      if (paidSoFar(ledger.filter((row) => row.purpose !== "instalment")) < plan.applicationFeeMinor) return false;
      await ctx.db.patch(planId, { status: "awaiting_decision", updatedAt: now });
      return true;
    }
    // An approved application: the order is paid once every payment on its plan is.
    if (plan.status !== "approved" || !plan.schedule || paidOnPlan(ledger) < plan.schedule.totalMinor) return false;
    await ctx.db.patch(planId, { status: "paid", updatedAt: now });
    await ctx.db.patch(plan.orderId, { payment: { status: "paid", paidAt: now, paidBy: "payment plan", reference }, updatedAt: now });
    return true;
  }
  if (paidSoFar(ledger) < plan.amountMinor) return false;
  await ctx.db.patch(planId, { status: "paid", updatedAt: now });
  await ctx.db.patch(plan.orderId, { payment: { status: "paid", paidAt: now, paidBy: "payment plan", reference }, updatedAt: now });
  await creditAcademy(ctx, plan, reference, now);
  return true;
}

/** The plan's contribution, credited to the Academy fund once (whatever confirms it twice). */
async function creditAcademy(ctx: MutationCtx, plan: Doc<"paymentPlans">, reference: string, now: number) {
  if (!plan.contributionMinor) return;
  const entries = await ctx.db.query("academyFund").withIndex("by_plan", (q) => q.eq("planId", plan._id)).collect();
  if (entries.some((e) => e.kind === "contribution")) return;
  const order = await ctx.db.get(plan.orderId);
  await ctx.db.insert("academyFund", {
    tenantId: plan.tenantId,
    kind: "contribution",
    amountMinor: plan.contributionMinor,
    currency: plan.currency,
    planId: plan._id,
    orderId: plan.orderId,
    orderNumber: order?.number ?? "",
    contributorName: order?.customerName ?? "",
    customerAccountId: plan.customerAccountId,
    reference,
    createdAt: now
  });
}

/**
 * A payment the provider reversed (a chargeback): the money left, so the ledger gets a refund row
 * and, if the plan had been paid, it waits for payment again and the Academy fund records the
 * contribution leaving. Contributions are never refunded by us; this only follows the provider.
 */
export async function recordReversal(ctx: MutationCtx, payment: Doc<"paymentLedger">, note: string) {
  const reference = `REV-${payment.reference}`;
  if (await ctx.db.query("paymentLedger").withIndex("by_reference", (q) => q.eq("reference", reference)).first()) return false;
  const now = Date.now();
  await ctx.db.insert("paymentLedger", {
    tenantId: payment.tenantId,
    planId: payment.planId,
    orderId: payment.orderId,
    kind: "refund",
    amountMinor: payment.amountMinor,
    currency: payment.currency,
    status: "succeeded",
    connector: payment.connector,
    mode: payment.mode,
    reference,
    providerReference: payment.providerReference,
    note,
    purpose: payment.purpose,
    createdAt: now,
    settledAt: now
  });
  const plan = await ctx.db.get(payment.planId);
  if (plan?.applicationFeeMinor !== undefined) {
    if (payment.purpose === "instalment") {
      // A payment on an approved plan was reversed: a plan paid in full is open again.
      if (plan.status === "paid") {
        await ctx.db.patch(plan._id, { status: "approved", updatedAt: now });
        await ctx.db.patch(plan.orderId, { payment: { status: "awaiting" }, updatedAt: now });
      }
      return true;
    }
    // An application whose fee was reversed waits for the fee again before the provider decides.
    if (plan.status === "awaiting_decision") await ctx.db.patch(plan._id, { status: "awaiting_payment", updatedAt: now });
    return true;
  }
  if (!plan || plan.status !== "paid") return true;
  await ctx.db.patch(plan._id, { status: "awaiting_payment", updatedAt: now });
  await ctx.db.patch(plan.orderId, { payment: { status: "awaiting" }, updatedAt: now });
  const credited = (await ctx.db.query("academyFund").withIndex("by_plan", (q) => q.eq("planId", plan._id)).collect()).reduce((sum, e) => sum + e.amountMinor, 0);
  if (credited > 0) {
    const order = await ctx.db.get(plan.orderId);
    await ctx.db.insert("academyFund", {
      tenantId: plan.tenantId,
      kind: "reversal",
      amountMinor: -credited,
      currency: plan.currency,
      planId: plan._id,
      orderId: plan.orderId,
      orderNumber: order?.number ?? "",
      contributorName: order?.customerName ?? "",
      customerAccountId: plan.customerAccountId,
      reference,
      createdAt: now
    });
  }
  return true;
}

// ------------------------------------------------------------------ super admin

const optionFields = {
  category: categoryArg,
  connector: v.string(),
  mode: v.union(v.literal("sandbox"), v.literal("live")),
  name: v.string(),
  description: v.optional(v.string()),
  providerName: v.optional(v.string()),
  providerContact: v.optional(v.string()),
  sortOrder: v.optional(v.number()),
  minTotalMinor: v.optional(v.number()),
  maxTotalMinor: v.optional(v.number()),
  feePercent: v.optional(v.number()),
  feeFixedMinor: v.optional(v.number()),
  refundFeeMinor: v.optional(v.number()),
  providerFeePercent: v.optional(v.number()),
  applicationFeePercent: v.optional(v.number()),
  applicationFeeFixedMinor: v.optional(v.number()),
  minDepositPercent: v.optional(v.number()),
  maxMonths: v.optional(v.number()),
  accountsOnly: v.boolean(),
  comingSoon: v.optional(v.boolean()),
  terms: v.string(),
  questions: v.array(questionArg)
};

/** Super admin: every payment option, the connectors and the categories, for the Payments page. */
export const adminOptions = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requirePaymentsAdmin(ctx, args.tenantId);
    const tenant = await ctx.db.get(args.tenantId);
    const options = [];
    for (const category of PAYMENT_CATEGORIES) {
      const rows = await ctx.db
        .query("paymentOptions")
        .withIndex("by_tenant_category", (q) => q.eq("tenantId", args.tenantId).eq("category", category))
        .collect();
      options.push(...rows.sort((a, b) => a.sortOrder - b.sortOrder));
    }
    return {
      currency: tenant?.defaultCurrency ?? "UGX",
      exponent: currencyExponent(tenant?.defaultCurrency ?? "UGX"),
      categories: PAYMENT_CATEGORIES.map((c) => ({ key: c, label: CATEGORY_LABELS[c] })),
      connectors: CONNECTORS,
      // Which Pesapal key sets are in place (Convex environment variables, see convex/lib/pesapal.ts).
      pesapalKeys: { sandbox: connected("pesapal", "sandbox"), live: connected("pesapal", "live") },
      options: options.map((o) => ({ ...o, live: usable(o) }))
    };
  }
});

/** Super admin: the Solar Switch App Academy fund: its balance and every entry, newest first. */
export const academyFund = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    await requirePaymentsAdmin(ctx, args.tenantId);
    const tenant = await ctx.db.get(args.tenantId);
    const currency = tenant?.defaultCurrency ?? "UGX";
    let balanceMinor = 0;
    let contributions = 0;
    const entries = [];
    for await (const e of ctx.db.query("academyFund").withIndex("by_tenant_time", (q) => q.eq("tenantId", args.tenantId)).order("desc")) {
      if (e.currency === currency) balanceMinor += e.amountMinor;
      if (e.kind === "contribution") contributions += 1;
      if (entries.length < 200) {
        entries.push({
          id: e._id,
          kind: e.kind,
          amountMinor: e.amountMinor,
          currency: e.currency,
          orderNumber: e.orderNumber,
          contributorName: e.contributorName,
          reference: e.reference,
          at: e.createdAt
        });
      }
    }
    return { currency, exponent: currencyExponent(currency), balanceMinor, contributions, entries };
  }
});

function whole(n: number | undefined, label: string, max: number) {
  if (n === undefined) return undefined;
  if (!Number.isFinite(n) || n < 0 || n > max || Math.round(n) !== n) throw new ConvexError(`${label} must be a whole number from 0 to ${max.toLocaleString("en-US")}.`);
  return n;
}

function percent(n: number | undefined, label: string) {
  if (n === undefined) return undefined;
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new ConvexError(`${label} must be from 0 to 100.`);
  return Math.round(n * 100) / 100;
}

/** Super admin: adds or changes a payment option. Changed terms get a new version number. */
export const saveOption = mutation({
  args: { tenantId: v.id("tenants"), optionId: v.optional(v.id("paymentOptions")), ...optionFields },
  handler: async (ctx, args) => {
    const { profile } = await requirePaymentsAdmin(ctx, args.tenantId);
    const info = connectorInfo(args.connector);
    if (!info) throw new ConvexError("Choose a provider connection.");
    if (!placeableIn(info, args.category)) throw new ConvexError(`${info.name} cannot be used for "${CATEGORY_LABELS[args.category]}".`);
    // Instalments, pay as you use, save up for it with an outside provider: an application with a fee.
    const application = takesApplicationFee({ category: args.category, connector: args.connector });
    const name = args.name.trim();
    if (!name || name.length > 80) throw new ConvexError("The option needs a name of up to 80 letters.");
    const terms = args.terms.trim();
    if (!terms) throw new ConvexError("Write the option's terms and conditions: customers must accept them before paying.");
    if (terms.length > MAX_TERMS) throw new ConvexError("The terms are too long.");
    const mode = info.sandboxOnly ? "sandbox" : args.mode;
    const minTotalMinor = whole(args.minTotalMinor, "Smallest order", 1e13);
    const maxTotalMinor = whole(args.maxTotalMinor, "Largest order", 1e13);
    if (minTotalMinor !== undefined && maxTotalMinor !== undefined && minTotalMinor > maxTotalMinor) throw new ConvexError("The smallest order is bigger than the largest.");
    const longTerm = LONG_TERM.includes(args.category);
    const maxMonths = longTerm ? whole(args.maxMonths ?? 6, "Longest plan (months)", 60) : undefined;

    // Pay as you use: the customer's agreement to share the application with the financier.
    let questions = args.questions.map((q) => ({
      ...q,
      key: q.key.trim(),
      label: q.label.trim(),
      help: q.help?.trim() || undefined,
      options: q.type === "choice" ? (q.options ?? []).map((o) => o.trim()).filter(Boolean) : undefined
    }));
    if ((info.kind === "financier" || application) && !questions.some((q) => q.key === CONSENT_KEY)) {
      questions = [
        ...questions,
        {
          key: CONSENT_KEY,
          label: `I agree that Solar Switch shares my application and these answers with ${args.providerName?.trim() || (info.kind === "financier" ? "the financier" : info.name)} so it can decide on it.`,
          type: "consent" as const,
          required: true,
          help: undefined,
          options: undefined
        }
      ];
    }
    const problem = checkQuestions(questions);
    if (problem) throw new ConvexError(problem);

    const now = Date.now();
    const fields = {
      category: args.category,
      connector: args.connector,
      mode,
      name,
      description: args.description?.trim() || undefined,
      providerName: args.providerName?.trim() || undefined,
      providerContact: args.providerContact?.trim() || undefined,
      sortOrder: whole(args.sortOrder ?? 0, "Order on the page", 1000) ?? 0,
      minTotalMinor,
      maxTotalMinor,
      // An application charges only its application fee at checkout: no other fee on the order.
      feePercent: application ? undefined : percent(args.feePercent, "Fee %"),
      feeFixedMinor: application ? undefined : whole(args.feeFixedMinor, "Fixed fee", 1e12),
      applicationFeePercent: application ? percent(args.applicationFeePercent, "Application fee %") : undefined,
      applicationFeeFixedMinor: application ? whole(args.applicationFeeFixedMinor, "Fixed application fee", 1e12) : undefined,
      refundFeeMinor: whole(args.refundFeeMinor, "Refund fee", 1e12),
      // Only a gateway that adds its own fee on its page has one to estimate.
      providerFeePercent: info.kind === "gateway" || application ? percent(args.providerFeePercent, "Provider's service fee %") : undefined,
      minDepositPercent: longTerm ? percent(args.minDepositPercent, "Minimum deposit %") : undefined,
      maxMonths,
      reservePercent: longTerm ? 80 : undefined,
      priceHoldDays: longTerm ? 30 : undefined,
      // Long-term plans and financing belong to a customer's own account; paying in full and
      // Checkout with Kattale are one payment, open to guests unless the option says otherwise.
      accountsOnly: args.category === "full" || args.category === "kattale" ? args.accountsOnly : true,
      comingSoon: args.comingSoon ?? false,
      terms,
      questions,
      updatedAt: now,
      updatedBy: profile.displayName ?? profile.email ?? undefined
    };

    if (args.optionId) {
      const existing = await ctx.db.get(args.optionId);
      if (!existing || existing.tenantId !== args.tenantId) throw new ConvexError("That payment option no longer exists.");
      const termsVersion = existing.terms === terms ? existing.termsVersion : existing.termsVersion + 1;
      // A planned connector, a Coming-soon-only place, or a change of provider cannot stay on.
      const enabled = existing.enabled && canGoLive(info, args.category) && (!application || (args.applicationFeePercent ?? 0) > 0 || (args.applicationFeeFixedMinor ?? 0) > 0);
      await ctx.db.patch(existing._id, { ...fields, termsVersion, enabled });
      await recordAudit(ctx, profile, {
        tenantId: args.tenantId,
        action: "paymentOption.updated",
        entityType: "paymentOptions",
        entityId: existing._id,
        summary: `Changed payment option "${name}"${termsVersion !== existing.termsVersion ? ` (terms now version ${termsVersion})` : ""}`
      });
      return { optionId: existing._id, termsVersion };
    }
    const optionId = await ctx.db.insert("paymentOptions", { tenantId: args.tenantId, ...fields, enabled: false, termsVersion: 1, createdAt: now });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "paymentOption.created",
      entityType: "paymentOptions",
      entityId: optionId,
      summary: `Added payment option "${name}" (${CATEGORY_LABELS[args.category]}, ${info.name}), switched off`
    });
    return { optionId, termsVersion: 1 };
  }
});

/** Super admin: shows or hides an option at checkout. Planned connectors cannot be switched on. */
export const setOptionEnabled = mutation({
  args: { tenantId: v.id("tenants"), optionId: v.id("paymentOptions"), enabled: v.boolean() },
  handler: async (ctx, args) => {
    const { profile } = await requirePaymentsAdmin(ctx, args.tenantId);
    const option = await ctx.db.get(args.optionId);
    if (!option || option.tenantId !== args.tenantId) throw new ConvexError("That payment option no longer exists.");
    if (args.enabled) checkCanSwitchOn(option);
    await ctx.db.patch(option._id, { enabled: args.enabled, updatedAt: Date.now() });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: args.enabled ? "paymentOption.enabled" : "paymentOption.disabled",
      entityType: "paymentOptions",
      entityId: option._id,
      summary: `${args.enabled ? "Switched on" : "Switched off"} payment option "${option.name}"`
    });
    return { ok: true };
  }
});

/** Throws, in words, when an option cannot be switched on. */
function checkCanSwitchOn(option: Doc<"paymentOptions">) {
  const info = connectorInfo(option.connector);
  if (!info) throw new ConvexError("This provider is not connected yet, so this option cannot be switched on.");
  if (!canGoLive(info, option.category)) {
    throw new ConvexError(
      !info.ready && info.categories.includes(option.category)
        ? `${info.name} is not connected yet, so this option cannot be switched on.`
        : `${info.name} is only listed as Coming soon under "${CATEGORY_LABELS[option.category]}" for now, so this option cannot be switched on.`
    );
  }
  if (takesApplicationFee(option) && applicationFeeOf(option) === null) {
    throw new ConvexError("Set the application fee (a % of the order total and/or a fixed amount) on this option before switching it on.");
  }
}

/**
 * Operator only (run from the command line with the deploy key, never from the site): switches
 * an option on or off and/or gives it new terms ("starter": the starting terms of its category,
 * as the Payments page would, e.g. to replace a placeholder's "Coming soon" text). The same checks
 * as the Payments page; a change of terms is a new version. Recorded in the activity log.
 *
 *   npx convex run payments:operatorSetOption '{"optionId":"…","enabled":true,"terms":"starter"}'
 */
export const operatorSetOption = internalMutation({
  args: {
    optionId: v.id("paymentOptions"),
    enabled: v.optional(v.boolean()),
    terms: v.optional(v.string()),
    comingSoon: v.optional(v.boolean())
  },
  handler: async (ctx, args) => {
    const option = await ctx.db.get(args.optionId);
    if (!option) throw new ConvexError("That payment option no longer exists.");
    const patch: Partial<Doc<"paymentOptions">> = { updatedAt: Date.now(), updatedBy: "operator" };
    if (args.terms !== undefined) {
      const terms = (args.terms === "starter" ? starterTerms(option.category, takesApplicationFee(option)) : args.terms).trim();
      if (!terms || terms.length > MAX_TERMS) throw new ConvexError("Write the terms (at most 20,000 characters).");
      if (terms !== option.terms) Object.assign(patch, { terms, termsVersion: option.termsVersion + 1 });
    }
    if (args.comingSoon !== undefined) patch.comingSoon = args.comingSoon;
    if (args.enabled !== undefined) {
      if (args.enabled) checkCanSwitchOn(option);
      patch.enabled = args.enabled;
    }
    await ctx.db.patch(option._id, patch);
    const admin = await ctx.db
      .query("memberships")
      .withIndex("by_tenant", (q) => q.eq("tenantId", option.tenantId))
      .filter((q) => q.eq(q.field("role"), "super_admin"))
      .first();
    const actor = admin ? await ctx.db.get(admin.userId) : null;
    if (actor) {
      await recordAudit(ctx, actor, {
        tenantId: option.tenantId,
        action: "paymentOption.operator",
        entityType: "paymentOptions",
        entityId: option._id,
        summary: `Operator (command line) updated payment option "${option.name}": ${[
          args.enabled !== undefined ? (args.enabled ? "switched on" : "switched off") : null,
          patch.termsVersion ? `terms version ${patch.termsVersion}` : null,
          args.comingSoon !== undefined ? `Coming soon ${args.comingSoon ? "on" : "off"}` : null
        ].filter(Boolean).join(", ") || "no change"}`
      });
    }
    const updated = (await ctx.db.get(option._id))!;
    return { name: updated.name, category: updated.category, enabled: updated.enabled, termsVersion: updated.termsVersion, live: usable(updated) };
  }
});

/**
 * The "Coming soon" placeholders checkout shows under each button, as payment options in test
 * mode, switched off, which the super admin can then change on the Payments page.
 */
const PLACEHOLDERS: { category: PaymentCategory; connector: string; name?: string; description?: string }[] = [
  { category: "full", connector: "pesapal" },
  { category: "full", connector: "micropay" },
  { category: "instalments", connector: "pesapal" },
  { category: "instalments", connector: "micropay" },
  { category: "payg", connector: "payplug" },
  { category: "wallet", connector: "sevenhills_sacco", description: "Your savings go into your Solar Switch App wallet." },
  { category: "wallet", connector: "solar_switch_wallet", name: "Save in app", description: "Save toward your item in your Solar Switch App wallet, in amounts you choose. No application fee." }
];

/**
 * Adds the Coming soon placeholders to a company (by its slug) where it has no option of that
 * provider in that category yet. Safe to run again. Run from the command line:
 *   npx convex run payments:addPlaceholders '{"slug":"lumina"}' --deployment <dev deployment>
 */
export const addPlaceholders = internalMutation({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const tenant = await ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", args.slug)).unique();
    if (!tenant) throw new ConvexError(`No company "${args.slug}".`);
    const added: string[] = [];
    for (const [i, p] of PLACEHOLDERS.entries()) {
      const info = connectorInfo(p.connector);
      if (!info || !placeableIn(info, p.category)) continue;
      const existing = await ctx.db
        .query("paymentOptions")
        .withIndex("by_tenant_category", (q) => q.eq("tenantId", tenant._id).eq("category", p.category))
        .collect();
      if (existing.some((o) => o.connector === p.connector)) continue;
      const now = Date.now();
      await ctx.db.insert("paymentOptions", {
        tenantId: tenant._id,
        category: p.category,
        connector: p.connector,
        mode: "sandbox",
        enabled: false,
        comingSoon: true,
        name: p.name ?? "By MoMo, by card",
        description: p.description,
        providerName: info.name,
        sortOrder: 10 + i,
        accountsOnly: !(p.category === "full" || p.category === "kattale"),
        ...(LONG_TERM.includes(p.category) ? { maxMonths: 6, reservePercent: 80, priceHoldDays: 30 } : {}),
        termsVersion: 1,
        terms: takesApplicationFee(p)
          ? `Coming soon: ${CATEGORY_LABELS[p.category]} through ${info.name}. This is an application: at checkout you pay only a non-refundable application fee (a % of your order total) by mobile money or card through Pesapal, and we send your order details to ${info.name} for approval. The full terms will be published here before this option opens.`
          : `Coming soon: ${CATEGORY_LABELS[p.category]} by mobile money or card, through ${info.name}. The full terms will be published here before this option opens.`,
        questions: [],
        createdAt: now,
        updatedAt: now,
        updatedBy: "Coming soon placeholders"
      });
      added.push(`${CATEGORY_LABELS[p.category]}: ${info.name}`);
    }
    return { added };
  }
});

const STATUS_FILTER = v.optional(v.union(v.literal("open"), v.literal("all")));
const OPEN: readonly Doc<"paymentPlans">["status"][] = ["awaiting_payment", "awaiting_decision", "approved"];

/** Super admin: payment plans, newest first, with what has been paid. */
export const adminPlans = query({
  args: { tenantId: v.id("tenants"), show: STATUS_FILTER },
  handler: async (ctx, args) => {
    await requirePaymentsAdmin(ctx, args.tenantId);
    const plans = await ctx.db
      .query("paymentPlans")
      .withIndex("by_tenant_time", (q) => q.eq("tenantId", args.tenantId))
      .order("desc")
      .take(200);
    const shown = args.show === "all" ? plans : plans.filter((p) => OPEN.includes(p.status));
    const rows = [];
    for (const plan of shown.slice(0, 100)) {
      const order = await ctx.db.get(plan.orderId);
      const ledger = await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect();
      rows.push({
        id: plan._id,
        number: order?.number ?? "",
        customerName: order?.customerName ?? "",
        category: plan.category,
        categoryLabel: CATEGORY_LABELS[plan.category],
        optionName: plan.optionName,
        kind: connectorInfo(plan.connector)?.kind ?? "gateway",
        sandbox: plan.mode === "sandbox",
        status: plan.status,
        currency: plan.currency,
        exponent: currencyExponent(plan.currency),
        amountMinor: plan.amountMinor,
        contributionMinor: plan.contributionMinor ?? 0,
        applicationFeeMinor: plan.applicationFeeMinor ?? null,
        paidMinor: paidSoFar(ledger),
        createdAt: plan.createdAt
      });
    }
    return rows;
  }
});

/** Super admin: one plan in full: answers, the terms as accepted, the ledger, the decision. */
export const adminPlan = query({
  args: { tenantId: v.id("tenants"), planId: v.id("paymentPlans") },
  handler: async (ctx, args) => {
    await requirePaymentsAdmin(ctx, args.tenantId);
    const plan = await ctx.db.get(args.planId);
    if (!plan || plan.tenantId !== args.tenantId) throw new ConvexError("That payment plan no longer exists.");
    const order = await ctx.db.get(plan.orderId);
    const option = await ctx.db.get(plan.optionId);
    const ledger = await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect();
    return {
      ...plan,
      kind: connectorInfo(plan.connector)?.kind ?? "gateway",
      categoryLabel: CATEGORY_LABELS[plan.category],
      exponent: currencyExponent(plan.currency),
      paidMinor: paidSoFar(ledger),
      providerName: option?.providerName ?? null,
      providerContact: option?.providerContact ?? null,
      order: order
        ? { number: order.number ?? "", customerName: order.customerName, customerPhone: order.customerPhone, deliveryLocation: order.deliveryLocation, items: order.items.map((i) => ({ name: `${i.brand} ${i.name}`, model: i.model, quantity: i.quantity, unitPriceMinor: i.unitPriceMinor })) }
        : null,
      ledger: ledger.map((row) => ({ ...row }))
    };
  }
});

/** Super admin: records a financier's decision on an application (general financier option). */
export const decideApplication = mutation({
  args: { tenantId: v.id("tenants"), planId: v.id("paymentPlans"), outcome: v.union(v.literal("approved"), v.literal("declined")), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { profile } = await requirePaymentsAdmin(ctx, args.tenantId);
    const plan = await ctx.db.get(args.planId);
    if (!plan || plan.tenantId !== args.tenantId) throw new ConvexError("That payment plan no longer exists.");
    if (plan.status !== "awaiting_decision") throw new ConvexError("This plan is not waiting for a financier's decision.");
    if (plan.applicationFeeMinor !== undefined && args.outcome === "approved") {
      // An application is approved with its payment plan (convex/applications.ts).
      throw new ConvexError("Approve an application on the Applications page, with its payment plan.");
    }
    const note = args.note?.trim().slice(0, 1000) || undefined;
    const now = Date.now();
    await ctx.db.patch(plan._id, {
      status: args.outcome,
      decision: { outcome: args.outcome, note, by: profile.displayName ?? profile.email ?? "super admin", at: now },
      updatedAt: now
    });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: `paymentPlan.${args.outcome}`,
      entityType: "paymentPlans",
      entityId: plan._id,
      summary: `Recorded the financier's decision on ${plan.optionName}: ${args.outcome}`
    });
    return { ok: true };
  }
});

/** Super admin: cancels a plan that is not fully paid. Payments already made stay on the ledger. */
export const cancelPlan = mutation({
  args: { tenantId: v.id("tenants"), planId: v.id("paymentPlans"), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { profile } = await requirePaymentsAdmin(ctx, args.tenantId);
    const plan = await ctx.db.get(args.planId);
    if (!plan || plan.tenantId !== args.tenantId) throw new ConvexError("That payment plan no longer exists.");
    if (plan.status === "paid" || plan.status === "cancelled") throw new ConvexError("A paid or cancelled plan cannot be cancelled.");
    const now = Date.now();
    // Payments not made yet lapse; a Save in app withdrawal still waiting is still owed to the buyer.
    const pending = (await ctx.db.query("paymentLedger").withIndex("by_plan_time", (q) => q.eq("planId", plan._id)).collect()).filter(
      (row) => row.status === "pending" && row.kind === "payment"
    );
    for (const row of pending) await ctx.db.patch(row._id, { status: "failed", note: "Plan cancelled", settledAt: now });
    await ctx.db.patch(plan._id, { status: "cancelled", updatedAt: now });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "paymentPlan.cancelled",
      entityType: "paymentPlans",
      entityId: plan._id,
      summary: `Cancelled the payment plan "${plan.optionName}"${args.note?.trim() ? `: ${args.note.trim().slice(0, 200)}` : ""}`
    });
    return { ok: true };
  }
});
