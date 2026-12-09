/**
 * Deterministic solar sizing and compatibility checks (engine `size-1`).
 *
 * Pure functions: the same assessment inputs, assumptions and product
 * specifications always give the same result. Formulas follow
 * docs/SOLAR_CALCULATIONS.md. Results are indicative until a technician
 * reviews them. A missing critical specification yields "requires_review",
 * never an implicit pass, and a product that lacks the data needed to size it
 * is rejected with the reason shown.
 */
import { computeLoad, type LoadLine } from "./load";
import { estimateChecks } from "./specEstimate";

export const SIZING_ENGINE_VERSION = "size-1";

export type SystemType = "off_grid" | "hybrid" | "grid_tied" | "backup_only";

export type Assumptions = {
  // Conservative design-month peak sun hours for the site, and where the figure came from.
  peakSunHours: number;
  solarResourceSource: string;
  performanceRatio: number;
  // Used only when a battery does not publish a recommended depth of discharge.
  defaultDod: number;
  dischargeEfficiency: number;
  // Battery in-and-out efficiency applied to energy that passes through storage.
  roundTripEfficiency: number;
  inverterEfficiency: number;
  // Extra continuous inverter capacity over the calculated AC peak (1 = none).
  inverterHeadroom: number;
  minCellTempC: number;
  maxCellTempC: number;
  // Share of daily energy a grid-tied array should offset.
  gridTiedOffset: number;
};

export const DEFAULT_ASSUMPTIONS: Omit<Assumptions, "solarResourceSource"> = {
  peakSunHours: 4,
  performanceRatio: 0.75,
  defaultDod: 0.5,
  dischargeEfficiency: 0.95,
  roundTripEfficiency: 0.9,
  inverterEfficiency: 0.92,
  inverterHeadroom: 1.2,
  minCellTempC: 15,
  maxCellTempC: 65,
  gridTiedOffset: 1
};

/** Returns the first problem with an assumptions set, or null. */
export function validateAssumptions(a: Assumptions): string | null {
  const within = (n: number, lo: number, hi: number) => Number.isFinite(n) && n > lo && n <= hi;
  if (!within(a.peakSunHours, 0, 8)) return "Peak sun hours must be above 0 and at most 8.";
  if (!a.solarResourceSource.trim()) return "Say where the peak sun hours figure came from.";
  if (!within(a.performanceRatio, 0.3, 1)) return "Performance ratio must be between 0.3 and 1.";
  if (!within(a.defaultDod, 0, 1)) return "Depth of discharge must be above 0 and at most 1.";
  if (!within(a.dischargeEfficiency, 0.5, 1)) return "Discharge efficiency must be between 0.5 and 1.";
  if (!within(a.roundTripEfficiency, 0.5, 1)) return "Round-trip efficiency must be between 0.5 and 1.";
  if (!within(a.inverterEfficiency, 0.5, 1)) return "Inverter efficiency must be between 0.5 and 1.";
  if (!(Number.isFinite(a.inverterHeadroom) && a.inverterHeadroom >= 1 && a.inverterHeadroom <= 2)) {
    return "Inverter headroom must be between 1 and 2.";
  }
  if (!(Number.isFinite(a.minCellTempC) && a.minCellTempC >= -40 && a.minCellTempC <= 25)) {
    return "Minimum cell temperature must be between -40 and 25 °C.";
  }
  if (!(Number.isFinite(a.maxCellTempC) && a.maxCellTempC >= 25 && a.maxCellTempC <= 100)) {
    return "Maximum cell temperature must be between 25 and 100 °C.";
  }
  if (!within(a.gridTiedOffset, 0, 1)) return "Grid-tied offset must be above 0 and at most 1.";
  return null;
}

export type SizingInputs = {
  systemType: SystemType;
  backupHours?: number;
  autonomyDays?: number;
  /**
   * Hybrid with daytime bypass: the panels run the home directly by day, so the battery holds
   * this share of the day's use (decided 2026-12-02: half, i.e. half the battery a charge
   * controller system needs). Replaces backupHours for the battery size.
   */
  batteryShareOfDay?: number;
  /**
   * The panels must refill CHARGE_SHARE of the battery within this many hours of good sun, as
   * well as supply the day's energy (decided 2026-12-02: 2.5 h for a hybrid with bypass, 3 h for
   * a charge controller system). The array is the larger of the two, rounded up to whole panels.
   */
  maxChargeHours?: number;
  /**
   * A charge controller (MPPT) system: an off-grid inverter with separate charge controllers and
   * no daytime bypass. Every unit passes through the battery, so the panels must put the whole
   * day's use through it. Used with off_grid.
   */
  chargeController?: boolean;
  lines: LoadLine[];
};

