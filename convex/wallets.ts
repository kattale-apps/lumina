/**
 * Wallets (Stock Finance work package 2). Every account has one: staff, resellers, stock financiers
 * and customers. A wallet shows three parts: saved (top-ups not yet spent), cash back (purchase
 * prices returned when financed units sell) and earnings (agreed shares of margins).
 *
 *  - Top-ups: from the minimum in the Stock Finance settings (UGX 10,000), with no upper limit
 *    unless the super admin sets one. Until payment providers are connected, a finance agent marks
 *    each top-up received.
 *  - Spending: Sourcing shop orders and Stock Finance purchases can be paid from the wallet
 *    (top-ups first, then earnings, then cash back) instead of 100% at checkout.
 *  - Withdrawals: the owner asks in the app and the amount leaves the wallet at once. A finance
 *    agent reviews it and sends a one-time code to the email or phone the owner signs in with; the
 *    owner types the code in the app; the agent pays and records the payment reference. Rejected,
 *    cancelled, or not confirmed within the working days in the settings (5): the money returns.
 *
 * The ledger (convex/lib/ledger.ts) refuses anything that would take a wallet below zero.
 */
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { listActiveMemberships, requireUserProfile } from "./lib/auth";
import { OTP_MINUTES, normaliseLoginId, displayLoginId } from "./lib/identifier";
import { balances, creditLines, debitLines, findUserAccount, postTxn, reverseTxn, userAccount } from "./lib/ledger";
import { currencyExponent, formatMinorUnits } from "./lib/money";
import { generateOtp, sendOtp } from "./lib/otp";
import { PURCHASE_ORDER, WITHDRAW_ORDER, addWorkingDays, takeFrom, totalOf } from "./lib/stockFinance";
import { hashKey } from "./inbox";
import { NOT_FOUND, loadSettings, requireFinanceAgent } from "./stockFinanceAdmin";

type Ctx = QueryCtx | MutationCtx;

const OPEN_WITHDRAWAL = ["requested", "awaiting_confirmation", "confirmed"] as const;
const MAX_CODE_ATTEMPTS = 5;
const RESEND_GAP_MS = 60_000;

export function randomCode(prefix: string, length = 8) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return `${prefix}-${Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("")}`;
}

/**
 * The signed-in person and the company their wallet is with: the company they work in, or, for a
 * customer, the company of their customer account.
 */
export async function walletOwner(ctx: Ctx) {
  const { profile } = await requireUserProfile(ctx);
  const [first] = await listActiveMemberships(ctx, profile._id);
  if (first) return { profile, tenant: first.tenant, membership: first.membership as Doc<"memberships"> | null };
  const account = await ctx.db.query("customerAccounts").withIndex("by_user", (q) => q.eq("userId", profile._id)).first();
  const tenant = account ? await ctx.db.get(account.tenantId) : null;
  if (!tenant || tenant.status !== "active") throw new ConvexError("Your wallet opens once your account is linked to Solar Switch: place an order or ask customer care.");
  return { profile, tenant, membership: null as Doc<"memberships"> | null };
}

/** The email or phone this person signs in with (where withdrawal codes go). */
async function signInId(ctx: Ctx, profile: Doc<"userProfiles">) {
  const account = await ctx.db
    .query("authAccounts")
    .withIndex("userIdAndProvider", (q) => q.eq("userId", profile.authSubject as Id<"users">).eq("provider", "password"))
    .first();
  return normaliseLoginId(account?.providerAccountId ?? profile.email ?? profile.phone ?? null);
}

async function displayName(ctx: Ctx, id: Id<"userProfiles"> | undefined) {
  if (!id) return "Unknown";
  const p = await ctx.db.get(id);
  return p?.displayName || p?.email || p?.phone || "Unknown";
}

/** Financed units sold but still in the return window, for the wallet's "pending" line. */
async function pendingUnits(ctx: Ctx, profileId: Id<"userProfiles">) {
  let n = 0;
  for (const u of await ctx.db.query("financedUnits").withIndex("by_status_delivered", (q) => q.eq("status", "delivered")).collect()) {
    if (u.ownerUserId === profileId || u.shopUserId === profileId) n++;
  }
  return n;
}

