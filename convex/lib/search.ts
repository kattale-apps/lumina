/**
 * Word-by-word search used by the catalogue search boxes. Every typed word must start a word in
 * the text, ignoring case and simple plurals, so "solar" finds "Solar panels", "panel" finds
 * "Solar panels" and "batteries" finds "Lithium battery".
 */
function stem(word: string) {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("es") && /(ch|sh|x|ss)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

const wordsOf = (text: string) => text.toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean);

/*
 * Sizes with units. A typed size ("5kwh", "5 kWh", "5,120 Wh", "48v", "200ah") is matched by
 * value, not by letters: "5kwh" finds a battery written "5.12kWh", "5,120 Wh" or "5 kWh", and
 * "15kwh" no longer finds "17.15kWh". Units are converted (kWh ↔ Wh, kW ↔ W, mAh ↔ Ah), and a
 * size counts when it is within 5% of what was typed (7% for volts, so "48v" finds 51.2 V
 * lithium batteries and "12v" finds 12.8 V ones). Energy (Wh) and power (W) stay apart, except
 * that a typed power also finds batteries of that energy, because customers say "5kw battery".
 */
type Dimension = "energy" | "power" | "apparent" | "voltage" | "charge" | "current";
const UNITS: Record<string, { dim: Dimension; factor: number }> = {
  mwh: { dim: "energy", factor: 1_000_000 },
  kwh: { dim: "energy", factor: 1000 },
  wh: { dim: "energy", factor: 1 },
  kva: { dim: "apparent", factor: 1000 },
  va: { dim: "apparent", factor: 1 },
  kw: { dim: "power", factor: 1000 },
  w: { dim: "power", factor: 1 },
  watt: { dim: "power", factor: 1 },
  watts: { dim: "power", factor: 1 },
  mah: { dim: "charge", factor: 0.001 },
  ah: { dim: "charge", factor: 1 },
  v: { dim: "voltage", factor: 1 },
  volt: { dim: "voltage", factor: 1 },
  volts: { dim: "voltage", factor: 1 },
  a: { dim: "current", factor: 1 },
  amp: { dim: "current", factor: 1 },
  amps: { dim: "current", factor: 1 }
};
const UNIT = "mwh|kwh|wh|kva|va|kw|watts|watt|w|mah|ah|volts|volt|v|amps|amp|a";
const TYPED_SIZE = new RegExp(`^(\\d+(?:\\.\\d+)?)(${UNIT})$`);
const SIZE_IN_TEXT = new RegExp(`(?<![0-9.])(\\d+(?:\\.\\d+)?)\\s*(${UNIT})(?![a-z])`, "g");
const JOIN_UNIT = new RegExp(`(\\d)\\s+(${UNIT})(?![a-z])`, "g");

export type Size = { dim: Dimension; value: number };

/** Lower case, "5,120" as 5120 and "5 kWh" as one word "5kwh". */
const tidy = (text: string) => text.toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g, "$1");

/** Every size written in a text, in base units (Wh, W, VA, V, Ah, A). */
export function sizesIn(text: string): Size[] {
  const out: Size[] = [];
  for (const m of tidy(text).matchAll(SIZE_IN_TEXT)) {
    const unit = UNITS[m[2]];
    out.push({ dim: unit.dim, value: Number(m[1]) * unit.factor });
  }
  return out;
}

const ALSO: Record<Dimension, Dimension[]> = {
  energy: ["energy"],
  power: ["power", "apparent", "energy"],
  apparent: ["apparent", "power"],
  voltage: ["voltage"],
  charge: ["charge"],
  current: ["current"]
};

/**
 * Whether a size in the text answers a typed size. `widen` multiplies the tolerance, for showing
 * the nearest sizes when nothing is within 5% (see nearestSizes).
 */
export function sizeMatches(typed: Size, found: Size, widen = 1) {
  if (!ALSO[typed.dim].includes(found.dim)) return false;
  const tolerance = (typed.dim === "voltage" ? 0.07 : 0.05) * widen;
  return Math.abs(found.value - typed.value) <= typed.value * tolerance + 1e-9;
}

/**
 * How far a text's sizes are from the typed sizes (0 = exact), so the closest come first:
 * "5kwh" lists 5 kWh, then 5.12 kWh, then 4.8 kWh. 0 when nothing was typed as a size.
 */
export function sizeDistance(text: string, words: ReturnType<typeof searchWords>) {
  let total = 0;
  let sizes: Size[] | null = null;
  for (const w of words) {
    if (!w.size) continue;
    sizes ??= sizesIn(text);
    const gaps = sizes.filter((f) => ALSO[w.size!.dim].includes(f.dim)).map((f) => Math.abs(f.value - w.size!.value) / w.size!.value);
    total += gaps.length ? Math.min(...gaps) : 1;
  }
  return total;
}

/** Whether any typed word is a size, so a search may fall back to the nearest sizes. */
export const hasSize = (words: ReturnType<typeof searchWords>) => words.some((w) => w.size);

/** How much the tolerance is widened, step by step, when a sized search finds nothing: 15%, then 30%. */
export const NEAREST_STEPS = [3, 6];

type Word = { raw: string; stem: string; size?: Size };

/** Typed words, ready to match many texts. */
export function searchWords(term: string): Word[] {
  return wordsOf(tidy(term).replace(JOIN_UNIT, "$1$2"))
    .map((w) => {
      const m = TYPED_SIZE.exec(w);
      const unit = m ? UNITS[m[2]] : undefined;
      const size = m && unit && Number(m[1]) > 0 ? { dim: unit.dim, value: Number(m[1]) * unit.factor } : undefined;
      return size ? { raw: w, stem: w, size } : { raw: w, stem: stem(w) };
    })
    .slice(0, 8);
}

