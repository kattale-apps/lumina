/**
 * Checkout payments: the four payment categories and the provider connectors behind payment
 * options.
 *
 * A connector is the code that talks to one kind of provider. A payment option (set up by the
 * super admin on the Payments page) picks a category and a connector, and adds its own name,
 * terms, fees, limits and questions, so a second financier of a kind already connected needs no
 * code. Connectors marked `ready: false` are planned (listed so the super admin sees what is
 * coming) and cannot be switched on yet.
 */

export const PAYMENT_CATEGORIES = ["full", "instalments", "payg", "wallet", "kattale"] as const;
export type PaymentCategory = (typeof PAYMENT_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<PaymentCategory, string> = {
  full: "Pay in full",
  instalments: "Pay in instalments",
  payg: "Pay as you use",
  wallet: "Save up for it",
  // Our social enterprise: the bill carries the buyer's contribution to the Solar Switch App
  // Academy (convex/lib/kattale.ts).
  kattale: "Checkout with Kattale"
};

export type ConnectorKind = "gateway" | "financier" | "plan" | "test";

export type ConnectorInfo = {
  key: string;
  name: string;
  kind: ConnectorKind;
  categories: readonly PaymentCategory[];
  /** Built and usable now; false = planned for a later phase. */
  ready: boolean;
  /**
   * Categories where it may only be listed as "Coming soon" (shown at checkout, cannot be chosen
   * or switched on), e.g. Pesapal under Pay in full before that flow is built.
   */
  soonCategories?: readonly PaymentCategory[];
  /** Colour that marks this provider's boxes at checkout (colour coding). */
  color: string;
  /**
   * The app's own plan, not an application to an outside provider: no application fee, even
   * under an application button (e.g. "Save in app" under Save up for it).
   */
  noApplicationFee?: boolean;
  /** Only ever runs with test money (never live). */
  sandboxOnly: boolean;
  description: string;
};

export const CONNECTORS: readonly ConnectorInfo[] = [
  {
    key: "test",
    name: "Sandbox test payments",
    kind: "test",
    categories: ["full"],
    ready: true,
    color: "#6b7280",
    sandboxOnly: true,
    description: "Pretends to be a payment provider: on the payment page you choose whether the payment succeeds, fails or stays pending. Test money only."
  },
  {
    key: "manual_financier",
    name: "General financier",
    kind: "financier",
    // Any outside financier, named on the option (provider name), with its own terms and
    // application fee, under any of the application buttons.
    categories: ["instalments", "payg", "wallet"],
    ready: true,
    color: "#8a5a00",
    sandboxOnly: false,
    description:
      "Any financier, credit provider or SACCO without a direct connection: type its name as the provider, set its application fee and its own terms. Buyers pay the application fee through Pesapal; the application then goes to a finance agent on the Applications page, who approves it with the payment plan or declines it."
  },
  {
    // Connected for Pay in full and Checkout with Kattale (and it takes every application fee).
    // As the gateway of a Pay in instalments option of its own it can only be listed as Coming
    // soon until that flow is built (on its own branch).
    key: "pesapal",
    name: "Pesapal",
    kind: "gateway",
    categories: ["full", "kattale"],
    ready: true,
    soonCategories: ["instalments"],
    color: "#1d64c4",
    sandboxOnly: false,
    description:
      "Mobile money and card payments through Pesapal's payment page. Sandbox and live each need their own Pesapal keys (convex/lib/pesapal.ts); Pesapal adds its own service fee on its page."
  },
  {
    key: "micropay",
    name: "MicroPay",
    kind: "gateway",
    categories: ["full", "instalments", "wallet"],
    ready: false,
    color: "#c2570c",
    sandboxOnly: false,
    description: "Mobile money and card payments through MicroPay (phase 2)."
  },
  {
    key: "solar_switch_plan",
    name: "Solar Switch instalment plan",
    kind: "plan",
    categories: ["instalments"],
    ready: false,
    color: "#1e7a46",
    sandboxOnly: false,
    description: "Solar Switch's own instalment plans: deposit, schedule, reminders, handover at 100% (phase 4)."
  },
  {
    key: "solar_switch_wallet",
    name: "Solar Switch App wallet",
    kind: "plan",
    categories: ["wallet"],
    ready: true,
    color: "#1e7a46",
    noApplicationFee: true,
    sandboxOnly: false,
    description: "Save in app: the customer saves toward a chosen order in their Solar Switch App wallet, in amounts they choose, through Pesapal. No application fee. The goal follows the current shop price (nothing reserved); savings can be withdrawn at any time, free of charge."
  },
  {
    key: "payplug",
    name: "PayPlug",
    kind: "gateway",
    categories: ["payg"],
    ready: false,
    color: "#7a3db8",
    sandboxOnly: false,
    description: "Pay-as-you-use payments by mobile money and card through PayPlug (planned; not connected yet)."
  },
  {
    key: "sevenhills_sacco",
    name: "7Hills SACCO",
    kind: "gateway",
    categories: ["wallet"],
    ready: false,
    color: "#0f7f73",
    sandboxOnly: false,
    description: "Save up for it: top-ups by mobile money and card through 7Hills SACCO, saved into the customer's Solar Switch App wallet (planned; not connected yet)."
  }
];

export function connectorInfo(key: string) {
  return CONNECTORS.find((c) => c.key === key) ?? null;
}

/** Whether an option of this connector may be placed in this category (live, or Coming soon only). */
export function placeableIn(info: ConnectorInfo, category: PaymentCategory) {
  return info.categories.includes(category) || Boolean(info.soonCategories?.includes(category));
}

/**
 * Buttons that are an application to a credit provider or financier (instalments, pay as you
 * use, save up for it). They need its approval, so checkout does not take the order total: the
 * buyer pays only the application fee (a % of the order total, set per option by the super admin,
 * non-refundable) through APPLICATION_FEE_GATEWAY. Once it is paid, the application (the order and
 * the buyer's answers) goes to the provider, and the super admin records its decision.
 */
export const APPLICATION_CATEGORIES: readonly PaymentCategory[] = ["instalments", "payg", "wallet"];
export const APPLICATION_FEE_GATEWAY = "pesapal";

/** Whether an option (its button and provider) is an application with an application fee. */
export function takesApplicationFee(option: { category: PaymentCategory; connector: string }) {
  return APPLICATION_CATEGORIES.includes(option.category) && !connectorInfo(option.connector)?.noApplicationFee;
}

/** How an option's application fee is worked out: a % of the order total and/or a fixed amount. */
export type ApplicationFeeRule = { percent: number; fixedMinor: number };

/** The application fee on an order: its % of the order total (rounded up) plus the fixed amount. */
export function applicationFeeFor(orderTotalMinor: number, rule: ApplicationFeeRule) {
  return Math.ceil((orderTotalMinor * rule.percent) / 100) + rule.fixedMinor;
}

/**
 * Whether an option of this connector can be switched on (take money) in this category. An
 * application button only takes the application fee (through Pesapal), so any provider listed
 * there can go live; elsewhere the connector itself must be built for that category.
 */
export function canGoLive(info: ConnectorInfo, category: PaymentCategory) {
  if (takesApplicationFee({ category, connector: info.key })) return placeableIn(info, category);
  return info.ready && info.categories.includes(category);
}

export const QUESTION_TYPES = ["text", "number", "date", "phone", "nationalId", "choice", "address", "consent"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export type Question = {
  key: string;
  label: string;
  type: QuestionType;
  required: boolean;
  options?: string[];
  help?: string;
};

/** The fee a customer pays on top of the order: a % of the order (rounded up) plus a fixed amount. */
export function feeFor(orderTotalMinor: number, option: { feePercent?: number; feeFixedMinor?: number }) {
  const percent = option.feePercent ?? 0;
  const fixed = option.feeFixedMinor ?? 0;
  return Math.ceil((orderTotalMinor * percent) / 100) + fixed;
}

/** Whether an option takes an order of this total. */
export function fitsTotal(totalMinor: number, option: { minTotalMinor?: number; maxTotalMinor?: number }) {
  if (option.minTotalMinor !== undefined && totalMinor < option.minTotalMinor) return false;
  if (option.maxTotalMinor !== undefined && totalMinor > option.maxTotalMinor) return false;
  return true;
}

/**
 * Checks and tidies the answers to an option's questions. Returns them in the questions' order,
 * labelled, or the first problem as a message a customer can act on.
 */
export function checkAnswers(
  questions: readonly Question[],
  given: Record<string, string>
): { ok: true; answers: { key: string; label: string; value: string }[] } | { ok: false; message: string } {
  const answers: { key: string; label: string; value: string }[] = [];
  for (const q of questions) {
    const raw = (given[q.key] ?? "").trim();
    if (!raw) {
      if (q.required) return { ok: false, message: q.type === "consent" ? `Please agree: ${q.label}` : `Please answer: ${q.label}` };
      continue;
    }
    if (raw.length > 500) return { ok: false, message: `${q.label}: the answer is too long.` };
    let value = raw;
    switch (q.type) {
      case "number":
        if (!/^-?\d+(\.\d+)?$/.test(raw.replace(/,/g, ""))) return { ok: false, message: `${q.label}: enter a number.` };
        value = raw.replace(/,/g, "");
        break;
      case "date":
        if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) return { ok: false, message: `${q.label}: enter a date.` };
        break;
      case "phone":
        if (!/^\+?[\d\s-]{9,16}$/.test(raw)) return { ok: false, message: `${q.label}: enter a phone number.` };
        break;
      case "nationalId":
        // Ugandan national ID numbers (NIN) are 14 letters and digits; other IDs vary, so only the shape is checked.
        if (!/^[A-Za-z0-9]{6,20}$/.test(raw.replace(/\s/g, ""))) return { ok: false, message: `${q.label}: enter the ID number as printed.` };
        value = raw.replace(/\s/g, "").toUpperCase();
        break;
      case "choice":
        if (!(q.options ?? []).includes(raw)) return { ok: false, message: `${q.label}: choose one of the options.` };
        break;
      case "consent":
        if (raw !== "yes") return { ok: false, message: `Please agree: ${q.label}` };
        break;
      default:
        break;
    }
    answers.push({ key: q.key, label: q.label, value });
  }
  return { ok: true, answers };
}

/** Checks a question list the super admin wrote: keys unique and simple, choices have options. */
export function checkQuestions(questions: readonly Question[]): string | null {
  if (questions.length > 30) return "An option can have at most 30 questions.";
  const keys = new Set<string>();
  for (const q of questions) {
    if (!q.label.trim()) return "Every question needs its wording.";
    if (q.label.length > 200) return `"${q.label.slice(0, 40)}…" is too long (200 letters at most).`;
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(q.key)) return `The question "${q.label}" needs a short key of small letters, digits and _ (e.g. national_id).`;
    if (keys.has(q.key)) return `Two questions have the key "${q.key}".`;
    keys.add(q.key);
    if (!(QUESTION_TYPES as readonly string[]).includes(q.type)) return `The question "${q.label}" has an unknown type.`;
    if (q.type === "choice" && (!q.options || q.options.filter((o) => o.trim()).length < 2)) return `The choice question "${q.label}" needs at least two options.`;
  }
  return null;
}

/** A plan's key from its question label: "National ID number" -> "national_id_number". */
export function keyFromLabel(label: string) {
  const key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return /^[a-z]/.test(key) ? key : `q_${key}`.slice(0, 40);
}
