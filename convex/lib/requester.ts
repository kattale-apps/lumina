import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { validatePhone } from "./crm";
import { requireText } from "./validation";

/**
 * The customer account a signed-in person's energy check or upgrade request belongs to.
 *
 * Anyone signed in may ask for a recommendation, staff included (a technician can ask, and another
 * technician answers). Someone signed in without a customer account yet (usually staff) gets one
 * here from the name and phone they typed, so the recommendation reaches them under
 * "My recommendations" like any customer's. Returns null when nobody is signed in.
 *
 * An account made by signing up with an email has no phone number yet: the one typed with this
 * first order or request is saved to it. The account returned always has a phone.
 */
export const PHONE_NEEDED = "Enter your phone number so we can reach you.";

export async function requesterAccount(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  profile: Doc<"userProfiles"> | null,
  typed: { name?: string; phone?: string }
): Promise<(Doc<"customerAccounts"> & { phone: string }) | null> {
  if (!profile) return null;
  const existing = await ctx.db
    .query("customerAccounts")
    .withIndex("by_user", (q) => q.eq("userId", profile._id))
    .first();
  if (existing) {
    if (existing.tenantId !== tenantId) return null;
    if (existing.phone) return { ...existing, phone: existing.phone };
    if (!typed.phone?.trim()) throw new ConvexError(PHONE_NEEDED);
    const phone = validatePhone(typed.phone);
    await ctx.db.patch(existing._id, { phone });
    return { ...existing, phone };
  }

  const name = requireText(typed.name ?? profile.displayName ?? "", "Name", 100);
  if (!typed.phone?.trim()) throw new ConvexError(PHONE_NEEDED);
  const phone = validatePhone(typed.phone);
  const id = await ctx.db.insert("customerAccounts", { tenantId, userId: profile._id, name, phone, createdAt: Date.now() });
  return { ...(await ctx.db.get(id))!, phone };
}
