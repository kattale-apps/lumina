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
