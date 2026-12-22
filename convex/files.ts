import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query
} from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { requireTenantMembership } from "./lib/auth";
import { catalogueEditScope, inScope, requireProductEditor } from "./lib/brandAccess";
import { orderedImages } from "./lib/photoOrder";
import { imageSize } from "./lib/imageSize";
import {
  MAX_DATASHEETS_PER_PRODUCT,
  MAX_IMAGES_PER_PRODUCT,
  cleanFileName,
  maxBytesFor,
  sniffFile,
  type FileKind
} from "./lib/files";

const HEAD_BYTES = 16;

async function loadProduct(
  ctx: Parameters<typeof requireTenantMembership>[0],
  tenantId: Id<"tenants">,
  productId: Id<"products">
) {
  const product = await ctx.db.get(productId);
  if (!product || product.tenantId !== tenantId) throw new ConvexError("Product not found.");
  return product;
}

/** Step 1 of an upload: a short-lived URL the browser can POST the file to. */
export const generateUploadUrl = mutation({
  args: { tenantId: v.id("tenants"), productId: v.id("products") },
  handler: async (ctx, args) => {
    await requireProductEditor(ctx, await loadProduct(ctx, args.tenantId, args.productId));
    return await ctx.storage.generateUploadUrl();
  }
});

/** Checks, before the file is read, that the caller may attach another file. */
export const authorizeAttach = internalQuery({
  args: {
    tenantId: v.id("tenants"),
    productId: v.id("products"),
    storageId: v.id("_storage")
  },
  handler: async (ctx, args) => {
    await requireProductEditor(ctx, await loadProduct(ctx, args.tenantId, args.productId));
    const used = await ctx.db
      .query("productFiles")
      .withIndex("by_storage", (q) => q.eq("storageId", args.storageId))
      .first();
    if (used) throw new ConvexError("That file is already attached.");
    return true;
  }
});

export const recordFile = internalMutation({
  args: {
    tenantId: v.id("tenants"),
    productId: v.id("products"),
    storageId: v.id("_storage"),
    kind: v.union(v.literal("image"), v.literal("datasheet")),
    fileName: v.string(),
    contentType: v.string(),
    size: v.number(),
    width: v.optional(v.number()),
    height: v.optional(v.number())
  },
  handler: async (ctx, args) => {
    const product = await loadProduct(ctx, args.tenantId, args.productId);
    const { profile } = await requireProductEditor(ctx, product);

    const existing = await ctx.db
      .query("productFiles")
      .withIndex("by_product", (q) => q.eq("productId", product._id))
      .collect();
    const sameKind = existing.filter((f) => f.kind === args.kind).length;
    const limit = args.kind === "image" ? MAX_IMAGES_PER_PRODUCT : MAX_DATASHEETS_PER_PRODUCT;
    if (sameKind >= limit) {
      throw new ConvexError(
        `A product can have at most ${limit} ${args.kind === "image" ? "images" : "datasheets"}.`
      );
    }
    if (existing.some((f) => f.storageId === args.storageId)) {
      throw new ConvexError("That file is already attached.");
    }

    const fileId = await ctx.db.insert("productFiles", {
      tenantId: args.tenantId,
      productId: product._id,
      storageId: args.storageId,
      kind: args.kind,
      fileName: args.fileName,
      contentType: args.contentType,
      size: args.size,
      width: args.width,
      height: args.height,
      createdAt: Date.now(),
      createdBy: profile.authSubject
    });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "product.file_added",
      entityType: "products",
      entityId: product._id,
      summary: `${args.kind === "image" ? "Image" : "Datasheet"} "${args.fileName}" added to ${product.sku}.`,
      metadata: { after: { fileId, kind: args.kind, size: args.size, contentType: args.contentType } }
    });
    return fileId;
  }
});