/** The signed-in person's wallet. */
export const myWallet = query({
  args: {},
  handler: async (ctx) => {
    const { profile, tenant } = await walletOwner(ctx);
    const settings = await loadSettings(ctx, tenant._id);
    const account = await findUserAccount(ctx, tenant._id, profile._id);
    const parts = account ? await balances(ctx, account._id) : { saved: 0, cashback: 0, earnings: 0 };
    const entries = account
      ? await ctx.db.query("walletEntries").withIndex("by_account_time", (q) => q.eq("accountId", account._id)).order("desc").take(150)
      : [];
    const byTxn = new Map<string, { txnId: string; kind: string; amountMinor: number; note: string; at: number }>();
    for (const e of entries) {
      const row = byTxn.get(e.txnId) ?? { txnId: e.txnId, kind: e.kind, amountMinor: 0, note: e.note ?? "", at: e.createdAt };
      row.amountMinor += e.amountMinor;
      byTxn.set(e.txnId, row);
    }
    const topUps = await ctx.db.query("walletTopUps").withIndex("by_owner_time", (q) => q.eq("ownerUserId", profile._id)).order("desc").take(20);
    const withdrawals = await ctx.db.query("walletWithdrawals").withIndex("by_owner_time", (q) => q.eq("ownerUserId", profile._id)).order("desc").take(20);
    const login = await signInId(ctx, profile);
    return {
      currency: tenant.defaultCurrency,
      exponent: currencyExponent(tenant.defaultCurrency),
      parts,
      available: totalOf(parts),
      pendingUnits: await pendingUnits(ctx, profile._id),
      minTopUpMinor: settings.minTopUpMinor,
      topUpCapMinor: settings.topUpCapMinor,
      withdrawalWorkingDays: settings.withdrawalWorkingDays,
      codesGoTo: login ? displayLoginId(login) : null,
      phone: profile.phone ?? null,
      history: [...byTxn.values()],
      topUps: topUps.map((t) => ({ id: t._id, amountMinor: t.amountMinor, reference: t.reference, status: t.status, note: t.note ?? "", createdAt: t.createdAt })),
      withdrawals: withdrawals.map((w) => ({
        id: w._id,
        amountMinor: w.amountMinor,
        destination: w.destination,
        reference: w.reference,
        status: w.status,
        expectedBy: w.expectedBy,
        codeSent: Boolean(w.confirmSentAt),
        codeExpiresAt: w.confirmCodeExpiresAt ?? null,
        codeSentTo: w.confirmSentTo ?? "",
        sendError: w.confirmSendError ?? "",
        paymentReference: w.paymentReference ?? "",
        rejectReason: w.rejectReason ?? "",
        createdAt: w.createdAt
      }))
    };
  }
});

/** Asks to pay money into the wallet. It counts once a finance agent marks it received. */
export const requestTopUp = mutation({
  args: { amountMinor: v.number() },
  handler: async (ctx, args) => {
    const { profile, tenant } = await walletOwner(ctx);
    const settings = await loadSettings(ctx, tenant._id);
    if (!Number.isInteger(args.amountMinor) || args.amountMinor < settings.minTopUpMinor) {
      throw new ConvexError(`The smallest top-up is ${formatMinorUnits(settings.minTopUpMinor, tenant.defaultCurrency)}.`);
    }
    const account = await userAccount(ctx, tenant, profile._id);
    if (settings.topUpCapMinor !== null) {
      const awaiting = (await ctx.db.query("walletTopUps").withIndex("by_owner_time", (q) => q.eq("ownerUserId", profile._id)).collect())
        .filter((t) => t.status === "awaiting")
        .reduce((s, t) => s + t.amountMinor, 0);
      if ((await balances(ctx, account._id)).saved + awaiting + args.amountMinor > settings.topUpCapMinor) {
        throw new ConvexError(`Your wallet can hold at most ${formatMinorUnits(settings.topUpCapMinor, tenant.defaultCurrency)} in unspent top-ups.`);
      }
    }
    const reference = randomCode("TU");
    const id = await ctx.db.insert("walletTopUps", {
      tenantId: tenant._id, accountId: account._id, ownerUserId: profile._id, amountMinor: args.amountMinor,
      currency: tenant.defaultCurrency, reference, status: "awaiting", createdAt: Date.now()
    });
    await recordAudit(ctx, profile, {
      tenantId: tenant._id, action: "wallet.topup_requested", entityType: "walletTopUps", entityId: id,
      summary: `Top-up ${reference} of ${formatMinorUnits(args.amountMinor, tenant.defaultCurrency)} requested.`
    });
    return { reference };
  }
});

