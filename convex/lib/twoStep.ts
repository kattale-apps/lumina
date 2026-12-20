/**
 * Two-step sign-in for the roles that can see the most personal data (data protection impact
 * assessment, action 7). After signing in with their password, a super admin or brand manager
 * must confirm a one-time code sent to their login (email or phone) before any company data is
 * served to that session. Enforced in requireTenantMembership, so it holds for every function.
 */
import { getAuthSessionId } from "@convex-dev/auth/server";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * Two-step sign-in is OFF for everyone (turned off by the owner on 17 December 2026): signing in
 * with a password is enough. Set this to true to turn it back on for the roles below; nothing else
 * needs changing.
 */
export const TWO_STEP_ON = false;
export const TWO_STEP_ROLES = ["super_admin", "brand_manager"] as const;
export const TWO_STEP_REQUIRED = "Confirm the sign-in code sent to you to continue.";
export const MAX_TWO_STEP_ATTEMPTS = 5;

export function roleNeedsTwoStep(role: string) {
  return TWO_STEP_ON && (TWO_STEP_ROLES as readonly string[]).includes(role);
}

/**
 * The real Convex Auth session behind this request, or null. Tokens from Convex Auth always
 * name a session; an identity without one (as in unit tests) is not a sign-in session.
 */
export async function currentSession(ctx: QueryCtx | MutationCtx): Promise<Id<"authSessions"> | null> {
  const raw = await getAuthSessionId(ctx);
  if (!raw) return null;
  return ctx.db.normalizeId("authSessions", raw);
}

/** True when this session still has to confirm a code before a role in TWO_STEP_ROLES works. */
export async function sessionNeedsTwoStep(ctx: QueryCtx | MutationCtx, role: string) {
  if (!roleNeedsTwoStep(role)) return false;
  const sessionId = await currentSession(ctx);
  if (!sessionId) return false;
  const check = await ctx.db.query("twoStepChecks").withIndex("by_session", (q) => q.eq("sessionId", sessionId)).first();
  return !check?.verifiedAt;
}

/** SHA-256 in hex, in plain code so it runs the same in queries, mutations and actions. */
export function sha256Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
    0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
    0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
    0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const bitLength = bytes.length * 8;
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLength / 0x1_0000_0000));
  view.setUint32(padded.length - 4, bitLength >>> 0);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return H.map((x) => x.toString(16).padStart(8, "0")).join("");
}

export function codeHash(code: string, sessionId: string) {
  return sha256Hex(`${sessionId}:${code.trim()}`);
}
