/**
 * Wallet ledger: every amount in or out of a wallet is an entry, never edited. Entries come in
 * transactions that sum to zero against the company's clearing account, which stands for the
 * money held for wallets. A wallet has three parts (buckets): saved (top-ups not yet spent),
 * cash back (purchase prices returned on sales) and earnings (shares of margins).
 *
 * The only things that credit a wallet: a top-up a finance agent marked received, a settled sale,
 * a damage credit, and the return of a withdrawal or purchase that did not go ahead.
 */
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Bucket, Buckets } from "./stockFinance";

type Ctx = QueryCtx | MutationCtx;

export async function findUserAccount(ctx: Ctx, tenantId: Id<"tenants">, ownerUserId: Id<"userProfiles">) {
  return await ctx.db
    .query("walletAccounts")
    .withIndex("by_tenant_kind_owner", (q) => q.eq("tenantId", tenantId).eq("kind", "user").eq("ownerUserId", ownerUserId))
    .unique();
}

export async function userAccount(ctx: MutationCtx, tenant: Doc<"tenants">, ownerUserId: Id<"userProfiles">) {
  const found = await findUserAccount(ctx, tenant._id, ownerUserId);
  if (found) return found;
  const id = await ctx.db.insert("walletAccounts", { tenantId: tenant._id, kind: "user", ownerUserId, currency: tenant.defaultCurrency, createdAt: Date.now() });
  return (await ctx.db.get(id))!;
}

async function clearingAccount(ctx: MutationCtx, tenant: Doc<"tenants">) {
  const found = await ctx.db
    .query("walletAccounts")
    .withIndex("by_tenant_kind_owner", (q) => q.eq("tenantId", tenant._id).eq("kind", "clearing").eq("ownerUserId", undefined))
    .unique();
  if (found) return found;
  const id = await ctx.db.insert("walletAccounts", { tenantId: tenant._id, kind: "clearing", currency: tenant.defaultCurrency, createdAt: Date.now() });
  return (await ctx.db.get(id))!;
}

export async function balances(ctx: Ctx, accountId: Id<"walletAccounts">): Promise<Buckets> {
  const out: Buckets = { saved: 0, cashback: 0, earnings: 0 };
  for (const e of await ctx.db.query("walletEntries").withIndex("by_account_time", (q) => q.eq("accountId", accountId)).collect()) {
    if (e.bucket !== "company") out[e.bucket] += e.amountMinor;
  }
  return out;
}

export function newTxnId() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export type WalletLine = { accountId: Id<"walletAccounts">; bucket: Bucket; amountMinor: number };

/**
 * Posts wallet lines and the matching clearing line in one transaction (one txnId). Refuses
 * anything that would leave a wallet part below zero; the whole mutation then rolls back.
 */
export async function postTxn(
  ctx: MutationCtx,
  tenant: Doc<"tenants">,
  t: { lines: WalletLine[]; kind: string; refTable: string; refId: string; note?: string }
) {
  const lines = t.lines.filter((l) => l.amountMinor !== 0);
  for (const l of lines) if (!Number.isInteger(l.amountMinor)) throw new ConvexError("Wallet amounts must be whole units.");
  if (lines.length === 0) return null;
  const txnId = newTxnId();
  const createdAt = Date.now();
  const clearing = await clearingAccount(ctx, tenant);
  const total = lines.reduce((sum, l) => sum + l.amountMinor, 0);
  for (const l of lines) {
    await ctx.db.insert("walletEntries", {
      tenantId: tenant._id, txnId, accountId: l.accountId, amountMinor: l.amountMinor, bucket: l.bucket,
      kind: t.kind, refTable: t.refTable, refId: t.refId, note: t.note, createdAt
    });
  }
  if (total !== 0) {
    await ctx.db.insert("walletEntries", {
      tenantId: tenant._id, txnId, accountId: clearing._id, amountMinor: -total, bucket: "company",
      kind: t.kind, refTable: t.refTable, refId: t.refId, note: t.note, createdAt
    });
  }
  for (const accountId of new Set(lines.map((l) => l.accountId))) {
    const b = await balances(ctx, accountId);
    if (b.saved < 0 || b.cashback < 0 || b.earnings < 0) throw new ConvexError("This would take a wallet below zero.");
  }
  return txnId;
}

/** Lines that take `parts` out of a wallet (negative amounts). */
export const debitLines = (accountId: Id<"walletAccounts">, parts: Buckets): WalletLine[] =>
  (Object.keys(parts) as Bucket[]).map((bucket) => ({ accountId, bucket, amountMinor: -parts[bucket] }));

/** Lines that put the same amounts back. */
export const creditLines = (accountId: Id<"walletAccounts">, parts: Buckets): WalletLine[] =>
  (Object.keys(parts) as Bucket[]).map((bucket) => ({ accountId, bucket, amountMinor: parts[bucket] }));

/** Puts back exactly what a transaction took from wallets (a rejected withdrawal, a cancelled purchase). */
export async function reverseTxn(ctx: MutationCtx, tenant: Doc<"tenants">, txnId: string, t: { kind: string; refTable: string; refId: string; note?: string }) {
  const entries = (await ctx.db.query("walletEntries").withIndex("by_txn", (q) => q.eq("txnId", txnId)).collect()).filter((e) => e.bucket !== "company");
  return await postTxn(ctx, tenant, {
    ...t,
    lines: entries.map((e) => ({ accountId: e.accountId, bucket: e.bucket as Bucket, amountMinor: -e.amountMinor }))
  });
}

/** What a transaction took from wallets, per part (positive numbers). */
export async function takenBy(ctx: Ctx, txnId: string): Promise<Buckets> {
  const out: Buckets = { saved: 0, cashback: 0, earnings: 0 };
  for (const e of await ctx.db.query("walletEntries").withIndex("by_txn", (q) => q.eq("txnId", txnId)).collect()) {
    if (e.bucket !== "company" && e.amountMinor < 0) out[e.bucket] += -e.amountMinor;
  }
  return out;
}