/** Step 2 of an upload: verifies the stored bytes really are an allowed file, then attaches it. */
export const attachFile = action({
  args: {
    tenantId: v.id("tenants"),
    productId: v.id("products"),
    storageId: v.id("_storage"),
    fileName: v.string()
  },
  handler: async (ctx, args): Promise<{ fileId: Id<"productFiles">; kind: FileKind }> => {
    // Authorisation first, so a stranger cannot make us read or delete anything.
    await ctx.runQuery(internal.files.authorizeAttach, {
      tenantId: args.tenantId,
      productId: args.productId,
      storageId: args.storageId
    });

    const reject = async (message: string): Promise<never> => {
      await ctx.storage.delete(args.storageId);
      throw new ConvexError(message);
    };

    const blob = await ctx.storage.get(args.storageId);
    if (!blob) throw new ConvexError("The upload was not found. Please try again.");

    const sniffed = sniffFile(new Uint8Array(await blob.slice(0, HEAD_BYTES).arrayBuffer()));
    if (!sniffed) return await reject("Only PNG, JPEG and WebP images and PDF datasheets are allowed.");
    if (blob.size > maxBytesFor(sniffed.kind)) {
      const mb = maxBytesFor(sniffed.kind) / (1024 * 1024);
      return await reject(`${sniffed.kind === "image" ? "Images" : "Datasheets"} can be at most ${mb} MB.`);
    }

    let fileName: string;
    try {
      fileName = cleanFileName(args.fileName);
    } catch (error) {
      return await reject(error instanceof ConvexError ? String(error.data) : "Invalid file name.");
    }

    try {
      const fileId: Id<"productFiles"> = await ctx.runMutation(internal.files.recordFile, {
        tenantId: args.tenantId,
        productId: args.productId,
        storageId: args.storageId,
        kind: sniffed.kind,
        fileName,
        contentType: sniffed.contentType,
        size: blob.size,
        // A photo's pixels, so the sharpest is shown first.
        ...(sniffed.kind === "image" ? (imageSize(new Uint8Array(await blob.slice(0, 512 * 1024).arrayBuffer())) ?? {}) : {})
      });
      return { fileId, kind: sniffed.kind };
    } catch (error) {
      // Over the per-product limit or similar: do not leave an orphan behind.
      await ctx.storage.delete(args.storageId);
      throw error;
    }
  }
});

/** Files for one product. Any member of the company may view them. */
export const listFiles = query({
  args: { tenantId: v.id("tenants"), productId: v.id("products") },
  handler: async (ctx, args) => {
    const { membership } = await requireTenantMembership(ctx, args.tenantId);
    const product = await loadProduct(ctx, args.tenantId, args.productId);
    // Editors of this product also see the files of products taken off sale.
    const editScope = await catalogueEditScope(ctx, membership);
    const editor = editScope !== false && inScope(editScope, product);
    if (!editor && product.status !== "active") return [];

    const files = await ctx.db
      .query("productFiles")
      .withIndex("by_product", (q) => q.eq("productId", product._id))
      .collect();

    const out = [];
    // Photos in the order the shop shows them, then spec sheets by name.
    const sheets = files.filter((f) => f.kind !== "image").sort((a, b) => a.fileName.localeCompare(b.fileName));
    for (const file of [...(await orderedImages(ctx, args.tenantId, files)), ...sheets]) {
      out.push({
        id: file._id,
        kind: file.kind,
        fileName: file.fileName,
        contentType: file.contentType,
        size: file.size,
        url: await ctx.storage.getUrl(file.storageId)
      });
    }
    return out;
  }
});

/** Sets the order a product's photos are shown in; the first is its main photo in the shop. */
export const reorderImages = mutation({
  args: { tenantId: v.id("tenants"), productId: v.id("products"), fileIds: v.array(v.id("productFiles")) },
  handler: async (ctx, args) => {
    const product = await loadProduct(ctx, args.tenantId, args.productId);
    const { profile } = await requireProductEditor(ctx, product);
    const files = await ctx.db
      .query("productFiles")
      .withIndex("by_product", (q) => q.eq("productId", product._id))
      .collect();
    const before = await orderedImages(ctx, args.tenantId, files);
    // Exactly the photos the product has now: someone else may have added or removed one meanwhile.
    const wanted = new Set(args.fileIds);
    if (wanted.size !== args.fileIds.length || wanted.size !== before.length || !before.every((f) => wanted.has(f._id))) {
      throw new ConvexError("The photos have changed. Please try again.");
    }
    if (before.every((f, i) => f._id === args.fileIds[i])) return { changed: false };

    for (const [position, id] of args.fileIds.entries()) await ctx.db.patch(id, { position });
    await recordAudit(ctx, profile, {
      tenantId: args.tenantId,
      action: "product.photos_reordered",
      entityType: "products",
      entityId: product._id,
      summary: `Photos of ${product.sku} put in a new order.`,
      metadata: { before: { order: before.map((f) => f._id) }, after: { order: args.fileIds } }
    });
    return { changed: true };
  }
});

export const removeFile = mutation({
  args: { fileId: v.id("productFiles") },
  handler: async (ctx, args) => {
    const file = await ctx.db.get(args.fileId);
    if (!file) throw new ConvexError("File not found.");
    const product = await ctx.db.get(file.productId);
    if (!product) throw new ConvexError("Product not found.");
    const { profile } = await requireProductEditor(ctx, product);

    await ctx.storage.delete(file.storageId);
    await ctx.db.delete(file._id);
    await recordAudit(ctx, profile, {
      tenantId: file.tenantId,
      action: "product.file_removed",
      entityType: "products",
      entityId: file.productId,
      summary: `${file.kind === "image" ? "Image" : "Datasheet"} "${file.fileName}" removed from ${product?.sku ?? "product"}.`,
      metadata: { before: { kind: file.kind, fileName: file.fileName, size: file.size } }
    });
    return { removed: true };
  }
});
