/**
 * Watt-based figures for every battery (and the battery in a portable power station), shown with
 * its specifications and searchable, so a customer who types "5kwh", "5120wh" or "5kw battery"
 * finds a 51.2 V 100 Ah battery.
 *
 *   Stored energy        = nominal voltage (V) × capacity (Ah)                     → Wh and kWh
 *   Max discharge power  = nominal voltage (V) × max continuous discharge current (A) → W and kW
 *
 * Energy (Wh) and power (W) are different things and are never labelled as each other.
 * Where voltage or capacity is not saved, the energy comes from what is saved instead, in this
 * order: the portable power station's battery energy (Wh), the energy written in the product's
 * name or description ("5.12kWh"), then the usable energy (labelled as usable).
 *
 * Worked out each time a product is read, never stored, so the figures can never disagree with
 * the saved voltage or capacity after someone edits them.
 */
export type SpecValues = Record<string, number | string | boolean>;

export type BatteryRatings = {
  /** Stored energy in Wh, when it can be worked out. */
  energyWh: number | null;
  /** How the energy was found: V × Ah, a saved Wh figure, the product's own text, or usable energy. */
  energyFrom: "voltage_ah" | "saved" | "text" | "usable" | null;
  /** Maximum continuous discharge power in W (V × A), when both are saved. */
  dischargePowerW: number | null;
};

const NONE: BatteryRatings = { energyWh: null, energyFrom: null, dischargePowerW: null };

const positive = (v: unknown) => {
  const n = typeof v === "string" ? Number(v.replace(/,/g, "")) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
};

/** The first figure with one of these units written in a text, scaled: "5.12kWh" → 5120 (Wh). */
function figureInText(text: string | undefined, units: Record<string, number>) {
  if (!text) return null;
  const re = new RegExp(`(?<![0-9.])(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*(${Object.keys(units).join("|")})(?![a-z])`, "i");
  const m = re.exec(text);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return n > 0 ? n * units[m[2].toLowerCase()] : null;
}

/** The first energy written in a text, in Wh: "5.12kWh", "5 kWh", "5,120 Wh". */
export const energyInText = (text: string | undefined) => figureInText(text, { mwh: 1_000_000, kwh: 1000, wh: 1 });
const voltsInText = (text: string | undefined) => figureInText(text, { v: 1, volts: 1, volt: 1 });
const ahInText = (text: string | undefined) => figureInText(text, { ah: 1, mah: 0.001 });

/**
 * The ratings for one product. `categoryKey` decides whether it is a battery at all, so a solar
 * panel or an inverter never gets a "stored energy" row.
 */
export function batteryRatings(product: {
  categoryKey?: string;
  /** The category's name, for categories an administrator added ("Lithium batteries"). */
  categoryName?: string;
  specValues?: SpecValues;
  name?: string;
  description?: string;
}): BatteryRatings {
  const s = product.specValues ?? {};
  const key = `${product.categoryKey ?? ""} ${product.categoryName ?? ""}`.toLowerCase();
  const isBattery = key.includes("batter") && !key.includes("charger");
  const isStation = key.includes("portable_power") || key.includes("power station");
  if (!isBattery && !isStation) return NONE;

  // Saved specs first; where a brand only wrote them in the name or description ("48V 100Ah"), from there.
  const volts = positive(s.nominal_voltage) ?? positive(s.battery_voltage) ?? (isBattery ? voltsInText(product.name) ?? voltsInText(product.description) : null);
  const ah = positive(s.capacity_ah) ?? (isBattery ? ahInText(product.name) ?? ahInText(product.description) : null);
  const amps = positive(s.max_discharge_current);
  const dischargePowerW = isBattery && volts && amps ? Math.round(volts * amps) : null;

  // A figure written as energy in the name wins over V × Ah worked out from text.
  const savedVA = positive(s.nominal_voltage) && positive(s.capacity_ah);
  if (isBattery && volts && ah && (savedVA || !energyInText(product.name))) {
    return { energyWh: Math.round(volts * ah), energyFrom: "voltage_ah", dischargePowerW };
  }
  const saved = positive(s.battery_energy) ?? (positive(s.capacity_kwh) ? positive(s.capacity_kwh)! * 1000 : null);
  if (saved) return { energyWh: Math.round(saved), energyFrom: "saved", dischargePowerW };
  const written = energyInText(product.name) ?? energyInText(product.description);
  if (written) return { energyWh: Math.round(written), energyFrom: "text", dischargePowerW };
  const usable = positive(s.usable_energy);
  if (usable) return { energyWh: Math.round(usable * 1000), energyFrom: "usable", dischargePowerW };
  return { energyWh: null, energyFrom: null, dischargePowerW };
}

/** A number in thousands (kWh from Wh, kW from W), to 2 decimal places without trailing zeros. */
export const inThousands = (value: number) => String(Math.round(value / 10) / 100);

const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** Rows to show with the specifications, e.g. "Stored energy (V × Ah)": "5,120 Wh (5.12 kWh)". */
export function ratingRows(r: BatteryRatings): { label: string; value: string }[] {
  const rows = [];
  if (r.energyWh) {
    const label =
      r.energyFrom === "voltage_ah" ? "Stored energy (V × Ah)" : r.energyFrom === "usable" ? "Usable energy" : "Stored energy";
    rows.push({ label, value: `${grouped(r.energyWh)} Wh (${inThousands(r.energyWh)} kWh)` });
  }
  if (r.dischargePowerW) {
    rows.push({ label: "Max discharge power (V × A)", value: `${grouped(r.dischargePowerW)} W (${inThousands(r.dischargePowerW)} kW)` });
  }
  return rows;
}

type Field = { key: string; unit?: string; retired?: boolean };

/**
 * Words for search: every saved number with its unit ("5000 W 48 V 100 Ah") plus the battery
 * ratings in Wh and kWh, W and kW. Searching reads the units (convex/lib/search.ts), so "5kwh"
 * finds 5,120 Wh and "48v" finds 48 V, wherever the figure is saved.
 */
export function specSearchText(
  product: { categoryKey?: string; categoryName?: string; specValues?: SpecValues; name?: string; description?: string },
  fields: Field[] = []
) {
  const parts: string[] = [];
  const s = product.specValues ?? {};
  for (const f of fields) {
    const v = s[f.key];
    if (typeof v === "number" && Number.isFinite(v)) parts.push(f.unit ? `${v} ${f.unit}` : String(v));
    else if (typeof v === "string" && v.trim()) parts.push(v.trim());
  }
  const r = batteryRatings(product);
  if (r.energyWh) parts.push(`${r.energyWh} Wh ${inThousands(r.energyWh)} kWh`);
  if (r.dischargePowerW) parts.push(`${r.dischargePowerW} W ${inThousands(r.dischargePowerW)} kW`);
  return parts.join(" ");
}
