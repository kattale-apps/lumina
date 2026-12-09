/**
 * Bulk upload from a spreadsheet (Excel or CSV), one category at a time: brand managers add or
 * update their brands' products with specs, warranty and their own cost price in one go; the super
 * admin can too, without cost prices (those come only from brand managers and distributors). Rows are matched by SKU: a new
 * SKU is a new product, a known one is updated. All or nothing: one bad row stops the upload, with
 * its row number.
 */
import { ConvexError, v } from "convex/values";
import { recordAudit } from "./lib/audit";
import { inScope, requireDetailEditor, scopeForMembership } from "./lib/brandAccess";
import { isSupplierRole } from "./lib/brands";
import { toMinorUnits } from "./lib/money";
import { validateSpecValues } from "./lib/specValues";
import { mutation, query } from "./_generated/server";
import { defaultBrand, productFields, skuFor } from "./products";
import { supplierFor, writeSupplierCost } from "./suppliers";

const MAX_ROWS = 200;

/** The super admin's choice of whose cost prices a sheet carries: active brand managers and distributors. */
export const costSuppliers = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { admin } = await requireDetailEditor(ctx, args.tenantId);
    if (!admin) return [];
    const out = [];
    for (const m of await ctx.db.query("memberships").withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId)).collect()) {
      if (m.status !== "active" || !isSupplierRole(m.role)) continue;
      const p = await ctx.db.get(m.userId);
      const scope = await scopeForMembership(ctx, m);
      out.push({ userId: m.userId, name: p?.displayName || p?.email || "Supplier", role: m.role, brands: scope ? [...scope] : [] });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
});

