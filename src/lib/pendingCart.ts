"use client";

/**
 * The shop as someone left it when "Add to basket" sent them to create an account: the basket
 * (with the item they were adding) and the part, brand, search and page they were looking at.
 * Restored when they come back signed in.
 */
const KEY = "solar-switch-pending-cart";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type PendingCart = {
  cart: Record<string, number>;
  part: string;
  brand: string;
  search: string;
  page: number;
};

export function savePendingCart(state: PendingCart) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...state, savedAt: Date.now() }));
  } catch {
    // Storage off: they can add the item again after signing up.
  }
}

export function readPendingCart(): PendingCart | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null") as (PendingCart & { savedAt?: number }) | null;
    if (!value || typeof value.savedAt !== "number" || typeof value.cart !== "object" || value.cart === null) return null;
    if (Date.now() - value.savedAt > MAX_AGE_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    const cart = Object.fromEntries(
      Object.entries(value.cart).filter(([, qty]) => Number.isInteger(qty) && qty > 0 && qty <= 1000)
    );
    return {
      cart,
      part: String(value.part ?? ""),
      brand: String(value.brand ?? ""),
      search: String(value.search ?? ""),
      page: Number.isInteger(value.page) && value.page > 0 ? value.page : 1
    };
  } catch {
    return null;
  }
}

export function clearPendingCart() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
