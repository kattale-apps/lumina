/**
 * Reads a product description written as "Name: value, Name: value" (how brand managers type
 * specs) into rows for a table, the ones customers compare most first. Null when the text is not
 * written that way, so it is shown as it is.
 */
export type SpecRow = { label: string; value: string };

// Specs customers compare first, by words in their name: power, capacity, voltage, battery type...
const FIRST = [
  "max charge", "rated power", "output power", "rated output", "power", "capacity", "pv input",
  "nominal battery voltage", "battery voltage", "nominal voltage", "battery type", "cell type",
  "wave", "efficiency", "cycle"
];

function rank(label: string) {
  const l = label.toLowerCase();
  const i = FIRST.findIndex((word) => l.includes(word));
  return i < 0 ? FIRST.length : i;
}

export function specRows(text: string): SpecRow[] | null {
  const parts = text
    .split(/\n|;|,\s*(?=[A-Za-z][^:,\n]{0,40}:)/)
    .map((p) => p.trim().replace(/[.,]$/, ""))
    .filter(Boolean);
  const rows: SpecRow[] = [];
  for (const part of parts) {
    const at = part.indexOf(":");
    if (at <= 0) return null;
    const label = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    if (!label || !value || label.length > 50) return null;
    rows.push({ label, value });
  }
  if (rows.length < 2) return null;
  // Sort by how much customers compare them; ties keep the brand manager's order.
  return rows.map((r, i) => ({ r, i, k: rank(r.label) })).sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.r);
}
