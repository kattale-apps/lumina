/**
 * Reads specification values out of a spec sheet's text, for a product category's fields.
 *
 * Pure (no database), so it runs in the browser on pasted text and on the server on a PDF's text,
 * and is tested directly. It looks for each field's label, its short form in brackets ("Voc"), and
 * the wording datasheets commonly use, then takes the number after it (converting kW to W and the
 * like), or the matching option for choice fields. Every value comes with the line it was read
 * from, so a person checks it before saving: datasheets often list several models side by side,
 * and the first column is taken.
 */

export type SpecFieldDef = {
  key: string;
  label: string;
  type: "number" | "text" | "boolean" | "choice";
  unit?: string;
  options?: string[];
  retired?: boolean;
};

export type SpecSuggestion = {
  key: string;
  label: string;
  value: number | string;
  unit: string | null;
  /** The line of the spec sheet the value was read from. */
  source: string;
};

/** Wording datasheets use for the standard fields; `pick` 1 takes the second number (range maximum). */
const SYNONYMS: Record<string, (string | { alias: string; pick: number })[]> = {
  rated_power: ["maximum power", "max power", "peak power", "nominal power", "rated maximum power", "pmax"],
  voc: ["open circuit voltage", "open-circuit voltage"],
  vmp: ["maximum power voltage", "max power voltage", "optimum operating voltage", "vmpp"],
  isc: ["short circuit current", "short-circuit current"],
  imp: ["maximum power current", "max power current", "optimum operating current", "impp"],
  voc_temp_coeff: ["temperature coefficient of voc", "temperature coefficient of open circuit voltage", "voc temperature coefficient"],
  max_system_voltage: ["maximum system voltage", "max system voltage", "max. system voltage"],
  efficiency: ["module efficiency", "max efficiency", "peak efficiency", "efficiency"],
  rated_output_power: ["rated output power", "continuous output power", "rated power", "output power"],
  rated_output_apparent: ["rated output apparent power", "apparent power"],
  surge_power: ["surge power", "peak power"],
  output_voltage: ["output voltage", "ac output voltage", "nominal ac voltage"],
  output_frequency: ["output frequency", "ac output frequency"],
  battery_voltage: ["battery voltage", "nominal battery voltage", "dc input voltage"],
  max_pv_input_power: ["max pv input power", "maximum pv input power", "max. pv array power", "max pv array power", "max. pv input power"],
  max_pv_voltage: ["max pv input voltage", "maximum pv input voltage", "max. pv input voltage", "max. dc input voltage", "max pv open circuit voltage", "max. pv open circuit voltage"],
  mppt_min_voltage: [{ alias: "mppt voltage range", pick: 0 }, { alias: "mppt range", pick: 0 }, { alias: "mppt operating voltage range", pick: 0 }],
  mppt_max_voltage: [{ alias: "mppt voltage range", pick: 1 }, { alias: "mppt range", pick: 1 }, { alias: "mppt operating voltage range", pick: 1 }],
  max_pv_current: ["max pv input current", "max. pv input current", "maximum pv input current", "max input current"],
  mppt_count: ["number of mppt", "number of mpp trackers", "mppt trackers", "no. of mppt"],
  max_charge_current: ["max charge current", "max. charge current", "maximum charging current", "max charging current", "max. charging current"],
  nominal_voltage: ["nominal voltage", "rated voltage"],
  capacity_ah: ["nominal capacity", "rated capacity", "capacity"],
  energy_kwh: ["nominal energy", "rated energy", "energy"],
  max_discharge_current: ["max discharge current", "max. discharge current", "maximum discharge current", "max continuous discharge current"],
  recommended_dod: ["depth of discharge", "dod"],
  cycle_life: ["cycle life", "cycles"],
  weight: ["weight", "net weight"],
  length: ["length"],
  width: ["width"]
};

/** Multipliers from a unit written in the sheet to the field's unit. */
const SCALE: Record<string, Record<string, number>> = {
  w: { kw: 1000, mw: 1e6, w: 1, wp: 1, kwp: 1000 },
  wp: { kw: 1000, kwp: 1000, w: 1, wp: 1 },
  va: { kva: 1000, va: 1 },
  wh: { kwh: 1000, wh: 1 },
  kwh: { wh: 0.001, kwh: 1 },
  v: { kv: 1000, mv: 0.001, v: 1 },
  a: { ma: 0.001, a: 1 },
  kg: { g: 0.001, kg: 1 },
  mm: { cm: 10, m: 1000, mm: 1 }
};

function normalise(text: string) {
  return text
    .replace(/[‐-―−]/g, "-")
    .replace(/[ \t]/g, " ")
    .replace(/ {2,}/g, " ")
    .toLowerCase();
}

