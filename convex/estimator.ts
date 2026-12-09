import { ConvexError, v } from "convex/values";
import { isPriorityProduct } from "./lib/priority";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { recordAudit } from "./lib/audit";
import { findViewerProfile, requireTenantMembership } from "./lib/auth";
import { filterForViewer } from "./lib/brandAccess";
import { hiddenShopBrands, shownInShop } from "./shopBrands";
import { DEFAULT_APPLIANCES } from "./lib/applianceDefaults";
import { guideByKey } from "./lib/applianceGuide";
import {
  ESTIMATE_ENGINE_VERSION,
  optionsFor,
  PUBLIC_ASSUMPTIONS,
  summariseAppliances,
  summariseBill,
  templateByKey,
  toPublicOption,
  type ApplianceInput,
  type GridAvailability,
  type ProductLabel,
  type PublicOption,
  type Summary
} from "./lib/estimate";
import { categoryRateMinor, CUSTOMER_CATEGORIES } from "./lib/tariff";
import { currencyExponent, toMinorUnits } from "./lib/money";
import { productPrice } from "./lib/pricing";
import { buildCandidates, computeRequirements, type CatalogueItem } from "./lib/sizing";
import { withSafeEstimates } from "./lib/specEstimate";
import { validateLine, type LoadLine } from "./lib/load";
import { optionalText, validateOptionalEmail, validatePhone } from "./lib/crm";
import { requireText } from "./lib/validation";
import { requesterAccount } from "./lib/requester";
import { attachPhotos, photoArg } from "./requestPhotos";
import { whatsappDigits } from "./lib/whatsapp";
import { nextWhatsapp } from "./lib/whatsappRoute";
import { linkCheck } from "./checks";

/** Public, unauthenticated limits. Convex gives no IP address, so limits are per phone and overall. */
const MAX_ITEMS = 40;
/** Option key for "recommend a system for me": no catalogue option was chosen. */
export const RECOMMENDATION_KEY = "recommendation";
const MAX_NAME = 60;
const MAX_APPLIANCE_W = 50_000;
export const MAX_REQUESTS_PER_PHONE_PER_DAY = 3;
export const MAX_REQUESTS_PER_HOUR = 300;
/** Options one request can ask about. */
const MAX_OPTIONS_PER_REQUEST = 4;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const SETTINGS_ADMINS = ["super_admin"] as const;
const SETTINGS_READERS = ["super_admin", "sales_manager"] as const;

export const gridArg = v.union(v.literal("none"), v.literal("unreliable"), v.literal("reliable"));

export const categoryArg = v.optional(
  v.union(v.literal("residential"), v.literal("commercial_small"), v.literal("commercial_medium"), v.literal("industrial"))
);

/** One appliance on a customer's list. */
export const applianceItem = v.object({
  name: v.string(),
  quantity: v.number(),
  hoursPerDay: v.number(),
  // Guide entry and size the customer picked, when they picked one.
  guideKey: v.optional(v.string()),
  size: v.optional(v.string()),
  // The customer's own wattage, e.g. from the label. Otherwise the typical figure is used.
  powerW: v.optional(v.number())
});
type ApplianceItem = typeof applianceItem.type;

const estimateInput = v.union(
  v.object({
    mode: v.literal("bill"),
    category: categoryArg,
    units: v.number(),
    days: v.number(),
    // What the customer paid for those units, in whole currency units (e.g. UGX).
    amount: v.optional(v.number())
  }),
  v.object({
    mode: v.literal("appliances"),
    category: categoryArg,
    items: v.array(applianceItem),
    // Optional: the customer's own price per kWh instead of the company default.
    ratePerKwh: v.optional(v.number())
  })
);
type EstimateInput = typeof estimateInput.type;

/** The one company that has switched the public power check on, with its settings. */
export async function publicCompany(ctx: QueryCtx) {
  const settings = await ctx.db
    .query("publicEstimatorSettings")
    .withIndex("by_enabled", (q) => q.eq("enabled", true))
    .first();
  if (!settings) return null;
  const tenant = await ctx.db.get(settings.tenantId);
  if (!tenant || tenant.status !== "active") return null;
  return { settings, tenant };
}