export const cancelTopUp = mutation({
  args: { topUpId: v.id("walletTopUps") },
  handler: async (ctx, args) => {
    const { profile } = await walletOwner(ctx);
    const t = await ctx.db.get(args.topUpId);
    if (!t || t.ownerUserId !== profile._id) throw new ConvexError(NOT_FOUND);
    if (t.status !== "awaiting") throw new ConvexError("Only a top-up still awaiting payment can be cancelled.");
    await ctx.db.patch(t._id, { status: "failed", note: "Cancelled by the owner.", markedAt: Date.now() });
    return { ok: true };
  }
});

/** Asks for money out. It leaves the wallet now and comes back if it is not confirmed in time or is rejected. */
export const requestWithdrawal = mutation({
  args: { amountMinor: v.number(), destination: v.string() },
  handler: async (ctx, args) => {
    const { profile, tenant } = await walletOwner(ctx);
    if (!(await signInId(ctx, profile))) throw new ConvexError("Your account has no sign-in email or phone to send the confirmation code to. Contact customer care.");
    const destination = args.destination.trim().slice(0, 120);
    if (destination.length < 6) throw new ConvexError("Enter the mobile money number or bank account in your own name to pay to.");
    const settings = await loadSettings(ctx, tenant._id);
    const account = await userAccount(ctx, tenant, profile._id);
    const parts = takeFrom(await balances(ctx, account._id), args.amountMinor, WITHDRAW_ORDER);
    const reference = randomCode("WD");
    const now = Date.now();
    const expectedBy = addWorkingDays(now, settings.withdrawalWorkingDays);
    const id = await ctx.db.insert("walletWithdrawals", {
      tenantId: tenant._id, accountId: account._id, ownerUserId: profile._id, amountMinor: args.amountMinor,
      currency: tenant.defaultCurrency, destination, reference, status: "requested", expectedBy, txnId: "pending", createdAt: now, updatedAt: now
    });
    const txnId = await postTxn(ctx, tenant, { lines: debitLines(account._id, parts), kind: "withdrawal", refTable: "walletWithdrawals", refId: id, note: reference });
    await ctx.db.patch(id, { txnId: txnId! });
    await recordAudit(ctx, profile, {
      tenantId: tenant._id, action: "wallet.withdrawal_requested", entityType: "walletWithdrawals", entityId: id,
      summary: `Withdrawal ${reference} of ${formatMinorUnits(args.amountMinor, tenant.defaultCurrency)} requested.`
    });
    return { reference, expectedBy };
  }
});

async function returnWithdrawal(ctx: MutationCtx, w: Doc<"walletWithdrawals">, status: "rejected" | "expired" | "cancelled", reason?: string) {
  const tenant = (await ctx.db.get(w.tenantId))!;
  await reverseTxn(ctx, tenant, w.txnId, { kind: "withdrawal_returned", refTable: "walletWithdrawals", refId: w._id, note: `${w.reference} ${status}` });
  await ctx.db.patch(w._id, { status, rejectReason: reason, confirmCodeHash: undefined, updatedAt: Date.now() });
}

/** The owner changes their mind before the withdrawal is confirmed. */
export const cancelWithdrawal = mutation({
  args: { withdrawalId: v.id("walletWithdrawals") },
  handler: async (ctx, args) => {
    const { profile } = await walletOwner(ctx);
    const w = await ctx.db.get(args.withdrawalId);
    if (!w || w.ownerUserId !== profile._id) throw new ConvexError(NOT_FOUND);
    if (w.status !== "requested" && w.status !== "awaiting_confirmation") throw new ConvexError("This withdrawal can no longer be cancelled.");
    await returnWithdrawal(ctx, w, "cancelled", "Cancelled by the owner.");
    return { ok: true };
  }
});

/** Makes a new code, keeps only its hash, and sends it to the owner's sign-in email or phone. */
async function issueCode(ctx: MutationCtx, w: Doc<"walletWithdrawals">) {
  const owner = (await ctx.db.get(w.ownerUserId))!;
  const login = await signInId(ctx, owner);
  if (!login) throw new ConvexError("The owner has no sign-in email or phone to send the code to.");
  if (w.confirmSentAt && Date.now() - w.confirmSentAt < RESEND_GAP_MS) throw new ConvexError("A code was just sent. Wait a minute before asking for another.");
  const code = generateOtp();
  const now = Date.now();
  await ctx.db.patch(w._id, {
    status: "awaiting_confirmation",
    confirmCodeHash: await hashKey(`${w._id}:${code}`),
    confirmCodeExpiresAt: now + OTP_MINUTES * 60_000,
    confirmAttempts: 0,
    confirmSentAt: now,
    confirmSentTo: displayLoginId(login),
    confirmSendError: undefined,
    updatedAt: now
  });
  await ctx.scheduler.runAfter(0, internal.wallets.deliverCode, { withdrawalId: w._id, to: login.value, code });
}