function aliasesFor(field: SpecFieldDef): { alias: string; pick: number }[] {
  const out: { alias: string; pick: number }[] = [];
  const add = (alias: string, pick = 0) => {
    const a = normalise(alias).trim();
    if (a.length >= 2 && !out.some((o) => o.alias === a && o.pick === pick)) out.push({ alias: a, pick });
  };
  for (const s of SYNONYMS[field.key] ?? []) typeof s === "string" ? add(s) : add(s.alias, s.pick);
  const inBrackets = field.label.match(/\(([^)]+)\)/);
  add(field.label);
  add(field.label.replace(/\([^)]*\)/g, ""));
  if (inBrackets) add(inBrackets[1]);
  add(field.key.replace(/_/g, " "));
  // Longer wording first, so "max pv input voltage" wins over "voltage".
  return out.sort((a, b) => b.alias.length - a.alias.length);
}

/** Where `alias` starts in `line` as whole words, or -1. */
function findWord(line: string, alias: string) {
  let from = 0;
  while (from <= line.length) {
    const i = line.indexOf(alias, from);
    if (i < 0) return -1;
    const before = i === 0 ? " " : line[i - 1];
    const after = line[i + alias.length] ?? " ";
    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return i;
    from = i + 1;
  }
  return -1;
}

/** Numbers in the text with the unit written after each: "5,000 w", "49,9v", "-0.27 %/°c", "120~450 v". */
function numbersIn(text: string) {
  const out: { value: number; unit: string }[] = [];
  const re = /(-?\d+(?:[.,]\d+)*)\s*([a-z%°/]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    let raw = m[1];
    // In "150-425V" the dash joins a range; it is not a minus sign.
    if (raw.startsWith("-") && m.index > 0 && /[\d\s]/.test(text[m.index - 1]) && /\d/.test(text.slice(0, m.index).trim().slice(-1))) {
      raw = raw.slice(1);
    }
    // 5,000 and 1,000,000 are thousands; 49,9 is a decimal comma.
    if (/^-?\d{1,3}(,\d{3})+$/.test(raw)) raw = raw.replace(/,/g, "");
    else raw = raw.replace(",", ".");
    const value = Number(raw);
    if (Number.isFinite(value)) out.push({ value, unit: m[2] });
  }
  return out;
}

function scaled(value: number, written: string, fieldUnit: string | undefined) {
  if (!fieldUnit) return value;
  const target = fieldUnit.toLowerCase();
  const table = SCALE[target];
  if (!table) return value;
  const unit = written.replace(/[^a-z]/g, "");
  const factor = table[unit];
  return factor === undefined ? value : Math.round(value * factor * 1000) / 1000;
}

/** Spec values found in the text, one per field at most, in the category's field order. */
export function extractSpecs(text: string, fields: SpecFieldDef[]): SpecSuggestion[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0 && l.length <= 400);
  const lower = lines.map(normalise);
  const found: SpecSuggestion[] = [];
  for (const field of fields) {
    if (field.retired || field.type === "boolean") continue;
    let suggestion: SpecSuggestion | null = null;
    for (const { alias, pick } of aliasesFor(field)) {
      for (let i = 0; i < lower.length && !suggestion; i++) {
        const at = findWord(lower[i], alias);
        if (at < 0) continue;
        const rest = lower[i].slice(at + alias.length);
        if (field.type === "number") {
          const numbers = numbersIn(rest);
          const n = numbers[pick];
          if (!n) continue;
          suggestion = { key: field.key, label: field.label, value: scaled(n.value, n.unit, field.unit), unit: field.unit || null, source: lines[i] };
        } else if (field.type === "choice") {
          const option = (field.options ?? []).find((o) => findWord(lower[i], normalise(o)) >= 0 || rest.includes(normalise(o).split(/[\s-]/)[0]));
          if (option) suggestion = { key: field.key, label: field.label, value: option, unit: null, source: lines[i] };
        } else {
          const value = lines[i].slice(at + alias.length).replace(/^[\s:.\-=]+/, "").trim().slice(0, 80);
          if (value) suggestion = { key: field.key, label: field.label, value, unit: null, source: lines[i] };
        }
      }
      if (suggestion) break;
    }
    // A choice can also be named anywhere in the sheet ("Monocrystalline"), when only one option is.
    if (!suggestion && field.type === "choice" && field.options?.length) {
      const named = field.options.filter((o) => lower.some((l) => findWord(l, normalise(o)) >= 0));
      if (named.length === 1) {
        const i = lower.findIndex((l) => findWord(l, normalise(named[0])) >= 0);
        suggestion = { key: field.key, label: field.label, value: named[0], unit: null, source: lines[i] };
      }
    }
    if (suggestion) found.push(suggestion);
  }
  return found;
}