export type LibraryAppliance = ApplianceInput & { category: string };

export async function libraryFor(ctx: QueryCtx, tenant: Doc<"tenants">): Promise<LibraryAppliance[]> {
  const rows = await ctx.db
    .query("appliances")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenant._id))
    .collect();
  const active = rows.filter((a) => a.status === "active");
  const source = active.length > 0 ? active : DEFAULT_APPLIANCES;
  return source
    .map((a) => ({
      name: a.name,
      category: a.category,
      quantity: 1,
      hoursPerDay: a.typicalHoursPerDay,
      powerW: a.powerW,
      surgeW: a.surgeW,
      powerFactor: a.powerFactor,
      currentType: a.currentType
    }))
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

/** Turns the customer's appliance list into sizing inputs, checking every figure. */
export function applianceInputs(list: ApplianceItem[], library: LibraryAppliance[]): ApplianceInput[] {
  if (list.length === 0) throw new ConvexError("Choose at least one appliance.");
  if (list.length > MAX_ITEMS) throw new ConvexError(`Choose at most ${MAX_ITEMS} appliances.`);
  const byName = new Map(library.map((a) => [a.name.toLowerCase(), a]));
  return list.map((item) => {
    const name = item.name.trim().slice(0, MAX_NAME);
    if (!name) throw new ConvexError("Give each appliance a name.");
    const guide = guideByKey(item.guideKey);
    const size = guide ? guide.sizes.find((s) => s.label === item.size) ?? guide.sizes[guide.defaultSize] : undefined;
    const base = byName.get(name.toLowerCase());
    const label = size && guide && guide.sizes.length > 1 ? `${name}, ${size.label}` : name;
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100) {
      throw new ConvexError(`${label}: how many must be a whole number from 1 to 100.`);
    }
    const hours = positive(item.hoursPerDay, `${label}: hours per day`, 24);
    const powerW =
      item.powerW !== undefined
        ? positive(item.powerW, `${label}: power`, MAX_APPLIANCE_W)
        : size?.powerW ?? base?.powerW;
    if (powerW === undefined) throw new ConvexError(`${label}: enter its power in watts (W). It is on the label.`);
    const surgeRatio = guide?.surgeRatio ?? (base?.surgeW ? base.surgeW / base.powerW : undefined);
    return {
      name: label,
      quantity: item.quantity,
      hoursPerDay: hours,
      powerW,
      surgeW: surgeRatio ? Math.round(powerW * surgeRatio) : undefined,
      powerFactor: guide?.powerFactor ?? base?.powerFactor ?? 0.9,
      currentType: base?.currentType ?? "ac",
      duty: guide?.duty
    };
  });
}

function positive(n: number, label: string, max: number) {
  if (!Number.isFinite(n) || n <= 0 || n > max) throw new ConvexError(`${label} must be above 0 and at most ${max}.`);
  return n;
}

async function compute(
  ctx: QueryCtx,
  company: { settings: Doc<"publicEstimatorSettings">; tenant: Doc<"tenants"> },
  input: EstimateInput,
  grid: GridAvailability
) {
  const { settings, tenant } = company;
  const currency = tenant.defaultCurrency;
  const exponent = currencyExponent(currency);

  // Customer's own price wins; otherwise the ERA rate for their customer type; otherwise the company default.
  const defaultRate = categoryRateMinor(input.category, currency, exponent) ?? settings.tariffMinorPerKwh;
  let built;
  if (input.mode === "bill") {
    const units = positive(input.units, "Units", 100_000);
    const days = positive(input.days, "Number of days", 366);
    const amountMinor = input.amount === undefined ? undefined : toMinorUnits(positive(input.amount, "Amount", 1e10), currency);
    built = summariseBill({ units, days, amountMinor }, defaultRate);
  } else {
    const items = applianceInputs(input.items, await libraryFor(ctx, tenant));
    const rate =
      input.ratePerKwh === undefined
        ? defaultRate
        : toMinorUnits(positive(input.ratePerKwh, "Price per kWh", 1e7), currency);
    built = summariseAppliances(items, rate);
  }
  for (const line of built.lines) {
    const problem = validateLine(line);
    if (problem) throw new ConvexError(problem);
  }

  const { options, unavailable, optionInputs } = await designOptions(ctx, tenant, built.lines, built.summary, grid);

  return {
    engineVersion: ESTIMATE_ENGINE_VERSION,
    currency,
    exponent,
    summary: built.summary,
    options,
    unavailable,
    lines: built.lines,
    optionInputs
  };
}


