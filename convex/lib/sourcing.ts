/** Pure rules for reseller (source) prices and orders; tested in sourcing.test.ts. */

/** A distribution price plus the source margin, in whole minor units. */
export function withSourceMargin(costMinor: number, percent: number) {
  return Math.round((costMinor * (100 + percent)) / 100);
}

export type SourceTier = 1 | 2 | 3 | 4;

/** Fulfilment priority for a source order: brand manager, distributor, reseller, then company stock. */
export function sourceTier(role: string | null): SourceTier {
  if (role === "brand_manager") return 1;
  if (role === "distributor") return 2;
  if (role === "reseller") return 3;
  return 4;
}

/** Whether a supplier's location looks like it is in the delivery town. */
export function sameTown(deliveryLocation: string, locations: { location: string; name: string }[]) {
  const where = deliveryLocation.toLowerCase();
  return locations.some((l) =>
    (l.location || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .some((word) => word.length >= 3 && where.includes(word))
  );
}


type RankableOffer = {
  supplierUserId: string | null;
  role: string | null;
  costMinor: number | null;
  onHand: number;
  uncounted: boolean;
  locations: { location: string; name: string }[];
};

/**
 * A source order line's offers in fulfilment order: by tier (brand manager, distributor, reseller,
 * company stock), and within a tier those with enough stock first, then the cheapest, then one in
 * the delivery town. The ordering reseller's own offer is left out. The suggestion is the first
 * offer with enough stock, or null.
 */
export function rankSourceOffers<T extends RankableOffer>(
  offers: T[],
  line: { quantity: number; deliveryLocation: string; resellerUserId: string | null }
) {
  const ranked = offers
    .filter((o) => !line.resellerUserId || o.supplierUserId !== line.resellerUserId)
    .map((o) => ({
      ...o,
      tier: sourceTier(o.role),
      enough: o.onHand >= line.quantity || o.uncounted,
      local: sameTown(line.deliveryLocation, o.locations)
    }))
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        Number(b.enough) - Number(a.enough) ||
        (a.costMinor ?? Infinity) - (b.costMinor ?? Infinity) ||
        Number(b.local) - Number(a.local)
    );
  const suggested = ranked.find((o) => o.enough) ?? null;
  return { ranked, suggestedUserId: suggested ? suggested.supplierUserId : undefined };
}