/** Finance agent: the request is checked; send the owner the confirmation code. */
export const sendWithdrawalConfirmation = mutation({
  args: { withdrawalId: v.id("walletWithdrawals") },
  handler: async (ctx, args) => {
    const w = await ctx.db.get(args.withdrawalId);
    if (!w) throw new ConvexError(NOT_FOUND);
    const { profile } = await requireFinanceAgent(ctx, w.tenantId);
    if (w.status !== "requested" && w.status !== "awaiting_confirmation") throw new ConvexError("This withdrawal is past confirmation.");
    await ctx.db.patch(w._id, { agentUserId: profile._id });
    await issueCode(ctx, w);
    await recordAudit(ctx, profile, {
      tenantId: w.tenantId, action: "wallet.withdrawal_code_sent", entityType: "walletWithdrawals", entityId: w._id,
      summary: `Confirmation code for ${w.reference} sent to the owner's sign-in email or phone.`
    });
    return { ok: true };
  }
});

/** The owner asks for a fresh code after the agent's review (the last one expired or did not arrive). */
export const resendWithdrawalCode = mutation({
  args: { withdrawalId: v.id("walletWithdrawals") },
  handler: async (ctx, args) => {
    const { profile } = await walletOwner(ctx);
    const w = await ctx.db.get(args.withdrawalId);
    if (!w || w.ownerUserId !== profile._id) throw new ConvexError(NOT_FOUND);
    if (w.status !== "awaiting_confirmation") throw new ConvexError("A finance agent sends the code after checking your request.");
    await issueCode(ctx, w);
    return { ok: true };
  }
});

export const deliverCode = internalAction({
  args: { withdrawalId: v.id("walletWithdrawals"), to: v.string(), code: v.string() },
  handler: async (ctx, args) => {
    try {
      await sendOtp(args.to, args.code, { purpose: "withdrawal" });
      await ctx.runMutation(internal.wallets.noteCodeResult, { withdrawalId: args.withdrawalId });
    } catch (error) {
      console.error("Withdrawal code could not be sent", error);
      const message = error instanceof ConvexError && typeof error.data === "string" ? error.data : "The code could not be sent. Try again in a minute.";
      await ctx.runMutation(internal.wallets.noteCodeResult, { withdrawalId: args.withdrawalId, error: message });
    }
  }
});

export const noteCodeResult = internalMutation({
  args: { withdrawalId: v.id("walletWithdrawals"), error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.withdrawalId, { confirmSendError: args.error });
  }
});

/** The owner types the code they received. */
export const confirmWithdrawal = mutation({
  args: { withdrawalId: v.id("walletWithdrawals"), code: v.string() },
  handler: async (ctx, args) => {
    const { profile } = await walletOwner(ctx);
    const w = await ctx.db.get(args.withdrawalId);
    if (!w || w.ownerUserId !== profile._id) throw new ConvexError(NOT_FOUND);
    if (w.status !== "awaiting_confirmation" || !w.confirmCodeHash) throw new ConvexError("This withdrawal is not waiting for a code.");
    if ((w.confirmCodeExpiresAt ?? 0) < Date.now()) throw new ConvexError("The code has expired. Ask for a new one.");
    if ((w.confirmAttempts ?? 0) >= MAX_CODE_ATTEMPTS) throw new ConvexError("Too many wrong codes. Ask for a new one.");
    const ok = (await hashKey(`${w._id}:${args.code.trim()}`)) === w.confirmCodeHash;
    if (!ok) {
      await ctx.db.patch(w._id, { confirmAttempts: (w.confirmAttempts ?? 0) + 1 });
      return { confirmed: false };
    }
    await ctx.db.patch(w._id, { status: "confirmed", confirmedAt: Date.now(), confirmCodeHash: undefined, updatedAt: Date.now() });
    await recordAudit(ctx, profile, { tenantId: w.tenantId, action: "wallet.withdrawal_confirmed", entityType: "walletWithdrawals", entityId: w._id, summary: `Withdrawal ${w.reference} confirmed by its owner.` });
    return { confirmed: true };
  }
});

// ---------------------------------------------------------------- finance desk

