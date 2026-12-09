/**
 * Self-service power estimate for people who are not staff.
 *
 * It turns either a UEDCL bill or a short appliance list into daily energy and
 * running cost, builds load lines the sizing engine already understands, and
 * shapes a candidate into a customer-safe option. Nothing here reads prices:
 * an option holds components and energy figures only.
 */
import type { LoadLine } from "./load";
import { computeLoad } from "./load";
import type { Assumptions, Candidate, CatalogueItem, SystemType } from "./sizing";
import { chargeHours, DEFAULT_ASSUMPTIONS } from "./sizing";

export const ESTIMATE_ENGINE_VERSION = "estimate-1";
export const DAYS_PER_MONTH = 30;

export const PUBLIC_ASSUMPTIONS: Assumptions = {
  ...DEFAULT_ASSUMPTIONS,
  solarResourceSource: "Conservative default for Uganda; a technician confirms the site figure."
};

export type GridAvailability = "none" | "unreliable" | "reliable";

export type Summary = {
  dailyKwh: number;
  // Minor units of the company currency. Null when no tariff or bill amount is known.
  costPerDayMinor: number | null;
  costPerMonthMinor: number | null;
  ratePerKwhMinor: number | null;
  peakW: number;
  basis: "bill" | "appliances";
};

export type ApplianceInput = {
  name: string;
  quantity: number;
  hoursPerDay: number;
  powerW: number;
  surgeW?: number;
  powerFactor?: number;
  currentType: "ac" | "dc";
  /** Share of the on-hours it actually draws power (fridges, freezers). Defaults to 1. */
  duty?: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Places `hours` of use in one block ending late evening, spilling into the afternoon if long. */
export function windowsForHours(hours: number): { start: number; end: number }[] {
  const whole = Math.min(24, Math.max(1, Math.ceil(hours)));
  if (whole >= 24) return [{ start: 0, end: 24 }];
  const end = 23;
  return [{ start: Math.max(0, end - whole), end }];
}

/** Appliance lines. Hours below one are kept by scaling power through the duty factor. */
export function linesFromAppliances(items: ApplianceInput[]): LoadLine[] {
  return items.map((item) => {
    const wholeHours = Math.max(1, Math.ceil(item.hoursPerDay));
    const duty = (item.hoursPerDay < 1 ? item.hoursPerDay : item.hoursPerDay / wholeHours) * (item.duty ?? 1);
    const dutyFactor = duty < 1 ? round2(duty) || 0.01 : undefined;
    return {
      name: item.name,
      quantity: item.quantity,
      powerW: item.powerW,
      powerFactor: item.powerFactor,
      surgeW: item.surgeW,
      dutyFactor,
      currentType: item.currentType,
      critical: false,
      windows: windowsForHours(wholeHours)
    };
  });
}

/**
 * Bill-only customers have no appliance list, so the energy is split into an
 * evening block and a spread-out base load. The peak this implies is an
 * assumption, and the options say so.
 */
export function linesFromDailyWh(dailyWh: number): LoadLine[] {
  // A bill gives no split by hour. Decided 2026-12-02: half by day (06:00 to 18:00) and half in the
  // evening and night, so 10 units a day size a 5 kWh battery for a hybrid system.
  const nightWh = dailyWh * 0.5;
  const dayWh = dailyWh - nightWh;
  return [
    {
      name: "Evening and night use (estimated from bill)",
      quantity: 1,
      powerW: Math.max(1, round2(nightWh / 6)),
      powerFactor: 0.9,
      currentType: "ac",
      critical: false,
      windows: [{ start: 18, end: 24 }]
    },
    {
      name: "Daytime use (estimated from bill)",
      quantity: 1,
      powerW: Math.max(1, round2(dayWh / 12)),
      powerFactor: 0.9,
      currentType: "ac",
      critical: false,
      windows: [{ start: 6, end: 18 }]
    }
  ];
}

export type BillInput = { units: number; days: number; amountMinor?: number };

export function summariseBill(bill: BillInput, tariffMinor: number | null): { summary: Summary; lines: LoadLine[] } {
  const dailyKwh = bill.units / bill.days;
  const lines = linesFromDailyWh(dailyKwh * 1000);
  const load = computeLoad(lines);
  // The amount actually paid wins over a company tariff: it is the customer's own rate.
  const rate =
    bill.amountMinor !== undefined && bill.units > 0 ? bill.amountMinor / bill.units : tariffMinor;
  const costPerDay = rate === null ? null : Math.round(rate * dailyKwh);
  return {
    lines,
    summary: {
      dailyKwh: round2(dailyKwh),
      costPerDayMinor: costPerDay,
      costPerMonthMinor: costPerDay === null ? null : costPerDay * DAYS_PER_MONTH,
      ratePerKwhMinor: rate === null ? null : Math.round(rate),
      peakW: Math.round(load.coincidentPeakW),
      basis: "bill"
    }
  };
}

export function summariseAppliances(
  items: ApplianceInput[],
  rateMinor: number | null
): { summary: Summary; lines: LoadLine[] } {
  const lines = linesFromAppliances(items);
  const load = computeLoad(lines);
  const dailyKwh = load.dailyEnergyWh / 1000;
  const costPerDay = rateMinor === null ? null : Math.round(rateMinor * dailyKwh);
  return {
    lines,
    summary: {
      dailyKwh: round2(dailyKwh),
      costPerDayMinor: costPerDay,
      costPerMonthMinor: costPerDay === null ? null : costPerDay * DAYS_PER_MONTH,
      ratePerKwhMinor: rateMinor === null ? null : Math.round(rateMinor),
      peakW: Math.round(load.coincidentPeakW),
      basis: "appliances"
    }
  };
}

export type OptionKey =
  | "hybrid_bypass"
  | "hybrid_offgrid"
  | "mppt_system"
  | "backup_power"
  // Older options, no longer offered; kept so earlier requests still read correctly.
  | "bill_saver"
  | "bill_saver_backup"
  | "independent";

export type OptionTemplate = {
  key: OptionKey;
  title: string;
  blurb: string;
  systemType: SystemType;
  backupHours?: number;
  autonomyDays?: number;
  /** Hybrid with daytime bypass: the battery holds this share of the day's use. */
  batteryShareOfDay?: number;
  /** The panels refill 80% of the battery within this many hours. */
  maxChargeHours?: number;
  /** Charge controller (MPPT) system: no bypass, the battery holds the whole day. */
  chargeController?: boolean;
  /** The option we recommend. */
  recommended?: boolean;
  // What the customer gets, stated plainly so the options can be told apart.
  cutsBill: boolean;
  duringOutage: string;
};

const TEMPLATES: Record<OptionKey, OptionTemplate> = {
  hybrid_bypass: {
    key: "hybrid_bypass",
    title: "Hybrid solar with battery and daytime bypass (recommended)",
    blurb:
      "A hybrid inverter runs your home straight from the solar panels during the day (the bypass) and charges the battery with the rest. " +
      "The battery only carries you through the night, so it needs about half your daily units: you pay for half the battery. " +
      "When UEDCL power goes off it switches over by itself. Best for every home, with or without the grid. Hybrid systems start from 1 kW.",
    systemType: "hybrid",
    // Stored with the request for staff: a battery for half the day.
    backupHours: 12,
    // Decided 2026-12-02: half the battery of the charge controller system, and the panels refill
    // 80% of it within 2.5 hours (strict).
    batteryShareOfDay: 0.5,
    maxChargeHours: 2.5,
    recommended: true,
    cutsBill: true,
    duringOutage: "Keeps running: panels by day, battery at night"
  },
  hybrid_offgrid: {
    key: "hybrid_offgrid",
    title: "Hybrid solar with battery and daytime bypass (recommended)",
    blurb:
      "A hybrid inverter runs your home straight from the solar panels during the day (the bypass) and charges the battery with the rest. " +
      "With no grid or generator to fall back on, the battery holds a full day of use, so a cloudy day or a heavy evening is covered. " +
      "Daytime power still comes straight from the panels, so the battery works less and lasts longer. Hybrid systems start from 1 kW.",
    systemType: "hybrid",
    // A full day in the battery: no grid or generator behind it.
    backupHours: 24,
    maxChargeHours: 2.5,
    recommended: true,
    cutsBill: true,
    duringOutage: "Runs on its own: panels by day, battery at night"
  },
  mppt_system: {
    key: "mppt_system",
    title: "Charge controller (MPPT) system, no bypass",
    blurb:
      "An inverter with a separate MPPT charge controller. Without a daytime bypass every unit passes through the battery, " +
      "so the battery must hold your whole day's use, with more panels and a charge controller. It does the same job as the hybrid " +
      "system but costs more. Shown so you can compare.",
    systemType: "off_grid",
    autonomyDays: 1,
    chargeController: true,
    // The panels refill 80% of the battery within 3 hours.
    maxChargeHours: 3,
    cutsBill: true,
    duringOutage: "Keeps running on the battery"
  },
  backup_power: {
    key: "backup_power",
    title: "Battery backup only (no panels)",
    blurb: "A hybrid inverter and lithium batteries that charge from the grid and keep your home running for about four hours during power cuts. It does not lower your bill. Panels can be added later.",
    systemType: "backup_only",
    backupHours: 4,
    cutsBill: false,
    duringOutage: "Keeps running for about 4 hours"
  },
  bill_saver: {
    key: "bill_saver",
    title: "Solar only (no battery)",
    blurb: "No longer offered: without a battery it switches off whenever the grid is off.",
    systemType: "grid_tied",
    cutsBill: true,
    duringOutage: "Switches off"
  },
  bill_saver_backup: {
    key: "bill_saver_backup",
    title: "Solar with battery backup",
    blurb: "Solar panels cut your bill, and a battery keeps your home running for about four hours when the grid goes off.",
    systemType: "hybrid",
    backupHours: 4,
    cutsBill: true,
    duringOutage: "Keeps running for about 4 hours"
  },
  independent: {
    key: "independent",
    title: "Full solar, no grid needed",
    blurb: "Solar panels and a battery sized to carry your whole day. For homes with no grid, or that do not want to rely on it.",
    systemType: "off_grid",
    autonomyDays: 1,
    cutsBill: true,
    duringOutage: "Not affected: runs on its own"
  }
};

/**
 * Which options to offer, best fit first. Decided 2026-12-02: the hybrid with daytime bypass is
 * recommended everywhere, off-grid included, with the charge controller (MPPT) system beside it so
 * the customer sees the price difference. Solar without a battery is no longer offered.
 */
export function optionsFor(grid: GridAvailability): OptionTemplate[] {
  // With no grid or generator behind it, a night-only battery would run out on a cloudy day, so
  // the hybrid carries a full day (as the charge controller system always must).
  if (grid === "none") return [TEMPLATES.hybrid_offgrid, TEMPLATES.mppt_system];
  const solar = [TEMPLATES.hybrid_bypass, TEMPLATES.mppt_system];
  return grid === "unreliable" ? [...solar, TEMPLATES.backup_power] : solar;
}

export function templateByKey(key: string): OptionTemplate | undefined {
  return (TEMPLATES as Record<string, OptionTemplate | undefined>)[key];
}

export type ProductLabel = { name: string; brand?: string; model?: string };

export type Component = {
  role: "Solar panels" | "Inverter" | "Battery" | "Charge controller";
  name: string;
  brand?: string;
  model?: string;
  quantity: number;
  // Plain-language size, e.g. "550 W each".
  detail?: string;
  // Some figures for this part were safe estimates, pending technician verification.
  estimated?: boolean;
  // The catalogue product, so staff can price the request later.
  productId?: string;
};

export type PublicOption = {
  key: OptionKey;
  title: string;
  blurb: string;
  recommended: boolean;
  cutsBill: boolean;
  duringOutage: string;
  // "ready" passed every check; "to_confirm" needs a technician to confirm a detail.
  confidence: "ready" | "to_confirm";
  components: Component[];
  arrayKw: number | null;
  batteryKwh: number | null;
  solarKwhPerDay: number | null;
  // Hours of good sun the panels need to refill 80% of the battery.
  chargeHours: number | null;
  // Share of the customer's daily use the panels can cover on a good day, 0 to 100.
  coveragePercent: number | null;
  // Share of the monthly electricity cost the solar could offset. Not a system price.
  offsetPerMonthMinor: number | null;
  // The parts at today's shop prices (shop prices are public, decided 2026-12-01). Installation,
  // cables and mounting are quoted separately. Cost and margin are never shown.
  partsPriceMinor: number | null;
  // False when a part has no shop price yet, so the total leaves it out.
  partsPriceComplete: boolean;
  notes: string[];
};

const spec = (item: CatalogueItem | undefined, key: string) => {
  const value = item?.specValues[key];
  return typeof value === "number" ? value : undefined;
};

/** The parts of a candidate, in the order a customer reads them: panels, inverter, battery. */
export function componentsOf(candidate: Candidate, catalogue: CatalogueItem[], labels: Map<string, ProductLabel>): Component[] {
  const find = (id: string | null) => catalogue.find((c) => c.id === id);
  const label = (id: string): ProductLabel & { estimated?: boolean; productId: string } => ({
    ...(labels.get(id) ?? { name: find(id)?.name ?? "Component" }),
    ...(find(id)?.estimated ? { estimated: true } : {}),
    productId: id
  });
  const components: Component[] = [];
  if (candidate.panelId && candidate.counts.panels > 0) {
    const wp = spec(find(candidate.panelId), "rated_power");
    components.push({
      role: "Solar panels",
      ...label(candidate.panelId),
      quantity: candidate.counts.panels,
      detail: wp ? `${wp} W each` : undefined
    });
  }
  const inverter = find(candidate.inverterId);
  const invW = spec(inverter, "rated_output_power");
  components.push({
    role: "Inverter",
    ...label(candidate.inverterId),
    quantity: 1,
    detail: invW ? `${invW} W` : undefined
  });
  if (candidate.controller) {
    const amps = spec(find(candidate.controller.id), "max_charge_current");
    components.push({
      role: "Charge controller",
      ...label(candidate.controller.id),
      quantity: candidate.controller.count,
      detail: amps ? `${amps} A MPPT` : undefined
    });
  }
  if (candidate.batteryId && candidate.counts.batteries > 0) {
    const unitWh = candidate.counts.batteryNominalWh / candidate.counts.batteries;
    components.push({
      role: "Battery",
      ...label(candidate.batteryId),
      quantity: candidate.counts.batteries,
      detail: unitWh > 0 ? `${round2(unitWh / 1000)} kWh each` : undefined
    });
  }
  return components;
}

/** Builds the customer-facing option from a candidate. Shop prices are added by the caller. */
export function toPublicOption(
  template: OptionTemplate,
  candidate: Candidate,
  catalogue: CatalogueItem[],
  labels: Map<string, ProductLabel>,
  summary: Summary,
  a: Assumptions
): PublicOption {
  const components = componentsOf(candidate, catalogue, labels);

  const arrayKw = candidate.counts.arrayWp > 0 ? round2(candidate.counts.arrayWp / 1000) : null;
  const solarKwh = arrayKw === null ? null : round2(arrayKw * a.peakSunHours * a.performanceRatio);
  const coverage =
    solarKwh === null || summary.dailyKwh <= 0 ? null : Math.min(100, Math.round((solarKwh / summary.dailyKwh) * 100));
  const offset =
    coverage === null || summary.costPerMonthMinor === null
      ? null
      : Math.round((summary.costPerMonthMinor * coverage) / 100);
  const notes: string[] = [];
  if (components.some((c) => c.estimated)) {
    notes.push(
      "Some figures for the marked parts were missing from the supplier, so safe estimates were used. A technician will verify them before this is final."
    );
  } else if (candidate.status === "requires_review") {
    notes.push("A technician will confirm a few technical details before this is final.");
  }
  if (template.batteryShareOfDay) {
    notes.push("The battery is half the size a charge controller system needs, because the panels carry the day directly.");
  }
  if (template.chargeController) {
    notes.push("The battery holds your whole day's use, because every unit passes through it.");
  }
  if (summary.basis === "bill") {
    notes.push("Sized from your bill. Your appliances may change the inverter size.");
  }

  return {
    key: template.key,
    title: template.title,
    blurb: template.blurb,
    recommended: Boolean(template.recommended),
    cutsBill: template.cutsBill,
    duringOutage: template.duringOutage,
    confidence: candidate.status === "compatible" ? "ready" : "to_confirm",
    components,
    arrayKw,
    batteryKwh: candidate.counts.batteryNominalWh > 0 ? round2(candidate.counts.batteryNominalWh / 1000) : null,
    solarKwhPerDay: solarKwh,
    chargeHours: (() => {
      const h = chargeHours(candidate.counts.batteryNominalWh, candidate.counts.arrayWp, a);
      return h === null || candidate.counts.batteryNominalWh <= 0 ? null : round2(h);
    })(),
    coveragePercent: coverage,
    offsetPerMonthMinor: offset,
    // Filled in by the caller, which can read shop prices.
    partsPriceMinor: null,
    partsPriceComplete: false,
    notes
  };
}