/**
 * The solar options for a load, best first, each with its parts at shop prices: what the energy
 * check shows, and what a staff response starts from for a "recommend a system for me" request.
 */
export async function designOptions(
  ctx: QueryCtx,
  tenant: Doc<"tenants">,
  lines: LoadLine[],
  summary: Summary,
  grid: GridAvailability
) {
  const currency = tenant.defaultCurrency;
  const { catalogue: everything, labels, active } = await sizingCatalogue(ctx, tenant._id);
  // Decided 2026-12-02: the energy check designs with lithium (LiFePO4) batteries only.
  const catalogue = everything.filter((c) => c.categoryKey !== "battery" || c.specValues.chemistry === "LiFePO4");
  // Shop price of one unit of every part the designs can use, in the company currency. The
  // cheapest fully priced design leads each option (decided 2026-12-02).
  const sizingParts = new Set(["inverter", "battery", "pv_panel", "charge_controller"]);
  const partIds = new Set(catalogue.filter((c) => sizingParts.has(c.categoryKey)).map((c) => c.id));
  const prices = new Map<string, number>();
  for (const product of active) {
    if (!partIds.has(product._id)) continue;
    const price = await productPrice(ctx, product);
    if (price && price.currency === currency) prices.set(product._id, price.listMinor);
  }
  const unitPrice = (productId: string) => prices.get(productId) ?? null;
  const stock = await unitsInStock(ctx, tenant._id);

  const options: PublicOption[] = [];
  const unavailable: string[] = [];
  const optionInputs = new Map<string, { systemType: string; backupHours?: number; autonomyDays?: number }>();
  const shown = new Set<string>();
  for (const template of optionsFor(grid)) {
    const sizingInputs = {
      systemType: template.systemType,
      backupHours: template.backupHours,
      autonomyDays: template.autonomyDays,
      batteryShareOfDay: template.batteryShareOfDay,
      maxChargeHours: template.maxChargeHours,
      chargeController: template.chargeController,
      lines: lines
    };
    const requirements = computeRequirements(sizingInputs, PUBLIC_ASSUMPTIONS);
    const outcome = buildCandidates(sizingInputs, requirements, PUBLIC_ASSUMPTIONS, catalogue, prices, stock);
    const best = outcome.candidates[0];
    if (!best) {
      unavailable.push(template.title);
      continue;
    }
    const option = toPublicOption(template, best, catalogue, labels, summary, PUBLIC_ASSUMPTIONS);
    // A small home can need the same hardware for two goals; showing it twice only looks like a repeat.
    const signature = option.components.map((c) => `${c.role}:${c.model ?? c.name}:${c.quantity}`).join("|");
    if (shown.has(signature)) continue;
    shown.add(signature);
    // The parts at today's shop prices, so the options can be compared.
    let partsPriceMinor = 0;
    let partsPriceComplete = true;
    for (const c of option.components) {
      const unit = c.productId ? unitPrice(c.productId) : null;
      if (unit === null) partsPriceComplete = false;
      else partsPriceMinor += unit * c.quantity;
    }
    option.partsPriceMinor = partsPriceMinor > 0 ? partsPriceMinor : null;
    option.partsPriceComplete = partsPriceComplete && partsPriceMinor > 0;
    options.push(option);
    optionInputs.set(template.key, sizingInputs);
  }

  return { options, unavailable, optionInputs };
}

/**
 * Units of each product available now: on hand in every open warehouse, the company’s and the
 * suppliers’ warehouses and shops, less live reservations.
 */
