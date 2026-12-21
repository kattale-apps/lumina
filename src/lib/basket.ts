/**
 * The shop basket, kept in this browser (localStorage), and "My orders" putting an order back into
 * it: "Order again" (the same items at today's prices) or changing an order not paid yet (the new
 * order then replaces it; the old one is cancelled only once the new one is placed).
 */
export const CART_KEY = "solar-switch-cart";
export const REPLACES_KEY = "solar-switch-cart-replaces";

export type Replacing = { orderId: string; number: string; deliveryLocation: string; note: string };

/** Puts these items in the basket (instead of what was there) and, when changing an order, which one. */
export function loadIntoBasket(items: { productId: string; quantity: number }[], replacing: Replacing | null) {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(Object.fromEntries(items.map((i) => [i.productId, i.quantity]))));
    if (replacing) localStorage.setItem(REPLACES_KEY, JSON.stringify(replacing));
    else localStorage.removeItem(REPLACES_KEY);
  } catch {
    // Private browsing without storage: the shop opens with an empty basket.
  }
}

export function readReplacing(): Replacing | null {
  try {
    const saved = JSON.parse(localStorage.getItem(REPLACES_KEY) ?? "null") as Replacing | null;
    return saved && typeof saved.orderId === "string" ? saved : null;
  } catch {
    return null;
  }
}

export function clearReplacing() {
  try {
    localStorage.removeItem(REPLACES_KEY);
  } catch {
    // Nothing saved.
  }
}