export const uploadProducts = mutation({
  args: {
    tenantId: v.id("tenants"),
    categoryId: v.id("productCategories"),
    // Super admin only: the brand manager or distributor whose cost prices the sheet carries.
    costsFor: v.optional(v.id("userProfiles")),
    rows: v.array(
      v.object({
        // The row number in the sheet, for messages.
        line: v.number(),
        name: v.string(),
        brand: v.string(),
        model: v.string(),
        sku: v.string(),
        warrantyMonths: v.optional(v.number()),
        description: v.optional(v.string()),
        cost: v.optional(v.number()),
        specValues: v.record(v.string(), v.union(v.number(), v.string(), v.boolean()))
      })
    )
  },
  handler: async (ctx, args) => {
    const { profile, membership, scope, admin, tenant } = await requireDetailEditor(ctx, args.tenantId);
    if (args.rows.length === 0) throw new ConvexError("The sheet has no product rows.");
    if (args.rows.length > MAX_ROWS) throw new ConvexError(`Upload at most ${MAX_ROWS} products at a time; split the sheet.`);
    const category = await ctx.db.get(args.categoryId);
    if (!category || category.tenantId !== args.tenantId || category.status !== "active") throw new ConvexError("Choose an active category.");
    let supplier = await supplierFor(ctx, membership);
    let supplierScope: Awaited<ReturnType<typeof scopeForMembership>> = null;
    if (args.costsFor) {
      if (!admin) throw new ConvexError("Only the super admin can upload cost prices for someone else.");
      const theirs = await ctx.db
        .query("memberships")
        .withIndex("by_user_tenant", (q) => q.eq("userId", args.costsFor!).eq("tenantId", args.tenantId))
        .unique();
      if (!theirs || theirs.status !== "active" || !isSupplierRole(theirs.role)) {
        throw new ConvexError("Choose an active brand manager or distributor for the cost prices.");
      }
      supplier = theirs;
      supplierScope = await scopeForMembership(ctx, theirs);
    }
    const currency = tenant.defaultCurrency;
    const skus = new Set<string>();
    const counts = { created: 0, updated: 0, unchanged: 0, costs: 0 };
    const done: string[] = [];

    for (const row of args.rows) {
      const where = `Row ${row.line}${row.sku.trim() ? ` (${row.sku.trim()})` : ""}`;
      try {
        const fields = productFields({ ...row, supplier: undefined }, { brand: defaultBrand(scope) });
        if (!inScope(scope, fields)) throw new ConvexError(`${fields.brand} is not one of your brands.`);
        if (fields.sku && skus.has(fields.sku)) throw new ConvexError("This SKU is in the sheet twice.");
        // No SKU: a new product with a SKU made from its brand and model.
        fields.sku = await skuFor(ctx, args.tenantId, fields);
        skus.add(fields.sku);
        const specValues = validateSpecValues(category, row.specValues);
        let amountMinor: number | null = null;
        if (row.cost !== undefined) {
          if (!Number.isFinite(row.cost) || row.cost <= 0 || row.cost > 10_000_000_000) throw new ConvexError("The cost price must be above 0.");
          amountMinor = toMinorUnits(row.cost, currency);
        }

        const now = Date.now();
        const existing = await ctx.db
          .query("products")
          .withIndex("by_tenant_sku", (q) => q.eq("tenantId", args.tenantId).eq("sku", fields.sku))
          .unique();
        let product;
        if (existing) {
          if (!inScope(scope, existing)) throw new ConvexError("This SKU belongs to a product of another brand.");
          if (existing.discontinued && !admin) throw new ConvexError("This SKU was deleted from the brand catalogue; ask the super admin to restore it.");
          if (existing.categoryId !== category._id) throw new ConvexError("This SKU is a product in another category; upload it with that category.");
          const before = { name: existing.name, brand: existing.brand, model: existing.model, warrantyMonths: existing.warrantyMonths, description: existing.description, specValues: existing.specValues };
          // Cells left blank keep what the product already has.
          const after = {
            name: row.name.trim() ? fields.name : existing.name,
            brand: row.brand.trim() ? fields.brand : existing.brand,
            model: row.model.trim() ? fields.model : existing.model,
            warrantyMonths: fields.warrantyMonths ?? existing.warrantyMonths,
            description: fields.description ?? existing.description,
            specValues: { ...existing.specValues, ...specValues }
          };
          if (JSON.stringify(before) === JSON.stringify(after)) counts.unchanged++;
          else {
            await ctx.db.patch(existing._id, { ...after, specSchemaVersion: category.schemaVersion, updatedAt: now });
            counts.updated++;
          }
          product = (await ctx.db.get(existing._id))!;
        } else {
          const id = await ctx.db.insert("products", {
            tenantId: args.tenantId,
            categoryId: category._id,
            ...fields,
            specValues,
            specSchemaVersion: category.schemaVersion,
            status: "active",
            createdAt: now,
            createdBy: profile.authSubject,
            updatedAt: now
          });
          counts.created++;
          product = (await ctx.db.get(id))!;
        }

        if (amountMinor !== null) {
          if (supplier && args.costsFor && !inScope(supplierScope, product)) {
            throw new ConvexError(`${product.brand} is not one of that supplier's brands. Give them the brand on Staff first.`);
          }
          if (supplier) {
            // A brand manager's (or their team's) own cost: it prices the product.
            if (await writeSupplierCost(ctx, profile, supplier.userId, product, amountMinor, currency)) counts.costs++;
          } else {
            throw new ConvexError("Cost prices come from brand managers and distributors; leave the cost column out.");
          }
        }
        done.push(fields.sku);
      } catch (e) {
        const message = e instanceof ConvexError ? String(e.data) : e instanceof Error ? e.message : String(e);
        throw new ConvexError(`${where}: ${message}`);
      }
    }

    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "product.bulk_uploaded",
      entityType: "productCategories",
      entityId: category._id,
      summary: `${category.name} spreadsheet: ${counts.created} added, ${counts.updated} updated, ${counts.costs} cost prices set.`,
      metadata: { skus: done.slice(0, 200), ...counts }
    });
    return counts;
  }
});