async function unitsInStock(ctx: QueryCtx, tenantId: Id<"tenants">) {
  const open = new Set(
    (await ctx.db.query("warehouses").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect())
      .filter((w) => w.status === "active")
      .map((w) => w._id as string)
  );
  const stock = new Map<string, number>();
  const add = (productId: string, units: number) => stock.set(productId, (stock.get(productId) ?? 0) + units);
  for (const b of await ctx.db.query("stockBalances").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(5000)) {
    // In stock with no count given counts as enough of it.
    if (open.has(b.warehouseId)) add(b.productId, b.uncounted ? Infinity : b.onHand);
  }
  const now = Date.now();
  const holds = await ctx.db
    .query("stockReservations")
    .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", "active"))
    .take(5000);
  for (const h of holds) if (h.expiresAt > now && open.has(h.warehouseId)) add(h.productId, -h.quantity);
  return stock;
}

/** The active products the sizing engine can choose from, with the names customers see. */
export async function sizingCatalogue(ctx: QueryCtx, tenantId: Id<"tenants">) {
  const categories = await ctx.db
    .query("productCategories")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .collect();
  const keyOf = new Map(categories.map((c) => [c._id, c.key]));
  const products = await ctx.db
    .query("products")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .collect();
  // Sales managers and agents see only the brands chosen for them; the public sees every brand.
  // Inactive brands (taken out of the shop by the super admin) are never recommended.
  const inactive = await hiddenShopBrands(ctx, tenantId);
  const active = await filterForViewer(ctx, tenantId, products.filter((p) => p.status === "active" && shownInShop(inactive, p)));
  const catalogue: CatalogueItem[] = withSafeEstimates(active
    .map((p) => ({
      id: p._id as string,
      sku: p.sku,
      name: p.name,
      categoryKey: keyOf.get(p.categoryId) ?? "",
      specSchemaVersion: p.specSchemaVersion,
      specValues: p.specValues,
      preferred: isPriorityProduct(p)
    }))
    .sort((a, b) => a.sku.localeCompare(b.sku)));
  const labels = new Map<string, ProductLabel>(
    active.map((p) => [p._id as string, { name: p.name, brand: p.brand, model: p.model }])
  );
  return { catalogue, labels, active };
}

/** Public request limits: a few a day per phone number, and a cap on everyone together. */
export async function assertRequestRoom(ctx: QueryCtx, tenantId: Id<"tenants">, phone: string, now: number) {
  const recent = await ctx.db
    .query("quoteRequests")
    .withIndex("by_tenant_phone_time", (q) => q.eq("tenantId", tenantId).eq("phone", phone).gte("createdAt", now - DAY))
    .collect();
  if (recent.length >= MAX_REQUESTS_PER_PHONE_PER_DAY) {
    throw new ConvexError("We already have your requests. Our team will contact you.");
  }
  const lastHour = await ctx.db
    .query("quoteRequests")
    .withIndex("by_tenant_time", (q) => q.eq("tenantId", tenantId).gte("createdAt", now - HOUR))
    .collect();
  if (lastHour.length >= MAX_REQUESTS_PER_HOUR) {
    throw new ConvexError("We are receiving a lot of requests. Please try again later.");
  }
}

/** What the public page needs to start: company name, currency and the appliance list. */
export const publicConfig = query({
  args: {},
  handler: async (ctx) => {
    const company = await publicCompany(ctx);
    if (!company) return { enabled: false as const };
    const library = await libraryFor(ctx, company.tenant);
    return {
      enabled: true as const,
      companyName: company.tenant.name,
      currency: company.tenant.defaultCurrency,
      exponent: currencyExponent(company.tenant.defaultCurrency),
      tariffMinorPerKwh: company.settings.tariffMinorPerKwh,
      categoryRatesMinor: Object.fromEntries(
        CUSTOMER_CATEGORIES.map((c) => [
          c,
          categoryRateMinor(c, company.tenant.defaultCurrency, currencyExponent(company.tenant.defaultCurrency))
        ])
      ) as Record<(typeof CUSTOMER_CATEGORIES)[number], number | null>,
      contactPhone: company.settings.contactPhone ?? null,
      contactEmail: company.settings.contactEmail ?? null,
      whatsappNumber: company.settings.whatsappNumber ?? null,
      appliances: library.map((a) => ({
        name: a.name,
        category: a.category,
        powerW: a.powerW,
        defaultHours: a.hoursPerDay
      }))
    };
  }
});

