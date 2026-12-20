/**
 * How the shop tells part categories and brands apart at a glance: each category has an emoji,
 * each brand its own colour.
 */

const PART_EMOJI: [RegExp, string][] = [
  [/solar panel/i, "☀️"],
  [/inverter/i, "⚡"],
  [/lithium/i, "🔋"],
  [/battery charger|charger/i, "🔌"],
  [/gel|agm|lead|batter/i, "🪫"],
  [/charge controller/i, "🎛️"],
  [/portable|power station/i, "🧳"],
  [/light/i, "💡"],
  [/cable|wire/i, "➰"],
  [/accessor|mount|bracket/i, "🔩"],
  [/protect|breaker|fuse|surge/i, "🛡️"],
  [/appliance|fridge|fan|tv/i, "📺"]
];

/**
 * Battery types are drawn as a full battery in their own colour (emojis cannot be recoloured):
 * light blue lithium, green AGM, red gel, lead-acid and other batteries. Not battery chargers.
 */
export function partBattery(part: string): { fill: string; edge: string } | null {
  if (/charger/i.test(part) || !/batter/i.test(part)) return null;
  if (/lithium/i.test(part)) return { fill: "#7dd3fc", edge: "#0284c7" };
  if (/agm/i.test(part)) return { fill: "#4ade80", edge: "#15803d" };
  return { fill: "#f87171", edge: "#b91c1c" };
}

/** The emoji for a part category, e.g. "☀️" for Solar panels. */
export function partEmoji(part: string) {
  for (const [pattern, emoji] of PART_EMOJI) if (pattern.test(part)) return emoji;
  return "📦";
}

/**
 * Twelve clearly different hues, each dark enough for white text and readable as text on a pale
 * tint of itself. Neighbours differ most, so brands next to each other alphabetically contrast.
 */
const BRAND_COLOURS = [
  "#1d4ed8", "#be123c", "#047857", "#7c3aed", "#c2410c", "#0e7490",
  "#a21caf", "#4d7c0f", "#4338ca", "#b45309", "#334155", "#9f1239"
];

/** The same key the server uses for a brand: "DEYE", "Deye" and "deye " are one brand. */
export const keyOf = (brand: string) => brand.trim().replace(/\s+/g, " ").toLowerCase();

function hashed(key: string) {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return BRAND_COLOURS[hash % BRAND_COLOURS.length];
}

/**
 * A colour per brand for a catalogue: brands in alphabetical order take the colours in turn, so
 * up to twelve brands never share one; any beyond that get a colour from their name. Built from
 * every brand in the catalogue (not the filtered list), so a brand keeps its colour while filtering.
 */
export function brandColours(allBrands: string[]) {
  const keys = [...new Set(allBrands.map(keyOf))].sort();
  const map = new Map(keys.map((k, i) => [k, i < BRAND_COLOURS.length ? BRAND_COLOURS[i] : hashed(k)]));
  return (brand: string) => map.get(keyOf(brand)) ?? hashed(keyOf(brand));
}

/** A brand with capitals, spaces and dashes ignored: "Alltop", "ALLTOP", "All Top" and "All-top" are one. */
export const looseBrandKey = (brand: string) => brand.toLowerCase().replace(/[^a-z0-9]/g, "");

/** How the shop writes a brand: in capitals, or as set here for brands written their own way. */
const SHOP_BRAND_NAMES: Record<string, string> = { lcstar: "LC-STAR" };
export const shopBrandName = (brand: string) => SHOP_BRAND_NAMES[looseBrandKey(brand)] ?? brand.trim().replace(/\s+/g, " ").toUpperCase();

/**
 * One brand name per brand for the shop: products whose brand is typed differently ("Alltop" and
 * "ALLTOP") all carry the spelling most of them use (on a tie, the first alphabetically), so the
 * brand gets one button and one store. The shop shows every brand in capitals ("LC STAR").
 * Also returns every spelling of each brand, for finding its logo.
 */
export function oneSpellingPerBrand<T extends { brand: string }>(products: T[]) {
  const counts = new Map<string, Map<string, number>>();
  for (const p of products) {
    const name = p.brand.trim().replace(/\s+/g, " ");
    const key = looseBrandKey(name);
    const byName = counts.get(key) ?? new Map<string, number>();
    byName.set(name, (byName.get(name) ?? 0) + 1);
    counts.set(key, byName);
  }
  const chosen = new Map<string, string>();
  const spellings = new Map<string, string[]>();
  for (const [key, byName] of counts) {
    const names = [...byName].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    chosen.set(key, shopBrandName(names[0][0]));
    spellings.set(key, names.map(([n]) => n));
  }
  return {
    products: products.map((p) => {
      const name = chosen.get(looseBrandKey(p.brand)) ?? p.brand;
      return name === p.brand ? p : { ...p, brand: name };
    }),
    spellings
  };
}
