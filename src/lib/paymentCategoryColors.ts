import type { CSSProperties } from "react";
import type { PaymentCategory } from "../../convex/lib/paymentConnectors";

/**
 * The five checkout buttons' own colours and numbers, the same at checkout and on the Payments
 * admin pages, so a category is recognisable at a glance wherever it appears.
 */
export const CATEGORY_COLORS: Record<PaymentCategory, { n: number; color: string; tint: string }> = {
  full: { n: 1, color: "#176b4b", tint: "#eef7f2" },
  instalments: { n: 2, color: "#1d5fa8", tint: "#edf3fb" },
  payg: { n: 3, color: "#6d3fa3", tint: "#f4effa" },
  wallet: { n: 4, color: "#a35a00", tint: "#fdf4e8" },
  kattale: { n: 5, color: "#a3304f", tint: "#fbeef2" }
};

/** CSS variables (--cat, --cat-tint) carrying a category's colours to its boxes. */
export function categoryStyle(category: PaymentCategory): CSSProperties {
  const look = CATEGORY_COLORS[category];
  return { "--cat": look.color, "--cat-tint": look.tint } as CSSProperties;
}

/** Spare colours for option boxes, none of them close to the five button colours. */
const SPARE_TONES = ["#0e7490", "#c2410c", "#4338ca", "#be185d", "#4d7c0f", "#7c3aed", "#b91c1c", "#0369a1", "#a16207"];

function rgb(hex: string) {
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** True when two colours would look alike side by side. */
function alike(a: string, b: string) {
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 90;
}

/**
 * Colours for the option boxes under one payment button: each box keeps its provider's colour
 * (Pesapal blue, MicroPay orange, ...) unless that looks like the button's own colour or a box
 * above it; then it takes a spare colour, so no two boxes in the same button look the same.
 */
export function distinctTones(category: PaymentCategory, providerColors: string[]): string[] {
  const used = [CATEGORY_COLORS[category].color];
  return providerColors.map((wanted) => {
    const candidates = [wanted, ...SPARE_TONES].filter((c) => /^#[0-9a-f]{6}$/i.test(c) && !used.includes(c));
    // The first that stands out from everything above it; with many boxes, the unused colour
    // furthest from all of them.
    const spread = (c: string) => Math.min(...used.map((u) => Math.hypot(...rgb(c).map((v, i) => v - rgb(u)[i]))));
    const tone =
      candidates.find((c) => !used.some((u) => alike(u, c))) ??
      [...candidates].sort((a, b) => spread(b) - spread(a))[0] ??
      wanted;
    used.push(tone);
    return tone;
  });
}
