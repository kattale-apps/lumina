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

const keyOf = (brand: string) => brand.trim().replace(/\s+/g, " ").toLowerCase();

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