/**
 * Customer care contact for the home page and other public pages: the support WhatsApp number,
 * or the requests number when no support number is set. Public, and holds no private data.
 */
export const customerCare = query({
  args: {},
  handler: async (ctx) => {
    const company = await publicCompany(ctx);
    if (!company) return null;
    const { settings, tenant } = company;
    const whatsapp = settings.supportWhatsappNumber ?? settings.whatsappNumber ?? null;
    return whatsapp ? { companyName: tenant.name, whatsapp } : null;
  }
});

/** Power use, running cost and solar options for a customer. Components only, never prices. */
export const recommend = query({
  args: { input: estimateInput, grid: gridArg },
  handler: async (ctx, args) => {
    const company = await publicCompany(ctx);
    if (!company) throw new ConvexError("The power check is not available right now.");
    const { lines: _lines, optionInputs: _inputs, ...result } = await compute(ctx, company, args.input, args.grid);
    return result;
  }
});

export const submitRequest = mutation({
  args: {
    input: estimateInput,
    grid: gridArg,
    optionKey: v.string(),
    // Every option the customer added to this request, in the order they added them (optionKey
    // is the first). Older app versions send optionKey only.
    optionKeys: v.optional(v.array(v.string())),
    name: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    location: v.string(),
    // Real people leave this empty; bots tend to fill every field.
    website: v.optional(v.string()),
    // Optional nameplate photos, uploaded as they were chosen.
    photos: v.optional(v.array(photoArg)),
    // The check this request follows, so the sales log shows that it led to a request.
    checkId: v.optional(v.id("publicChecks"))
  },
  handler: async (ctx, args) => {
    if (args.website) return { ok: true as const, requestId: null, hasAccount: false, claimToken: null, whatsappNumber: null };
    const company = await publicCompany(ctx);
    if (!company) throw new ConvexError("Quote requests are not open right now.");
    const { tenant } = company;

    const viewer = await findViewerProfile(ctx);
    const signedIn = viewer?.profile && viewer.profile.status === "active" ? viewer.profile : null;
    // Anyone signed in may ask, staff included; their request goes to their own account.
    const account = await requesterAccount(ctx, tenant._id, signedIn, { name: args.name, phone: args.phone });
    const name = requireText(account?.name ?? signedIn?.displayName ?? args.name ?? "", "Name", 100);
    const phone = validatePhone(account?.phone ?? args.phone ?? "");
    const email = validateOptionalEmail(signedIn?.email ?? args.email);
    const location = requireText(args.location, "Location", 200);
    // The options asked about, first choice first. "recommendation": a technician designs one.
    const keys = [...new Set(args.optionKeys?.length ? args.optionKeys : [args.optionKey])];
    if (keys.length > MAX_OPTIONS_PER_REQUEST) throw new ConvexError(`Choose at most ${MAX_OPTIONS_PER_REQUEST} options.`);
    for (const key of keys) {
      if (key !== RECOMMENDATION_KEY && !templateByKey(key)) throw new ConvexError("Choose one of the options.");
    }
    // A catalogue option leads when there is one; asking for a recommendation as well rides along.
    const firstKey = keys.find((k) => k !== RECOMMENDATION_KEY) ?? RECOMMENDATION_KEY;
    const recommendation = firstKey === RECOMMENDATION_KEY;

    const now = Date.now();
    const recent = await ctx.db
      .query("quoteRequests")
      .withIndex("by_tenant_phone_time", (q) =>
        q.eq("tenantId", tenant._id).eq("phone", phone).gte("createdAt", now - DAY)
      )
      .collect();
    if (recent.length >= MAX_REQUESTS_PER_PHONE_PER_DAY) {
      throw new ConvexError("We already have your requests. Our team will contact you.");
    }
    const lastHour = await ctx.db
      .query("quoteRequests")
      .withIndex("by_tenant_time", (q) => q.eq("tenantId", tenant._id).gte("createdAt", now - HOUR))
      .collect();
    if (lastHour.length >= MAX_REQUESTS_PER_HOUR) {
      throw new ConvexError("We are receiving a lot of requests. Please try again later.");
    }

    // The server recomputes everything: nothing the browser sends about the option is trusted.
    const result = await compute(ctx, company, args.input, args.grid);
    let option: { key: string; title: string; components: PublicOption["components"] };
    let sizing: { systemType: string; backupHours?: number; autonomyDays?: number };
    if (recommendation) {
      // Start the technician from the best-fit system type for this grid situation.
      const best = optionsFor(args.grid)[0];
      option = { key: RECOMMENDATION_KEY, title: "System recommendation and quotation", components: [] };
      sizing = { systemType: best.systemType, backupHours: best.backupHours, autonomyDays: best.autonomyDays };
    } else {
      const found = result.options.find((o) => o.key === firstKey);
      const inputs = result.optionInputs.get(firstKey);
      if (!found || !inputs) throw new ConvexError("That option is not available. Please choose another.");
      option = found;
      sizing = inputs;
    }
    const moreOptions = [];
    for (const key of keys) {
      if (key === firstKey) continue;
      if (key === RECOMMENDATION_KEY) {
        moreOptions.push({ key, title: "System recommendation and quotation", components: [] });
        continue;
      }
      const found = result.options.find((o) => o.key === key);
      if (!found) throw new ConvexError("That option is not available. Please choose another.");
      moreOptions.push({
        key,
        title: found.title,
        components: found.components as Doc<"quoteRequests">["components"],
        ...(found.partsPriceMinor !== null ? { partsPriceMinor: found.partsPriceMinor } : {})
      });
    }

    // Signed-in customers get the recommendation in their account. Anyone else gets a
    // secret code, kept on their phone, that attaches the request to the account they create.
    const claimToken = account && account.tenantId === tenant._id ? undefined : newClaimToken();
    // Agents take turns: the request goes to the next agent's WhatsApp, and is assigned to them.
    const route = await nextWhatsapp(ctx, company.settings);

    const id = await ctx.db.insert("quoteRequests", {
      tenantId: tenant._id,
      whatsappTo: route ?? undefined,
      ...(route?.userId ? { assignedToUserId: route.userId } : {}),
      category: args.input.category,
      customerAccountId: account && account.tenantId === tenant._id ? account._id : undefined,
      claimToken,
      name,
      phone,
      email,
      location,
      gridAvailability: args.grid,
      inputMode: result.summary.basis,
      dailyKwh: result.summary.dailyKwh,
      costPerMonthMinor: result.summary.costPerMonthMinor ?? undefined,
      systemType: sizing.systemType as Doc<"quoteRequests">["systemType"],
      backupHours: sizing.backupHours,
      autonomyDays: sizing.autonomyDays,
      optionKey: option.key,
      optionTitle: option.title,
      components: option.components as Doc<"quoteRequests">["components"],
      ...(moreOptions.length ? { moreOptions } : {}),
      lines: requestLines(result.lines),
      status: route?.userId ? "assigned" : "new",
      createdAt: now,
      updatedAt: now
    });
    await attachPhotos(ctx, tenant._id, id, args.photos);
    if (args.checkId) await linkCheck(ctx, args.checkId, id);
    return { ok: true as const, requestId: id, hasAccount: claimToken === undefined, claimToken: claimToken ?? null, whatsappNumber: route?.number ?? null };
  }
});