/** Neighbouring words run together ("solar panel" -> "solarpanel"), so "solarpanels" is found. */
function joined(words: string[]) {
  const out: string[] = [];
  for (let i = 0; i + 1 < words.length; i++) {
    out.push(words[i] + words[i + 1]);
    if (i + 2 < words.length) out.push(words[i] + words[i + 1] + words[i + 2]);
  }
  return out;
}

/** Edit distance with swapped neighbours counted as one change ("baterry" -> "battery" is 1). */
function editDistance(a: string, b: string) {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/**
 * A misspelt word close to a word of the text, or to its start for a word typed part-way:
 * one letter wrong, missing, extra or swapped in 4 to 6 letters, two from 7 letters on. Words
 * with digits (sizes, model codes) are never guessed.
 */
function closeTo(typed: string, word: string) {
  if (typed.length < 4 || /\d/.test(typed)) return false;
  const most = typed.length >= 7 ? 2 : 1;
  if (word.length + most < typed.length) return false;
  const whole = [word, word.slice(0, typed.length), word.slice(0, typed.length + 1), word.slice(0, typed.length - 1)];
  return whole.some((w) => w.length >= 3 && Math.abs(w.length - typed.length) <= most && editDistance(typed, w) <= most);
}

/**
 * True when every typed word starts some word of the text (or the text contains it, for model
 * codes), and every typed size is written in the text (see the sizes note above). Words typed
 * together are found too ("solarpanels" finds "Solar panels"). With `loose`, a misspelt word
 * also counts when it is close to a word of the text ("baterry", "invertor", "solar pannel"):
 * searches try that only when the exact words find nothing.
 */
export function matchesWords(text: string, words: ReturnType<typeof searchWords>, widen = 1, loose = false) {
  if (words.length === 0) return true;
  const lower = text.toLowerCase();
  const textWords = wordsOf(text);
  const textStems = textWords.map(stem);
  const runTogether = [...joined(textWords), ...joined(textStems)];
  let sizes: Size[] | null = null;
  return words.every((w) => {
    if (w.size) {
      sizes ??= sizesIn(text);
      return sizes.some((found) => sizeMatches(w.size!, found, widen));
    }
    return (
      textWords.some((t) => t.startsWith(w.raw)) ||
      textStems.some((t) => t.startsWith(w.stem)) ||
      (w.raw.length >= 5 && runTogether.some((t) => t.startsWith(w.raw) || t.startsWith(w.stem))) ||
      (w.raw.length >= 3 && /\d/.test(w.raw) && containsCode(lower, w.raw)) ||
      (loose && [...textWords, ...(w.raw.length >= 7 ? runTogether : [])].some((t) => closeTo(w.raw, t) || closeTo(w.stem, t)))
    );
  });
}

/**
 * The items a search finds: by the exact words first, and only when they find nothing, with
 * misspellings allowed (see matchesWords).
 */
export function searchItems<T>(items: T[], textOf: (item: T) => string, words: ReturnType<typeof searchWords>, widen = 1) {
  if (words.length === 0) return items;
  const exact = items.filter((i) => matchesWords(textOf(i), words, widen));
  return exact.length ? exact : items.filter((i) => matchesWords(textOf(i), words, widen, true));
}

/** A typed code found inside the text, but a number never from the middle of another number. */
function containsCode(hay: string, typed: string) {
  if (!/^[0-9.]/.test(typed)) return hay.includes(typed);
  for (let at = hay.indexOf(typed); at >= 0; at = hay.indexOf(typed, at + 1)) {
    if (at === 0 || !/[0-9.]/.test(hay[at - 1])) return true;
  }
  return false;
}

export type Suggestion = {
  /** What the suggestion is: a group of products, a brand, a supplier, or one product name. */
  kind: "category" | "brand" | "supplier" | "product";
  /** The value it applies (a category id, a brand, a product name). */
  value: string;
  label: string;
  /** How many products it covers. */
  count: number;
};

const KIND_ORDER: Record<Suggestion["kind"], number> = { category: 0, brand: 1, supplier: 2, product: 3 };

/**
 * The suggestions to show under a search box: categories first, then brands, then product names,
 * with labels that start with what was typed ahead of the rest.
 */
export function suggestionsFor(term: string, all: Suggestion[], limit = 8) {
  const words = searchWords(term);
  if (words.length === 0) return [];
  const first = words[0].raw;
  return searchItems(all, (s) => s.label, words)
    .sort(
      (a, b) =>
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
        Number(!a.label.toLowerCase().startsWith(first)) - Number(!b.label.toLowerCase().startsWith(first)) ||
        b.count - a.count ||
        a.label.localeCompare(b.label)
    )
    .slice(0, limit);
}

/** Counts values into suggestions of one kind, e.g. product names with how many brands sell each. */
export function countInto(kind: Suggestion["kind"], values: { value: string; label?: string }[]): Suggestion[] {
  const map = new Map<string, Suggestion>();
  for (const v of values) {
    if (!v.value) continue;
    const key = v.value.toLowerCase();
    const s = map.get(key);
    if (s) s.count++;
    else map.set(key, { kind, value: v.value, label: v.label ?? v.value, count: 1 });
  }
  return [...map.values()];
}
