/**
 * The activity log's categories: every audit action belongs to one, by its name. The first
 * matching rule wins, so the specific rules (whatsapp.agents_set) come before the general ones
 * (whatsapp.).
 */
export const ACTIVITY_CATEGORIES = [
  { key: "visitors", label: "Visitors" },
  { key: "signins", label: "Sign-ins" },
  { key: "products", label: "Products & prices" },
  { key: "stock", label: "Stock" },
  { key: "sales", label: "Sales & orders" },
  { key: "staff", label: "Staff & access" },
  { key: "contacts", label: "Customer contacts opened" },
  { key: "settings", label: "Catalogue & settings" },
  { key: "academy", label: "Academy" },
  { key: "other", label: "Other" }
] as const;
export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number]["key"];

const RULES: [string, ActivityCategory][] = [
  ["auth.", "signins"],
  ["contact.", "contacts"],
  ["whatsapp.agents_set", "settings"],
  ["support.number", "settings"],
  ["support.issue", "sales"],
  ["supplier.cost", "products"],
  ["supplier.location", "stock"],
  ["product.", "products"],
  ["margin_rule.", "products"],
  ["brand.", "products"],
  ["catalogue.", "products"],
  ["stock.", "stock"],
  ["warehouse.", "stock"],
  ["customer.", "sales"],
  ["site.", "sales"],
  ["assessment.", "sales"],
  ["quotation.", "sales"],
  ["lead.", "sales"],
  ["item_request.", "sales"],
  ["whatsapp.", "sales"],
  ["sales_document.", "sales"],
  ["shopOrder.", "sales"],
  ["sourceOrder.", "sales"],
  ["sourcing.margin_set", "products"],
  ["order.", "sales"],
  ["installation.", "sales"],
  ["commission.", "sales"],
  ["referral_commission.", "sales"],
  ["deal.", "sales"],
  ["upgrade.", "sales"],
  ["sizing.", "sales"],
  ["membership.", "staff"],
  ["security.", "staff"],
  ["category.", "settings"],
  ["appliance.", "settings"],
  ["tenant.", "settings"],
  ["operations.", "settings"],
  ["estimator.", "settings"],
  ["referrals.", "settings"],
  ["sync.", "settings"],
  ["academy.", "academy"]
];

export function categoryOf(action: string): ActivityCategory {
  return RULES.find(([prefix]) => action.startsWith(prefix))?.[1] ?? "other";
}

/** "supplier.cost_set" → "Cost set"; "auth.signed_in" → "Signed in". */
export function actionLabel(action: string) {
  const words = (action.split(".").slice(1).join(" ") || action).replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