/** Load lines as a request stores them, so a conversion starts from the same numbers. */
export function requestLines(lines: LoadLine[]) {
  return lines.map((l) => ({
    name: l.name,
    quantity: l.quantity,
    powerW: l.powerW,
    powerSource: "estimate" as const,
    powerFactor: l.powerFactor,
    surgeW: l.surgeW,
    dutyFactor: l.dutyFactor,
    dutyJustification: l.dutyFactor !== undefined ? "Customer-reported hours per day." : undefined,
    currentType: l.currentType,
    critical: false,
    windows: l.windows
  }));
}

/** 128 random bits as hex. Convex seeds the generator per call, so clients cannot predict it. */
export function newClaimToken() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const getEstimatorSettings = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { tenant } = await requireTenantMembership(ctx, args.tenantId, SETTINGS_READERS);
    const row = await ctx.db
      .query("publicEstimatorSettings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenant._id))
      .unique();
    return {
      currency: tenant.defaultCurrency,
      exponent: currencyExponent(tenant.defaultCurrency),
      enabled: row?.enabled ?? false,
      tariffMinorPerKwh: row?.tariffMinorPerKwh ?? 0,
      contactPhone: row?.contactPhone ?? "",
      contactEmail: row?.contactEmail ?? "",
      whatsappNumber: row?.whatsappNumber ?? "",
      supportWhatsappNumber: row?.supportWhatsappNumber ?? "",
      publicSignUp: row?.publicSignUp ?? false
    };
  }
});

