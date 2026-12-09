/**
 * Price history: what a product's unit cost and shop price were, and when they changed. A change
 * to anything a price is built from (a supplier's cost, the company cost, a margin rule, a fixed
 * shop price) goes through trackPrices: it keeps a first row with the price as it stood if the
 * product has none yet, makes the change, then adds a row for each product whose price moved.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { productPrice, resolveMarginRule, unitCost } from "./pricing";

async function snapshot(ctx: MutationCtx, product: Doc<"products">) {
  const [price, cost, rule] = await Promise.all([productPrice(ctx, product), unitCost(ctx, product), resolveMarginRule(ctx, product)]);
  return {
    amountMinor: price?.listMinor,
    currency: price?.currency,
    fixed: Boolean(price?.fixed),
    costMinor: cost?.amountMinor,
    costSource: cost?.source,
    supplierUserId: cost?.supplierUserId ?? undefined,
    marginBps: rule?.rule.marginBps
  };
}
type Snapshot = Awaited<ReturnType<typeof snapshot>>;

const same = (a: Snapshot, b: Doc<"priceHistory"> | Snapshot) =>
  a.amountMinor === b.amountMinor && a.currency === b.currency && a.fixed === b.fixed && a.costMinor === b.costMinor &&
  a.costSource === b.costSource && a.supplierUserId === b.supplierUserId && a.marginBps === b.marginBps;

const latest = (ctx: MutationCtx, productId: Id<"products">) =>
  ctx.db.query("priceHistory").withIndex("by_product_time", (q) => q.eq("productId", productId)).order("desc").first();

/**
 * Call before changing anything a price is built from; call `record` after. Keeps a first row with
 * the price as it stood (only for a product with no history yet), then a row for each product
 * whose price or cost moved.
 */
export async function watchPrices(ctx: MutationCtx, productIds: Id<"products">[]) {
  const start = Date.now();
  const ids = [...new Set(productIds)];
  const before = new Map<string, Snapshot>();
  for (const id of ids) {
    const product = await ctx.db.get(id);
    if (product && !(await latest(ctx, id))) before.set(id, await snapshot(ctx, product));
  }
  return {
    async record(cause: string, byUserId?: Id<"userProfiles">) {
      for (const id of ids) {
        const product = await ctx.db.get(id);
        if (!product) continue;
        const after = await snapshot(ctx, product);
        const first = before.get(id);
        if (first) {
          if (same(after, first)) continue;
          // The price as it stood, a moment before this first recorded change.
          await ctx.db.insert("priceHistory", { tenantId: product.tenantId, productId: id, at: start - 1, ...first, cause: "Price before the first recorded change" });
          before.delete(id);
        } else {
          const last = await latest(ctx, id);
          if (last && same(after, last)) continue;
        }
        await ctx.db.insert("priceHistory", { tenantId: product.tenantId, productId: id, at: Date.now(), ...after, cause, byUserId });
      }
    }
  };
}