/** What finance agents act on: top-ups, Sourcing shop payments (Stock Finance purchases included) and withdrawals. */
export const financeDesk = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { tenant } = await requireFinanceAgent(ctx, args.tenantId);
    const topUps = await ctx.db.query("walletTopUps").withIndex("by_tenant_status", (q) => q.eq("tenantId", args.tenantId).eq("status", "awaiting")).collect();
    const orders = (await ctx.db.query("shopOrders").withIndex("by_tenant_time", (q) => q.eq("tenantId", args.tenantId)).order("desc").take(500)).filter(
      (o) => o.kind === "source" && o.status !== "cancelled" && o.payment?.status === "awaiting"
    );
    const withdrawals = [];
    for (const status of OPEN_WITHDRAWAL) {
      withdrawals.push(...(await ctx.db.query("walletWithdrawals").withIndex("by_tenant_status", (q) => q.eq("tenantId", args.tenantId).eq("status", status)).collect()));
    }
    withdrawals.sort((a, b) => a.expectedBy - b.expectedBy);
    const now = Date.now();
    return {
      currency: tenant.defaultCurrency,
      exponent: currencyExponent(tenant.defaultCurrency),
      topUps: await Promise.all(topUps.map(async (t) => ({ id: t._id, owner: await displayName(ctx, t.ownerUserId), amountMinor: t.amountMinor, reference: t.reference, createdAt: t.createdAt }))),
      sourceOrders: await Promise.all(orders.map(async (o) => {
        const purchase = await ctx.db.query("stockPurchases").withIndex("by_order", (q) => q.eq("orderId", o._id)).first();
        return {
          id: o._id, number: o.number ?? "", buyer: o.customerName, shop: o.resellerUserId ? await displayName(ctx, o.resellerUserId) : "",
          totalMinor: o.totalMinor, stockFinance: Boolean(purchase), checkout: Boolean(o.paymentPlanId), createdAt: o.createdAt
        };
      })),
      withdrawals: await Promise.all(withdrawals.map(async (w) => ({
        id: w._id, owner: await displayName(ctx, w.ownerUserId), amountMinor: w.amountMinor, destination: w.destination,
        reference: w.reference, status: w.status, expectedBy: w.expectedBy, dueSoon: w.expectedBy - now < 2 * 86_400_000,
        codeSentAt: w.confirmSentAt ?? null, codeSentTo: w.confirmSentTo ?? "", sendError: w.confirmSendError ?? "",
        agent: w.agentUserId ? await displayName(ctx, w.agentUserId) : "", createdAt: w.createdAt
      })))
    };
  }
});

export const markTopUpReceived = mutation({
  args: { topUpId: v.id("walletTopUps"), providerReference: v.string() },
  handler: async (ctx, args) => {
    const t = await ctx.db.get(args.topUpId);
    if (!t) throw new ConvexError(NOT_FOUND);
    const { profile, tenant } = await requireFinanceAgent(ctx, t.tenantId);
    if (t.status !== "awaiting") throw new ConvexError("This top-up was already dealt with.");
    const providerReference = args.providerReference.trim().slice(0, 80);
    if (!providerReference) throw new ConvexError("Enter the payment reference.");
    await postTxn(ctx, tenant, { lines: [{ accountId: t.accountId, bucket: "saved", amountMinor: t.amountMinor }], kind: "topup", refTable: "walletTopUps", refId: t._id, note: t.reference });
    await ctx.db.patch(t._id, { status: "received", providerReference, markedBy: profile.authSubject, markedAt: Date.now() });
    await recordAudit(ctx, profile, {
      tenantId: t.tenantId, action: "wallet.topup_received", entityType: "walletTopUps", entityId: t._id,
      summary: `Top-up ${t.reference} of ${formatMinorUnits(t.amountMinor, t.currency)} received (${providerReference}).`
    });
    return { ok: true };
  }
});

export const rejectTopUp = mutation({
  args: { topUpId: v.id("walletTopUps"), reason: v.string() },
  handler: async (ctx, args) => {
    const t = await ctx.db.get(args.topUpId);
    if (!t) throw new ConvexError(NOT_FOUND);
    const { profile } = await requireFinanceAgent(ctx, t.tenantId);
    if (t.status !== "awaiting") throw new ConvexError("This top-up was already dealt with.");
    const note = args.reason.trim().slice(0, 300) || "No payment received.";
    await ctx.db.patch(t._id, { status: "failed", note, markedBy: profile.authSubject, markedAt: Date.now() });
    await recordAudit(ctx, profile, { tenantId: t.tenantId, action: "wallet.topup_rejected", entityType: "walletTopUps", entityId: t._id, summary: `Top-up ${t.reference} rejected: ${note}` });
    return { ok: true };
  }
});