export const updateEstimatorSettings = mutation({
  args: {
    tenantId: v.id("tenants"),
    enabled: v.boolean(),
    // Whole currency units per kWh as typed by the admin.
    tariffPerKwh: v.number(),
    contactPhone: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    // Optional WhatsApp number that public requests can be sent to.
    whatsappNumber: v.optional(v.string()),
    // Optional customer care WhatsApp for general help on public pages. Left out: unchanged.
    supportWhatsappNumber: v.optional(v.string()),
    // Let the public create accounts. Off (the default): only invited staff can.
    publicSignUp: v.optional(v.boolean())
  },
  handler: async (ctx, args) => {
    const { profile, tenant } = await requireTenantMembership(ctx, args.tenantId, SETTINGS_ADMINS);
    const whatsappNumber = args.whatsappNumber?.trim() ? whatsappDigits(args.whatsappNumber) : undefined;
    if (args.whatsappNumber?.trim() && !whatsappNumber) {
      throw new ConvexError("Enter the WhatsApp number with its country code, e.g. +256 700 000000.");
    }
    const supportWhatsappNumber = args.supportWhatsappNumber?.trim() ? whatsappDigits(args.supportWhatsappNumber) : undefined;
    if (args.supportWhatsappNumber?.trim() && !supportWhatsappNumber) {
      throw new ConvexError("Enter the customer care WhatsApp number with its country code, e.g. +256 700 000000.");
    }
    const tariffMinorPerKwh = toMinorUnits(args.tariffPerKwh, tenant.defaultCurrency);
    if (args.enabled && tariffMinorPerKwh <= 0) {
      throw new ConvexError("Set the price per kWh before switching the power check on.");
    }
    const contactPhone = args.contactPhone?.trim() ? validatePhone(args.contactPhone) : undefined;
    const contactEmail = validateOptionalEmail(args.contactEmail);

    if (args.enabled) {
      const other = await ctx.db
        .query("publicEstimatorSettings")
        .withIndex("by_enabled", (q) => q.eq("enabled", true))
        .first();
      if (other && other.tenantId !== tenant._id) {
        throw new ConvexError("Another company already runs the public power check.");
      }
    }

    const existing = await ctx.db
      .query("publicEstimatorSettings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenant._id))
      .unique();
    const fields = {
      enabled: args.enabled,
      tariffMinorPerKwh,
      contactPhone: optionalText(contactPhone, "Phone", 30),
      contactEmail,
      whatsappNumber: whatsappNumber ?? undefined,
      supportWhatsappNumber:
        args.supportWhatsappNumber === undefined ? existing?.supportWhatsappNumber : supportWhatsappNumber ?? undefined,
      publicSignUp: args.publicSignUp ?? existing?.publicSignUp ?? false,
      updatedAt: Date.now(),
      updatedBy: profile.authSubject
    };
    const id = existing
      ? (await ctx.db.patch(existing._id, fields), existing._id)
      : await ctx.db.insert("publicEstimatorSettings", { tenantId: tenant._id, ...fields });
    await recordAudit(ctx, profile, {
      tenantId: tenant._id,
      action: "estimator.settings",
      entityType: "publicEstimatorSettings",
      entityId: id,
      summary: `Public power check ${args.enabled ? "enabled" : "disabled"}; tariff ${args.tariffPerKwh} per kWh.`
    });
    return { changed: true };
  }
});
