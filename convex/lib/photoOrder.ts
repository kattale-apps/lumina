/**
 * The order product photos are shown in. Photos arranged by hand come first, in that order; photos
 * added since follow. The rest (or all, when never arranged) go best first: photos the brand's brand manager added come
 * first; then the sharpest (most pixels; for photos added before sizes were recorded, the file
 * size stands in); then the newest. Decided 2026-12-09.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

const UNARRANGED = Number.MAX_SAFE_INTEGER;

export async function orderedImages(ctx: QueryCtx, tenantId: Id<"tenants">, files: Doc<"productFiles">[]) {
  const images = files.filter((f) => f.kind === "image");
  const byBrandManager = new Map<string, boolean>();
  for (const f of images) {
    if (byBrandManager.has(f.createdBy)) continue;
    const profile = await ctx.db.query("userProfiles").withIndex("by_auth_subject", (q) => q.eq("authSubject", f.createdBy)).unique();
    const membership = profile
      ? await ctx.db.query("memberships").withIndex("by_user_tenant", (q) => q.eq("userId", profile._id).eq("tenantId", tenantId)).unique()
      : null;
    byBrandManager.set(f.createdBy, membership?.role === "brand_manager");
  }
  // A JPEG photo holds roughly four pixels a byte: enough to compare photos without a recorded size.
  const sharpness = (f: Doc<"productFiles">) => (f.width && f.height ? f.width * f.height : f.size * 4);
  return images.sort(
    (a, b) =>
      (a.position ?? UNARRANGED) - (b.position ?? UNARRANGED) ||
      Number(byBrandManager.get(b.createdBy)) - Number(byBrandManager.get(a.createdBy)) ||
      sharpness(b) - sharpness(a) ||
      b.createdAt - a.createdAt
  );
}