export const markWithdrawalPaid = mutation({
  args: { withdrawalId: v.id("walletWithdrawals"), paymentReference: v.string() },
  handler: async (ctx, args) => {
    const w = await ctx.db.get(args.withdrawalId);
    if (!w) throw new ConvexError(NOT_FOUND);
    const { profile } = await requireFinanceAgent(ctx, w.tenantId);
    if (w.status !== "confirmed") throw new ConvexError("Pay only after the owner has confirmed with their code.");
    const paymentReference = args.paymentReference.trim().slice(0, 80);
    if (!paymentReference) throw new ConvexError("Enter the payment reference.");
    await ctx.db.patch(w._id, { status: "paid", paidAt: Date.now(), paymentReference, updatedAt: Date.now() });
    await recordAudit(ctx, profile, {
      tenantId: w.tenantId, action: "wallet.withdrawal_paid", entityType: "walletWithdrawals", entityId: w._id,
      summary: `Withdrawal ${w.reference} of ${formatMinorUnits(w.amountMinor, w.currency)} paid to ${w.destination} (${paymentReference}).`
    });
    return { ok: true };
  }
});

export const rejectWithdrawal = mutation({
  args: { withdrawalId: v.id("walletWithdrawals"), reason: v.string() },
  handler: async (ctx, args) => {
    const w = await ctx.db.get(args.withdrawalId);
    if (!w) throw new ConvexError(NOT_FOUND);
    const { profile } = await requireFinanceAgent(ctx, w.tenantId);
    if (!(OPEN_WITHDRAWAL as readonly string[]).includes(w.status)) throw new ConvexError("This withdrawal is already closed.");
    const reason = args.reason.trim().slice(0, 300);
    if (!reason) throw new ConvexError("Give the reason; the owner sees it.");
    await returnWithdrawal(ctx, w, "rejected", reason);
    await recordAudit(ctx, profile, { tenantId: w.tenantId, action: "wallet.withdrawal_rejected", entityType: "walletWithdrawals", entityId: w._id, summary: `Withdrawal ${w.reference} rejected: ${reason}` });
    return { ok: true };
  }
});

/** Hourly: a withdrawal not confirmed by its owner in time goes back into the wallet. */
export const expireWithdrawals = internalMutation({
  args: { now: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const now = args.now ?? Date.now();
    let expired = 0;
    for (const status of ["requested", "awaiting_confirmation"] as const) {
      for (const w of await ctx.db.query("walletWithdrawals").filter((q) => q.eq(q.field("status"), status)).collect()) {
        if (w.expectedBy < now) {
          await returnWithdrawal(ctx, w, "expired", "Not confirmed in time; the money is back in the wallet.");
          expired++;
        }
      }
    }
    return { expired };
  }
});

// ---------------------------------------------------------------- helpers for other modules

/** Credits a wallet (a settled sale, a damage credit). */
export async function creditWallet(
  ctx: MutationCtx,
  tenant: Doc<"tenants">,
  ownerUserId: Id<"userProfiles">,
  parts: { saved?: number; cashback?: number; earnings?: number },
  t: { kind: string; refTable: string; refId: string; note?: string }
) {
  const account = await userAccount(ctx, tenant, ownerUserId);
  return await postTxn(ctx, tenant, { ...t, lines: creditLines(account._id, { saved: parts.saved ?? 0, cashback: parts.cashback ?? 0, earnings: parts.earnings ?? 0 }) });
}

/** Pays an amount in full from a wallet (top-ups first). Throws if the wallet does not cover it. */
export async function payFromWallet(
  ctx: MutationCtx,
  tenant: Doc<"tenants">,
  ownerUserId: Id<"userProfiles">,
  amountMinor: number,
  t: { kind: string; refTable: string; refId: string; note?: string }
) {
  const account = await userAccount(ctx, tenant, ownerUserId);
  const parts = takeFrom(await balances(ctx, account._id), amountMinor, PURCHASE_ORDER);
  return await postTxn(ctx, tenant, { ...t, lines: debitLines(account._id, parts) });
}

/** The wallet total for someone, for "pay from wallet" buttons. */
export async function walletTotal(ctx: Ctx, tenantId: Id<"tenants">, ownerUserId: Id<"userProfiles">) {
  const account = await findUserAccount(ctx, tenantId, ownerUserId);
  return account ? totalOf(await balances(ctx, account._id)) : 0;
}