export type Requirements = {
  blockers: string[];
  warnings: string[];
  dailyEnergyWh: number;
  // Energy the battery must deliver, before depth-of-discharge and efficiency. Null when no battery.
  batteryDeliveredWh: number | null;
  // Daily energy the PV array must supply. Null when the array is not sized.
  pvEnergyWh: number | null;
  pvWp: number | null;
  acPeakW: number;
  acPeakVA: number;
  acSurgePeakW: number;
  requiredInverterW: number;
  requiredInverterVA: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Largest energy drawn over `hours` consecutive hours of a 24-hour profile, wrapping midnight. */
export function worstWindowWh(hourlyW: number[], hours: number) {
  const span = Math.min(24, Math.ceil(hours));
  let worst = 0;
  for (let start = 0; start < 24; start++) {
    let sum = 0;
    for (let i = 0; i < span; i++) sum += hourlyW[(start + i) % 24];
    worst = Math.max(worst, sum);
  }
  return worst;
}

export function computeRequirements(inputs: SizingInputs, a: Assumptions): Requirements {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const all = computeLoad(inputs.lines);
  const ac = computeLoad(inputs.lines.filter((l) => l.currentType === "ac"));

  if (inputs.lines.length === 0) blockers.push("The assessment has no appliances.");
  if (ac.connectedLoadW === 0 && inputs.lines.length > 0) {
    blockers.push("DC-only systems are not supported yet; a technician must design this one.");
  }

  let batteryDeliveredWh: number | null = null;
  const { systemType } = inputs;
  if (systemType === "off_grid") {
    if (!(inputs.autonomyDays && inputs.autonomyDays > 0)) {
      blockers.push("An off-grid system needs the days of autonomy.");
    } else {
      // Conservative: the battery alone could carry a full day's load for each day of autonomy.
      batteryDeliveredWh = all.dailyEnergyWh * inputs.autonomyDays;
    }
  } else if (systemType === "hybrid" && inputs.batteryShareOfDay) {
    // By day the panels carry the home directly; the battery holds a share of the day's use.
    batteryDeliveredWh = all.dailyEnergyWh * inputs.batteryShareOfDay;
  } else if (systemType === "hybrid" || systemType === "backup_only") {
    if (!(inputs.backupHours && inputs.backupHours > 0)) {
      blockers.push("This system type needs the backup hours required.");
    } else {
      const useCritical = all.criticalEnergyWh > 0;
      if (!useCritical) {
        warnings.push("No loads are marked critical, so backup is sized for every load.");
      }
      const profile = useCritical ? all.hourlyCriticalW : all.hourlyDemandW;
      const dailyWh = useCritical ? all.criticalEnergyWh : all.dailyEnergyWh;
      const days = Math.floor(inputs.backupHours / 24);
      const rest = inputs.backupHours - days * 24;
      batteryDeliveredWh =
        days * dailyWh + (rest > 0 ? worstWindowWh(profile, rest) : 0);
    }
  } else {
    warnings.push("A grid-tied system without a battery gives no backup during an outage.");
  }

  let pvEnergyWh: number | null = null;
  if (systemType === "off_grid" && inputs.chargeController) {
    // No bypass: every unit, day and night, goes into the battery and back out.
    pvEnergyWh = all.dailyEnergyWh / a.roundTripEfficiency;
  } else if (systemType === "off_grid" || systemType === "hybrid") {
    // Daytime loads are served directly; night loads pass through the battery.
    pvEnergyWh = all.daytimeEnergyWh + all.nighttimeEnergyWh / a.roundTripEfficiency;
    if (systemType === "hybrid" && !inputs.batteryShareOfDay) {
      warnings.push("Hybrid PV is sized to supply the whole load; the grid is not credited.");
    }
  } else if (systemType === "grid_tied") {
    pvEnergyWh = all.dailyEnergyWh * a.gridTiedOffset;
  } else {
    warnings.push("Backup-only: the battery is assumed to charge from the grid, so PV is not sized.");
  }
  const pvWp = pvEnergyWh === null ? null : pvEnergyWh / (a.peakSunHours * a.performanceRatio);

  if (ac.criticalEnergyWh === 0 && all.criticalEnergyWh > 0) {
    warnings.push("All critical loads are DC.");
  }
  warnings.push(...all.warnings);

  return {
    blockers,
    warnings,
    dailyEnergyWh: all.dailyEnergyWh,
    batteryDeliveredWh: batteryDeliveredWh === null ? null : round2(batteryDeliveredWh),
    pvEnergyWh: pvEnergyWh === null ? null : round2(pvEnergyWh),
    pvWp: pvWp === null ? null : round2(pvWp),
    acPeakW: ac.coincidentPeakW,
    acPeakVA: ac.peakApparentVA ?? 0,
    acSurgePeakW: ac.peakWithSurgeW,
    requiredInverterW: round2(ac.coincidentPeakW * a.inverterHeadroom),
    requiredInverterVA: round2((ac.peakApparentVA ?? 0) * a.inverterHeadroom)
  };
}

// ---------------------------------------------------------------- compatibility

export type CatalogueItem = {
  id: string;
  sku: string;
  name: string;
  categoryKey: string;
  specSchemaVersion: number;
  specValues: Record<string, number | string | boolean>;
  // Figures filled in by safe estimates (key -> how), pending technician verification.
  estimated?: Record<string, string>;
  // A priority brand (Lumina): designs built from these parts are offered first.
  preferred?: boolean;
};

export type CheckState = "pass" | "fail" | "review";
export type Check = { id: string; label: string; state: CheckState; detail: string };
export type CompatibilityStatus = "compatible" | "incompatible" | "requires_review";

export type Candidate = {
  inverterId: string;
  batteryId: string | null;
  panelId: string | null;
  counts: {
    panels: number;
    panelsPerString: number;
    parallelStrings: number;
    arrayWp: number;
    batteries: number;
    batteriesInSeries: number;
    batteryStrings: number;
    batteryNominalWh: number;
  };
  checks: Check[];
  status: CompatibilityStatus;
  /** Charge controller (MPPT) systems only: the controllers between the panels and the battery. */
  controller?: { id: string; count: number };
};

export type Rejection = { inverterId: string; batteryId: string | null; panelId: string | null; reason: string };

const num = (item: CatalogueItem, key: string) => {
  const v = item.specValues[key];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
};
const text = (item: CatalogueItem, key: string) => {
  const v = item.specValues[key];
  return typeof v === "string" ? v : undefined;
};
/** Lithium batteries without a manufacturer depth of discharge are counted at this share. */
export const LITHIUM_DEFAULT_DOD = 0.8;
const isLithium = (bat: CatalogueItem) => {
  const chemistry = text(bat, "chemistry") ?? "";
  return chemistry === "LiFePO4" || chemistry.startsWith("Lithium");
};
const missing = (item: CatalogueItem, keys: string[]) => keys.filter((k) => num(item, k) === undefined);
const missingCheck = (id: string, label: string, item: CatalogueItem, keys: string[]): Check => ({
  id,
  label,
  state: "review",
  detail: `${item.sku} has no ${keys.join(", ")} specification, so this cannot be validated.`
});

function statusOf(checks: Check[]): CompatibilityStatus {
  if (checks.some((c) => c.state === "fail")) return "incompatible";
  if (checks.some((c) => c.state === "review")) return "requires_review";
  return "compatible";
}

/** Inverter types (catalogue "topology" values) that suit each system type. */
export const TOPOLOGY_OK: Record<SystemType, string[]> = {
  off_grid: ["Off-grid", "Hybrid"],
  hybrid: ["Hybrid"],
  // Decided 2026-12-09: battery backup is a hybrid inverter and lithium batteries, no panels.
  backup_only: ["Hybrid"],
  grid_tied: ["Grid-connected", "Hybrid"]
};

/** Inverter checks that do not depend on the battery or panels. */
function inverterChecks(inv: CatalogueItem, req: Requirements, type: SystemType): Check[] {
  const checks: Check[] = [];

  const topology = text(inv, "topology");
  checks.push(
    topology === undefined
      ? { id: "topology", label: "Inverter type", state: "review", detail: `${inv.sku} has no type specified.` }
      : TOPOLOGY_OK[type].includes(topology)
        ? { id: "topology", label: "Inverter type", state: "pass", detail: `${topology} suits a ${type.replace("_", "-")} system.` }
        : { id: "topology", label: "Inverter type", state: "fail", detail: `A ${topology} inverter does not suit a ${type.replace("_", "-")} system.` }
  );

  const power = num(inv, "rated_output_power");
  checks.push(
    power === undefined
      ? missingCheck("inverter_power", "Continuous power", inv, ["rated_output_power"])
      : power >= req.requiredInverterW
        ? { id: "inverter_power", label: "Continuous power", state: "pass", detail: `${power} W covers the required ${req.requiredInverterW} W.` }
        : { id: "inverter_power", label: "Continuous power", state: "fail", detail: `${power} W is below the required ${req.requiredInverterW} W.` }
  );

  const va = num(inv, "rated_output_apparent");
  checks.push(
    va === undefined
      ? missingCheck("inverter_apparent", "Apparent power", inv, ["rated_output_apparent"])
      : va >= req.requiredInverterVA
        ? { id: "inverter_apparent", label: "Apparent power", state: "pass", detail: `${va} VA covers the required ${req.requiredInverterVA} VA.` }
        : { id: "inverter_apparent", label: "Apparent power", state: "fail", detail: `${va} VA is below the required ${req.requiredInverterVA} VA.` }
  );

  if (req.acSurgePeakW > req.acPeakW) {
    const surge = num(inv, "surge_power");
    const duration = num(inv, "surge_duration");
    if (surge === undefined) {
      checks.push(missingCheck("inverter_surge", "Start-up surge", inv, ["surge_power"]));
    } else if (surge < req.acSurgePeakW) {
      checks.push({ id: "inverter_surge", label: "Start-up surge", state: "fail", detail: `${surge} W surge is below the ${req.acSurgePeakW} W the loads can demand when starting.` });
    } else if (duration === undefined) {
      checks.push(missingCheck("inverter_surge", "Start-up surge", inv, ["surge_duration"]));
    } else {
      checks.push({ id: "inverter_surge", label: "Start-up surge", state: "review", detail: `${surge} W for ${duration} s covers the ${req.acSurgePeakW} W start-up peak; a technician must confirm the start-up duration of the motor loads.` });
    }
  }

  const phase = text(inv, "phase");
  checks.push(
    phase === "Single-phase"
      ? { id: "phase", label: "Phase", state: "pass", detail: "Single-phase output." }
      : { id: "phase", label: "Phase", state: "review", detail: phase ? `${phase} output: confirm the site supply and load phases.` : `${inv.sku} has no output phase specified.` }
  );
  return checks;
}

type Battery = {
  item: CatalogueItem;
  checks: Check[];
  counts: { batteries: number; batteriesInSeries: number; batteryStrings: number; batteryNominalWh: number };
};

function planBattery(
  inv: CatalogueItem,
  bat: CatalogueItem,
  req: Requirements,
  a: Assumptions
): Battery | string {
  const bus = num(inv, "battery_voltage");
  const nominalV = num(bat, "nominal_voltage");
  const ah = num(bat, "capacity_ah");
  if (bus === undefined) return `${inv.sku} has no battery voltage, so batteries cannot be configured.`;
  if (nominalV === undefined || ah === undefined) {
    return `${bat.sku} has no nominal voltage or capacity, so it cannot be sized.`;
  }
  // Lithium batteries are rated by their cells (12.8, 25.6, 51.2 V) and run on 12, 24 and 48 V
  // buses, so a string within 10% of the bus voltage fits.
  const series = Math.round(bus / nominalV);
  const stringV = series * nominalV;
  if (series < 1 || Math.abs(stringV - bus) > bus * 0.1) {
    return `${bat.sku} (${nominalV} V) cannot make up the ${bus} V battery bus of ${inv.sku}.`;
  }

  const checks: Check[] = [
    {
      id: "battery_voltage",
      label: "Battery voltage",
      state: "pass",
      detail: stringV === bus
        ? `${series} × ${nominalV} V in series make the ${bus} V bus.`
        : `${series} × ${nominalV} V in series (${round2(stringV)} V) suit the ${bus} V bus.`
    }
  ];

  const recDod = num(bat, "recommended_dod");
  // Without the manufacturer's figure: 80% for lithium (decided 2026-12-02), the cautious
  // default (50%, a lead-acid figure) for anything else.
  const lithium = isLithium(bat);
  const usable = recDod !== undefined ? Math.min(1, recDod / 100) : lithium ? LITHIUM_DEFAULT_DOD : a.defaultDod;
  checks.push(
    recDod !== undefined
      ? { id: "battery_dod", label: "Depth of discharge", state: "pass", detail: `Sized to the manufacturer's ${recDod}%.` }
      : { id: "battery_dod", label: "Depth of discharge", state: "review", detail: `${bat.sku} has no recommended depth of discharge; ${Math.round(usable * 100)}% was assumed${lithium ? " for lithium" : ""}.` }
  );

  const nominalWh = (req.batteryDeliveredWh ?? 0) / (usable * a.dischargeEfficiency);
  const stringWh = stringV * ah;
  const strings = Math.max(1, Math.ceil(nominalWh / stringWh - 1e-9));

  const maxDischarge = num(bat, "max_discharge_current");
  const neededA = req.requiredInverterW / (bus * a.inverterEfficiency);
  checks.push(
    maxDischarge === undefined
      ? missingCheck("battery_discharge", "Discharge current", bat, ["max_discharge_current"])
      : maxDischarge * strings >= neededA
        ? { id: "battery_discharge", label: "Discharge current", state: "pass", detail: `${round2(maxDischarge * strings)} A available for ${round2(neededA)} A needed.` }
        : { id: "battery_discharge", label: "Discharge current", state: "fail", detail: `${round2(maxDischarge * strings)} A available is below the ${round2(neededA)} A the inverter can draw.` }
  );

  const invCharge = num(inv, "max_charge_current");
  const batCharge = num(bat, "max_charge_current");
  if (invCharge === undefined || batCharge === undefined) {
    checks.push({ id: "battery_charge", label: "Charge current", state: "review", detail: "A charge current limit is missing for the inverter or battery, so the charge settings cannot be validated." });
  } else if (invCharge > batCharge * strings) {
    checks.push({ id: "battery_charge", label: "Charge current", state: "review", detail: `The inverter can charge at ${invCharge} A but the batteries accept ${batCharge * strings} A: the charge limit must be set lower.` });
  } else {
    checks.push({ id: "battery_charge", label: "Charge current", state: "pass", detail: `Inverter charge limit ${invCharge} A is within the batteries' ${batCharge * strings} A.` });
  }

  const chemistry = text(bat, "chemistry") ?? "";
  if (chemistry.startsWith("Lithium") || chemistry === "LiFePO4") {
    const bms = bat.specValues["has_bms"];
    checks.push(
      bms === true
        ? { id: "battery_bms", label: "Battery management", state: "pass", detail: "Built-in BMS." }
        : { id: "battery_bms", label: "Battery management", state: "review", detail: bms === false ? `${bat.sku} is lithium with no built-in BMS.` : `${bat.sku} is lithium and its BMS is not specified.` }
    );
  }

  return {
    item: bat,
    checks,
    counts: {
      batteries: series * strings,
      batteriesInSeries: series,
      batteryStrings: strings,
      batteryNominalWh: round2(series * strings * nominalV * ah)
    }
  };
}

type Array_ = {
  item: CatalogueItem;
  checks: Check[];
  counts: { panels: number; panelsPerString: number; parallelStrings: number; arrayWp: number };
};

function planArray(inv: CatalogueItem, panel: CatalogueItem, req: Requirements, a: Assumptions): Array_ | string {
  const wp = num(panel, "rated_power");
  if (wp === undefined || wp <= 0) return `${panel.sku} has no rated power, so it cannot be sized.`;
  const needed = missing(panel, ["voc", "vmp", "isc"]);
  const invNeeded = missing(inv, ["max_pv_voltage", "mppt_min_voltage", "mppt_max_voltage", "max_pv_current", "mppt_count"]);
  if (needed.length || invNeeded.length) {
    return `Cannot configure strings for ${panel.sku} on ${inv.sku}: missing ${[...needed.map((k) => `${panel.sku} ${k}`), ...invNeeded.map((k) => `${inv.sku} ${k}`)].join(", ")}.`;
  }
  const voc = num(panel, "voc")!;
  const vmp = num(panel, "vmp")!;
  const isc = num(panel, "isc")!;
  const maxPv = num(inv, "max_pv_voltage")!;
  const mpptMin = num(inv, "mppt_min_voltage")!;
  const mpptMax = num(inv, "mppt_max_voltage")!;
  const maxCurrent = num(inv, "max_pv_current")!;
  const mppts = num(inv, "mppt_count")!;

  const checks: Check[] = [];
  const coeffPct = num(panel, "voc_temp_coeff");
  const k = (coeffPct ?? -0.35) / 100;
  if (coeffPct === undefined) {
    checks.push({ id: "pv_temp", label: "Temperature coefficient", state: "review", detail: `${panel.sku} has no Voc temperature coefficient; -0.35 %/°C was assumed.` });
  }
  const vocCold = voc * (1 + k * (a.minCellTempC - 25));
  const vmpCold = vmp * (1 + k * (a.minCellTempC - 25));
  // The Vmp coefficient is not catalogued, so the Voc coefficient stands in for it.
  const vmpHot = vmp * (1 + k * (a.maxCellTempC - 25));

  const panelMaxSystem = num(panel, "max_system_voltage");
  const sMax = Math.floor(Math.min(maxPv / vocCold, mpptMax / vmpCold, panelMaxSystem !== undefined ? panelMaxSystem / vocCold : Infinity));
  const sMin = Math.ceil(mpptMin / vmpHot);
  if (sMax < 1 || sMin > sMax) {
    return `${panel.sku} cannot form a string inside the ${mpptMin}–${mpptMax} V MPPT window and ${maxPv} V limit of ${inv.sku}.`;
  }

  const want = Math.max(1, Math.ceil((req.pvWp ?? 0) / wp));
  let best = { s: sMax, p: Math.ceil(want / sMax), waste: Infinity };
  for (let s = sMax; s >= sMin; s--) {
    const p = Math.ceil(want / s);
    const waste = p * s - want;
    if (waste < best.waste) best = { s, p, waste };
  }
  const { s, p } = best;
  const panels = s * p;
  const arrayWp = panels * wp;
  const perMppt = Math.ceil(p / mppts);

  checks.push({ id: "pv_voltage", label: "String voltage", state: "pass", detail: `${s} panels per string: ${round2(s * vocCold)} V cold open-circuit (limit ${maxPv} V), ${round2(s * vmpHot)} V hot at max power (MPPT from ${mpptMin} V).` });
  if (isc * perMppt > maxCurrent) {
    checks.push({ id: "pv_current", label: "String current", state: "fail", detail: `${p} strings on ${mppts} MPPT input(s) puts ${round2(isc * perMppt)} A short-circuit on one input; the limit is ${maxCurrent} A.` });
  } else {
    checks.push({ id: "pv_current", label: "String current", state: "pass", detail: `${round2(isc * perMppt)} A short-circuit per input is within ${maxCurrent} A.` });
  }

  const maxPvPower = num(inv, "max_pv_input_power");
  checks.push(
    maxPvPower === undefined
      ? missingCheck("pv_power", "PV input power", inv, ["max_pv_input_power"])
      : arrayWp > maxPvPower
        ? { id: "pv_power", label: "PV input power", state: "fail", detail: `${arrayWp} Wp exceeds the inverter's ${maxPvPower} W PV input limit.` }
        : { id: "pv_power", label: "PV input power", state: "pass", detail: `${arrayWp} Wp is within the ${maxPvPower} W limit.` }
  );

  return { item: panel, checks, counts: { panels, panelsPerString: s, parallelStrings: p, arrayWp } };
}

export type CandidatesResult = {
  status: "blocked" | "no_candidates" | "ok";
  messages: string[];
  candidates: Candidate[];
  rejected: Rejection[];
};

const MAX_CANDIDATES = 5;
const MAX_REJECTED = 10;
/** Share of the battery the panels must refill within maxChargeHours (decided 2026-12-02). */
export const CHARGE_SHARE = 0.8;

/** Panel watts (label rating) that refill CHARGE_SHARE of a battery bank within `hours`. */
export function chargeWp(batteryNominalWh: number, hours: number, a: Assumptions) {
  return (CHARGE_SHARE * batteryNominalWh) / (hours * a.performanceRatio);
}

/** Hours of good sun the array needs to refill CHARGE_SHARE of the battery. */
export function chargeHours(batteryNominalWh: number, arrayWp: number, a: Assumptions) {
  return arrayWp > 0 ? (CHARGE_SHARE * batteryNominalWh) / (arrayWp * a.performanceRatio) : null;
}

function chargeCheck(batteryNominalWh: number, arrayWp: number, limit: number, a: Assumptions): Check {
  const hours = chargeHours(batteryNominalWh, arrayWp, a) ?? Infinity;
  return hours <= limit + 1e-9
    ? { id: "charge_time", label: "Battery refill", state: "pass", detail: `${round2(arrayWp)} Wp refills ${CHARGE_SHARE * 100}% of the ${round2(batteryNominalWh / 1000)} kWh battery in ${round2(hours)} h (limit ${limit} h).` }
    : { id: "charge_time", label: "Battery refill", state: "fail", detail: `${round2(arrayWp)} Wp needs ${round2(hours)} h to refill ${CHARGE_SHARE * 100}% of the battery; the limit is ${limit} h.` };
}

/**
 * Shop prices of one unit, by product id (products without a price are left out). When given
 * (the public energy check, decided 2026-12-02), only designs whose every part has a price are
 * ranked, whatever the brand: a battery in stock first, then the fewest battery units, then the
 * cheapest. Designs with an
 * unpriced part are shown only when no design is fully priced. Without prices, the closest fit leads, preferred brands first.
 */
export type UnitPrices = ReadonlyMap<string, number>;
/** Units available now, by product id (in stock at the company or a supplier, less reservations). */
export type UnitsInStock = ReadonlyMap<string, number>;

export function buildCandidates(
  inputs: SizingInputs,
  req: Requirements,
  a: Assumptions,
  catalogue: CatalogueItem[],
  prices?: UnitPrices,
  stock?: UnitsInStock
): CandidatesResult {
  if (req.blockers.length > 0) {
    return { status: "blocked", messages: req.blockers, candidates: [], rejected: [] };
  }
  const by = (key: string) => catalogue.filter((c) => c.categoryKey === key);
  if (inputs.chargeController) return controllerCandidates(req, a, catalogue, by, prices, stock, inputs.maxChargeHours);
  const inverters = by("inverter");
  const backupOnly = inputs.systemType === "backup_only";
  // Battery backup only: lithium batteries, and never panels (decided 2026-12-09).
  const batteries = by("battery").filter((b) => !backupOnly || isLithium(b));
  const panels = backupOnly ? [] : by("pv_panel");

  const needsBattery = req.batteryDeliveredWh !== null;
  const needsPv = req.pvWp !== null && !backupOnly;
  const messages: string[] = [];
  if (inverters.length === 0) messages.push("No active inverters in the catalogue.");
  if (needsBattery && batteries.length === 0) messages.push(backupOnly ? "No active lithium batteries in the catalogue." : "No active batteries in the catalogue.");
  if (needsPv && panels.length === 0) messages.push("No active solar panels in the catalogue.");
  if (messages.length > 0) return { status: "no_candidates", messages, candidates: [], rejected: [] };

  const candidates: Candidate[] = [];
  const rejected: Rejection[] = [];
  const reject = (inv: CatalogueItem, bat: CatalogueItem | null, pan: CatalogueItem | null, reason: string) => {
    if (rejected.length < MAX_REJECTED && !rejected.some((r) => r.reason === reason)) {
      rejected.push({ inverterId: inv.id, batteryId: bat?.id ?? null, panelId: pan?.id ?? null, reason });
    }
  };

  for (const inv of inverters) {
    const base = inverterChecks(inv, req, inputs.systemType);
    const failed = base.find((c) => c.state === "fail");
    if (failed) {
      reject(inv, null, null, `${inv.sku}: ${failed.detail}`);
      continue;
    }
    // The array plan depends on the inverter, the panel and the panel watts needed: the day's
    // energy, or more when the battery must be refilled quickly. Worked out once for each.
    const planned = new Map<string, Array_ | string>();
    const arraysFor = (targetWp: number | null) =>
      (needsPv ? panels : [null]).map((pan) => {
        if (!pan) return { pan, plan: null };
        const target = Math.max(req.pvWp ?? 0, targetWp ?? 0);
        const key = `${pan.id}|${Math.round(target)}`;
        if (!planned.has(key)) planned.set(key, planArray(inv, pan, { ...req, pvWp: target }, a));
        return { pan, plan: planned.get(key)! };
      });
    const energyArrays = arraysFor(null);
    for (const bat of needsBattery ? batteries : [null]) {
      const batPlan = bat ? planBattery(inv, bat, req, a) : null;
      if (typeof batPlan === "string") {
        reject(inv, bat, null, batPlan);
        continue;
      }
      const batFail = batPlan?.checks.find((c) => c.state === "fail");
      if (batFail) {
        reject(inv, bat, null, `${bat!.sku} with ${inv.sku}: ${batFail.detail}`);
        continue;
      }
      const charging = inputs.maxChargeHours && batPlan && needsPv ? inputs.maxChargeHours : null;
      const arrays = charging ? arraysFor(chargeWp(batPlan!.counts.batteryNominalWh, charging, a)) : energyArrays;
      for (const { pan, plan: arrPlan } of arrays) {
        if (typeof arrPlan === "string") {
          reject(inv, bat, pan, arrPlan);
          continue;
        }
        const arrFail = arrPlan?.checks.find((c) => c.state === "fail");
        if (arrFail) {
          reject(inv, bat, pan, `${pan!.sku} with ${inv.sku}: ${arrFail.detail}`);
          continue;
        }
        const refill = charging && arrPlan ? [chargeCheck(batPlan!.counts.batteryNominalWh, arrPlan.counts.arrayWp, charging, a)] : [];
        if (refill[0]?.state === "fail") {
          reject(inv, bat, pan, `${pan!.sku} with ${inv.sku}: ${refill[0].detail}`);
          continue;
        }
        const checks = [...base, ...(batPlan?.checks ?? []), ...(arrPlan?.checks ?? []), ...refill, ...estimateChecks([inv, bat, pan])];
        candidates.push({
          inverterId: inv.id,
          batteryId: bat?.id ?? null,
          panelId: pan?.id ?? null,
          counts: {
            panels: arrPlan?.counts.panels ?? 0,
            panelsPerString: arrPlan?.counts.panelsPerString ?? 0,
            parallelStrings: arrPlan?.counts.parallelStrings ?? 0,
            arrayWp: arrPlan?.counts.arrayWp ?? 0,
            batteries: batPlan?.counts.batteries ?? 0,
            batteriesInSeries: batPlan?.counts.batteriesInSeries ?? 0,
            batteryStrings: batPlan?.counts.batteryStrings ?? 0,
            batteryNominalWh: batPlan?.counts.batteryNominalWh ?? 0
          },
          checks,
          status: statusOf(checks)
        });
      }
    }
  }

  return ranked(candidates, rejected, catalogue, prices, stock);
}

/** What a design's parts cost at shop prices, or null when a part has no price. */
export function designPrice(c: Candidate, prices: UnitPrices): number | null {
  const parts: [string | null, number][] = [
    [c.inverterId, 1],
    [c.batteryId, c.counts.batteries],
    [c.panelId, c.counts.panels],
    [c.controller?.id ?? null, c.controller?.count ?? 0]
  ];
  let total = 0;
  for (const [id, count] of parts) {
    if (!id || count === 0) continue;
    const unit = prices.get(id);
    if (unit === undefined) return null;
    total += unit * count;
  }
  return total;
}

/**
 * At most MAX_CANDIDATES designs. With prices: fully priced designs, fewest battery units then
 * cheapest first. Without: the closest fit first, preferred brands leading.
 */
function ranked(
  candidates: Candidate[],
  rejected: Rejection[],
  catalogue: CatalogueItem[],
  prices?: UnitPrices,
  stock?: UnitsInStock
): CandidatesResult {
  if (prices) {
    const allPriced = candidates.map((c) => ({ c, price: designPrice(c, prices) })).filter((x) => x.price !== null);
    // Stock decides only among sensible designs: no more than about 1.5 times the fewest panels
    // any design needs, and an inverter no more than twice the smallest that works. Otherwise a
    // pile of small panels or an oversized inverter that happens to be in stock would win.
    const byIdP = new Map(catalogue.map((c) => [c.id, c]));
    const invW = (c: Candidate) => num(byIdP.get(c.inverterId)!, "rated_output_power") ?? Infinity;
    const withPanels = allPriced.filter((x) => x.c.counts.panels > 0);
    const fewestPanels = withPanels.length ? Math.min(...withPanels.map((x) => x.c.counts.panels)) : 0;
    const smallestInverter = allPriced.length ? Math.min(...allPriced.map((x) => invW(x.c))) : Infinity;
    const sensible = allPriced.filter(
      (x) => (x.c.counts.panels === 0 || x.c.counts.panels <= Math.max(fewestPanels + 2, Math.ceil(fewestPanels * 1.5))) && invW(x.c) <= smallestInverter * 2
    );
    const priced = sensible.length > 0 ? sensible : allPriced;
    if (priced.length > 0) {
      const rankOf = (c: Candidate) => (c.status === "compatible" ? 0 : c.checks.some((k) => k.id.startsWith("estimated_")) ? 2 : 1);
      // Decided 2026-12-02: parts in stock first. Designs whose inverter, battery, panels and
      // controllers are all in stock (enough units of each) lead; then those short of one part,
      // and so on. Then the fewest battery units (one if any will do), then the cheapest.
      const short = (id: string | null | undefined, units: number) => (stock && id && units > 0 && (stock.get(id) ?? 0) < units ? 1 : 0);
      const missing = (c: Candidate) =>
        short(c.inverterId, 1) + short(c.batteryId, c.counts.batteries) + short(c.panelId, c.counts.panels) + short(c.controller?.id, c.controller?.count ?? 0);
      priced.sort(
        (x, y) =>
          missing(x.c) - missing(y.c) ||
          x.c.counts.batteries - y.c.counts.batteries ||
          x.price! - y.price! ||
          rankOf(x.c) - rankOf(y.c) ||
          x.c.counts.arrayWp - y.c.counts.arrayWp
      );
      return { status: "ok", messages: [], candidates: priced.slice(0, MAX_CANDIDATES).map((x) => x.c), rejected };
    }
  }
  // Tens of thousands of combinations can pass, so every sort key is worked out once per
  // candidate, with products looked up by id rather than by scanning the catalogue.
  const byId = new Map(catalogue.map((c) => [c.id, c]));
  const skuOf = (id: string | null) => (id === null ? undefined : byId.get(id))?.sku ?? "";
  const keyed = candidates.map((c) => {
    const inv = byId.get(c.inverterId);
    return {
      c,
      // Priority brand first: designs made only of preferred parts, then partly, then none. Within
      // each, the closest fit leads, so a preferred design is never chosen just for being bigger.
      notPreferred: [c.inverterId, c.batteryId, c.panelId].filter((id) => id && !byId.get(id)?.preferred).length,
      units: c.counts.panels + c.counts.batteries + (c.controller?.count ?? 0),
      inverterW: (inv && num(inv, "rated_output_power")) ?? Number.MAX_SAFE_INTEGER,
      // Fully verified first, then designs needing a review, then designs built on estimated
      // figures. Verification only breaks ties, so a design on estimated figures (always marked
      // for a technician) can lead when it fits the need best.
      rank: c.status === "compatible" ? 0 : c.checks.some((k) => k.id.startsWith("estimated_")) ? 2 : 1,
      skus: `${skuOf(c.inverterId)}${skuOf(c.batteryId)}${skuOf(c.panelId)}`
    };
  });
  // Closest fit first: fewest units, then the smallest inverter, array and battery that passed.
  keyed.sort(
    (x, y) =>
      x.notPreferred - y.notPreferred ||
      x.units - y.units ||
      x.inverterW - y.inverterW ||
      x.c.counts.arrayWp - y.c.counts.arrayWp ||
      x.c.counts.batteryNominalWh - y.c.counts.batteryNominalWh ||
      x.rank - y.rank ||
      x.skus.localeCompare(y.skus)
  );

  const top = keyed.slice(0, MAX_CANDIDATES).map((k) => k.c);
  return {
    status: top.length > 0 ? "ok" : "no_candidates",
    messages: top.length > 0 ? [] : ["No combination of catalogue products passed every check."],
    candidates: top,
    rejected
  };
}

/**
 * Charge controller (MPPT) systems: an off-grid inverter (no solar input of its own), a battery
 * that holds the whole day's use, panels, and MPPT charge controllers sized for the charge current
 * the array sends into the battery. Strings are set by a technician on site, so every design here
 * is marked for review.
 */
function controllerCandidates(
  req: Requirements,
  a: Assumptions,
  catalogue: CatalogueItem[],
  by: (key: string) => CatalogueItem[],
  prices?: UnitPrices,
  stock?: UnitsInStock,
  maxChargeHours?: number
): CandidatesResult {
  const inverters = by("inverter").filter((inv) => text(inv, "topology") === "Off-grid");
  const batteries = by("battery");
  const panels = by("pv_panel").filter((p) => (num(p, "rated_power") ?? 0) > 0);
  const controllers = by("charge_controller").filter((c) => text(c, "technology") === "MPPT" && (num(c, "max_charge_current") ?? 0) > 0);
  const messages: string[] = [];
  if (inverters.length === 0) messages.push("No active off-grid inverters in the catalogue.");
  if (batteries.length === 0) messages.push("No active batteries in the catalogue.");
  if (panels.length === 0) messages.push("No active solar panels in the catalogue.");
  if (controllers.length === 0) messages.push("No active MPPT charge controllers in the catalogue.");
  if (messages.length > 0 || req.pvWp === null) {
    return { status: "no_candidates", messages, candidates: [], rejected: [] };
  }

  const candidates: Candidate[] = [];
  const rejected: Rejection[] = [];
  const reject = (inv: CatalogueItem, bat: CatalogueItem | null, pan: CatalogueItem | null, reason: string) => {
    if (rejected.length < MAX_REJECTED && !rejected.some((r) => r.reason === reason)) {
      rejected.push({ inverterId: inv.id, batteryId: bat?.id ?? null, panelId: pan?.id ?? null, reason });
    }
  };
  // The array depends only on the panel: enough panels for the energy the battery must take in.
  // Only the closest fit matters (fewest panels, then the smallest array), once among the
  // preferred brand's panels and once among the rest, which keeps the search within time.
  const closest = (list: { pan: CatalogueItem; count: number; arrayWp: number }[]) =>
    [...list].sort((x, y) => x.count - y.count || x.arrayWp - y.arrayWp || x.pan.sku.localeCompare(y.pan.sku))[0];
  const arraysAt = (targetWp: number) =>
    panels.map((pan) => {
      const wp = num(pan, "rated_power")!;
      const count = Math.max(1, Math.ceil(targetWp / wp - 1e-9));
      return { pan, count, arrayWp: count * wp };
    });
  const allArrays = arraysAt(req.pvWp);
  // With prices, the cheapest priced array is tried too.
  const pick = (list: typeof allArrays) => {
    const cheapestHere = prices
      ? list
          .filter((x) => prices.has(x.pan.id))
          .sort((x, y) => x.count * prices.get(x.pan.id)! - y.count * prices.get(y.pan.id)! || x.arrayWp - y.arrayWp)[0]
      : undefined;
    return [...new Set([cheapestHere, closest(list.filter((x) => x.pan.preferred)), closest(list.filter((x) => !x.pan.preferred))])].filter(
      (x): x is (typeof allArrays)[number] => Boolean(x)
    );
  };
  const arrays = pick(allArrays);
  const arraysByTarget = new Map<number, typeof allArrays>();
  // The controllers depend only on the battery bus and the array: worked out once for each.
  const controllerFor = new Map<string, { item: CatalogueItem; count: number; maxA: number } | null>();
  const bestController = (bus: number, arrayWp: number) => {
    const key = `${bus}:${arrayWp}`;
    if (!controllerFor.has(key)) {
      // Charge current the array can push into the battery bus.
      const neededA = arrayWp / bus;
      let best: { item: CatalogueItem; count: number; maxA: number } | null = null;
      for (const c of controllers) {
        const supported = num(c, "battery_voltage");
        if (supported !== undefined && supported !== bus) continue;
        const maxA = num(c, "max_charge_current")!;
        const n = Math.max(1, Math.ceil(neededA / maxA - 1e-9));
        // The fewest controllers (a pile of small ones is no installation), then with prices the
        // cheapest, without prices the smallest.
        const cost = (item: CatalogueItem, count: number) => (prices?.has(item.id) ? prices.get(item.id)! * count : Infinity);
        const better =
          !best ||
          n < best.count ||
          (n === best.count && (prices ? cost(c, n) < cost(best.item, best.count) : maxA < best.maxA));
        if (better) best = { item: c, count: n, maxA };
      }
      controllerFor.set(key, best);
    }
    return controllerFor.get(key)!;
  };

  for (const inv of inverters) {
    const base = inverterChecks(inv, req, "off_grid");
    const failed = base.find((c) => c.state === "fail");
    if (failed) {
      reject(inv, null, null, `${inv.sku}: ${failed.detail}`);
      continue;
    }
    const bus = num(inv, "battery_voltage");
    if (bus === undefined) {
      reject(inv, null, null, `${inv.sku} has no battery voltage, so batteries and controllers cannot be configured.`);
      continue;
    }
    for (const bat of batteries) {
      const batPlan = planBattery(inv, bat, req, a);
      if (typeof batPlan === "string") {
        reject(inv, bat, null, batPlan);
        continue;
      }
      const batFail = batPlan.checks.find((c) => c.state === "fail");
      if (batFail) {
        reject(inv, bat, null, `${bat.sku} with ${inv.sku}: ${batFail.detail}`);
        continue;
      }
      // With a charge-time rule the panels also refill the battery in time: more panels for a bigger bank.
      let batteryArrays = arrays;
      if (maxChargeHours) {
        const target = Math.round(Math.max(req.pvWp, chargeWp(batPlan.counts.batteryNominalWh, maxChargeHours, a)));
        if (!arraysByTarget.has(target)) arraysByTarget.set(target, pick(arraysAt(target)));
        batteryArrays = arraysByTarget.get(target)!;
      }
      for (const { pan, count, arrayWp } of batteryArrays) {
        const neededA = arrayWp / bus;
        const best = bestController(bus, arrayWp);
        if (!best) {
          reject(inv, bat, pan, `No MPPT charge controller works on the ${bus} V battery bus of ${inv.sku}.`);
          continue;
        }
        const checks: Check[] = [
          ...base,
          ...batPlan.checks,
          {
            id: "controller_current",
            label: "Charge controller",
            state: "pass",
            detail: `${best.count} × ${best.maxA} A MPPT controller${best.count === 1 ? "" : "s"} for the ${round2(neededA)} A the ${round2(arrayWp)} Wp array can send to the ${bus} V battery.`
          },
          {
            id: "controller_strings",
            label: "Panel strings",
            state: "review",
            detail: "The panels connect through the charge controllers; a technician sets the strings for their voltage limits."
          },
          ...(maxChargeHours ? [chargeCheck(batPlan.counts.batteryNominalWh, arrayWp, maxChargeHours, a)] : []),
          ...estimateChecks([inv, bat, pan, best.item])
        ];
        candidates.push({
          inverterId: inv.id,
          batteryId: bat.id,
          panelId: pan.id,
          counts: {
            panels: count,
            panelsPerString: 0,
            parallelStrings: 0,
            arrayWp,
            batteries: batPlan.counts.batteries,
            batteriesInSeries: batPlan.counts.batteriesInSeries,
            batteryStrings: batPlan.counts.batteryStrings,
            batteryNominalWh: batPlan.counts.batteryNominalWh
          },
          checks,
          status: statusOf(checks),
          controller: { id: best.item.id, count: best.count }
        });
      }
    }
  }
  return ranked(candidates, rejected, catalogue, prices, stock);
}
