/**
 * Short shop lines for a product, from its saved specifications (and, where a brand only wrote it
 * there, its name or description):
 *  - its voltage ("Vmp 41.8 V · Voc 49.9 V" for a panel, "48 V" for a battery, ...), shown on
 *    every item where it is known;
 *  - for cables, the conductor size in mm², worked out from the American wire gauge (AWG) when
 *    only that is saved ("13.3 mm² (6 AWG)"), and the length of a ready-made lead;
 *  - whether a cable is sold by the metre (its length per unit is 1 m), so buyers order metres.
 */
import type { SpecValues } from "./batteryRatings";

type Product = { categoryKey?: string; categoryName?: string; specValues?: SpecValues; name?: string; description?: string };
type Field = { key: string; label: string; unit?: string; retired?: boolean };

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null);
const fmt = (value: number) => String(Math.round(value * 100) / 100);

/** Cross-section in mm² of a solid conductor of this American wire gauge (0000 = "4/0" → -3). */
export function awgToMm2(awg: number) {
  const diameterMm = 0.127 * 92 ** ((36 - awg) / 39);
  const area = (Math.PI / 4) * diameterMm ** 2;
  // Three significant figures, as cable tables give it (13.3, 5.26, 0.823).
  return Number(area.toPrecision(3));
}

/** A gauge written in the name or description: "6 AWG", "10AWG", "2/0 AWG", "6#" (6 gauge). */
export function awgInText(text: string | undefined) {
  if (!text) return null;
  const aught = /(\d)\s*\/\s*0\s*(?:awg|ga\b|gauge)/i.exec(text);
  if (aught) return 1 - Number(aught[1]);
  const plain = /(?:^|[^\d.])(\d{1,2})\s*(?:awg|#|ga\b|gauge)/i.exec(text);
  return plain ? Number(plain[1]) : null;
}

/** A voltage written in the name or description: "12V", "48 V", "24 volts" (the first one). */
function voltsInText(text: string | undefined) {
  if (!text) return null;
  const m = /(?:^|[^\w.])(\d+(?:\.\d+)?)\s*(?:v|volts?)\b/i.exec(text);
  return m ? Number(m[1]) : null;
}

const kind = (p: Product) => `${p.categoryKey ?? ""} ${p.categoryName ?? ""}`.toLowerCase();

/** The product's voltage in a few words, or null when nothing about it is known. */
export function voltageLine(p: Product, fields: Field[] = []): string | null {
  const s = p.specValues ?? {};
  const k = kind(p);
  const parts: string[] = [];
  const add = (label: string, value: unknown, suffix = "") => {
    const v = num(value);
    if (v) parts.push(`${label}${label ? " " : ""}${fmt(v)} V${suffix}`);
  };
  if (k.includes("pv_panel") || k.includes("panel")) {
    add("Vmp", s.vmp);
    add("Voc", s.voc);
    if (!parts.length) add("System up to", s.max_system_voltage);
  } else if (k.includes("inverter")) {
    add("Battery", s.battery_voltage);
    add("Output", s.output_voltage, " AC");
    add("Solar input up to", s.max_pv_voltage);
  } else if (k.includes("charge_controller") || k.includes("controller")) {
    add("Battery", s.battery_voltage);
    add("Solar input up to", s.max_pv_voltage);
  } else if (k.includes("charger")) {
    add("Output", s.output_voltage);
  } else if (k.includes("batter")) {
    add("", s.nominal_voltage ?? s.battery_voltage);
  } else if (k.includes("portable_power") || k.includes("power station")) {
    add("Battery", s.battery_voltage);
  } else if (k.includes("protection")) {
    add("Rated", s.rated_voltage, typeof s.current_type === "string" ? ` ${s.current_type}` : "");
  } else if (k.includes("cable")) {
    add("Rated", s.rated_voltage);
  } else {
    // A category an administrator added: every saved voltage, with its own label.
    for (const f of fields) if (!f.retired && f.unit === "V") add(f.label, s[f.key]);
  }
  if (!parts.length) {
    const written = voltsInText(p.name) ?? voltsInText(p.description);
    if (written) parts.push(`${fmt(written)} V`);
  }
  return parts.length ? parts.join(" · ") : null;
}

const isCable = (p: Product) => kind(p).includes("cable") || kind(p).includes("wire");

/** A cable's size in mm² (from the AWG when only that is known), and a ready-made lead's length. */
export function cableLine(p: Product): string | null {
  if (!isCable(p)) return null;
  const s = p.specValues ?? {};
  const awg = typeof s.awg === "number" ? s.awg : awgInText(p.name) ?? awgInText(p.description);
  const mm2 = num(s.conductor_size) ?? (awg !== null ? awgToMm2(awg) : null);
  const parts: string[] = [];
  if (mm2) parts.push(`${fmt(mm2)} mm²${awg !== null ? ` (${awg < 1 ? `${1 - awg}/0` : awg} AWG)` : ""}`);
  const length = num(s.length);
  if (length && !soldByMetre(p)) parts.push(length < 1 ? `${Math.round(length * 100)} cm long` : `${fmt(length)} m long`);
  return parts.length ? parts.join(" · ") : null;
}

/** A cable sold by the metre: its length per unit is 1 m (or it says "per metre"). */
export function soldByMetre(p: Product) {
  if (!isCable(p)) return false;
  const length = num(p.specValues?.length);
  if (length !== null) return length === 1;
  return /per\s*met(?:er|re)|\/\s*m\b/i.test(`${p.name ?? ""} ${p.description ?? ""}`);
}
