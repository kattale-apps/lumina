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

/**
 * Spare colours for option boxes: calm, encouraging ones (teals, blues, greens, violet, gold).
 * Never red or pink: red reads as a failed payment.
 */
const SPARE_TONES = ["#0e7490", "#4338ca", "#4d7c0f", "#7c3aed", "#0369a1", "#a16207", "#047857", "#1e40af", "#0f766e"];

/** Red, pink or red-orange (hue within 20° of red, or pink), with real colour in it. Orange is fine. */
export function reddish(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 0.2) return false;
  let hue = max === r ? ((g - b) / (max - min)) * 60 : max === g ? (2 + (b - r) / (max - min)) * 60 : (4 + (r - g) / (max - min)) * 60;
  if (hue < 0) hue += 360;
  return hue < 20 || hue > 320;
}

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
    const candidates = [wanted, ...SPARE_TONES].filter((c) => /^#[0-9a-f]{6}$/i.test(c) && !reddish(c) && !used.includes(c));
    // The first that stands out from everything above it; with many boxes, the unused colour
    // furthest from all of them.
    const spread = (c: string) => Math.min(...used.map((u) => Math.hypot(...rgb(c).map((v, i) => v - rgb(u)[i]))));
    const tone =
      candidates.find((c) => !used.some((u) => alike(u, c))) ??
      [...candidates].sort((a, b) => spread(b) - spread(a))[0] ??
      SPARE_TONES[0];
    used.push(tone);
    return tone;
  });
}
