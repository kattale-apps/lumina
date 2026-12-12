import { describe, expect, test } from "vitest";
import { rankSourceOffers, sameTown, sourceTier, withSourceMargin } from "./lib/sourcing";

const offer = (supplierUserId: string | null, role: string | null, costMinor: number | null, onHand: number, location = "") => ({
  supplierUserId, role, costMinor, onHand, uncounted: false, locations: [{ name: "Store", location }]
});

describe("source price", () => {
  test("adds the source margin to the distribution price", () => {
    expect(withSourceMargin(3_000_000, 5)).toBe(3_150_000);
    expect(withSourceMargin(1_000, 0)).toBe(1_000);
  });
});

describe("fulfilment order for reseller orders", () => {
  test("tiers: brand manager, distributor, reseller, company", () => {
    expect([sourceTier("brand_manager"), sourceTier("distributor"), sourceTier("reseller"), sourceTier(null)]).toEqual([1, 2, 3, 4]);
  });

  test("brand manager without stock is passed over for a distributor with stock", () => {
    const { ranked, suggestedUserId } = rankSourceOffers(
      [offer("res2", "reseller", 3_100_000, 2), offer("bm", "brand_manager", 3_000_000, 0), offer("dist", "distributor", 3_000_000, 5, "Kampala")],
      { quantity: 2, deliveryLocation: "Gulu", resellerUserId: "res1" }
    );
    expect(ranked.map((o) => o.supplierUserId)).toEqual(["bm", "dist", "res2"]);
    expect(suggestedUserId).toBe("dist");
  });

  test("the brand manager comes first when they have stock", () => {
    const { suggestedUserId } = rankSourceOffers(
      [offer("dist", "distributor", 2_900_000, 5), offer("bm", "brand_manager", 3_000_000, 3)],
      { quantity: 2, deliveryLocation: "Gulu", resellerUserId: "res1" }
    );
    expect(suggestedUserId).toBe("bm");
  });

  test("never the ordering reseller's own stock; other resellers last", () => {
    const { ranked, suggestedUserId } = rankSourceOffers(
      [offer("res1", "reseller", 1, 99), offer("res2", "reseller", 3_100_000, 4), offer("dist", "distributor", 3_000_000, 1)],
      { quantity: 2, deliveryLocation: "Gulu", resellerUserId: "res1" }
    );
    expect(ranked.some((o) => o.supplierUserId === "res1")).toBe(false);
    expect(suggestedUserId).toBe("res2");
  });

  test("within a tier: cheapest, then the one in the delivery town", () => {
    const { suggestedUserId } = rankSourceOffers(
      [offer("d1", "distributor", 3_000_000, 5, "Kampala"), offer("d2", "distributor", 3_000_000, 5, "Gulu town")],
      { quantity: 1, deliveryLocation: "Gulu, Northern", resellerUserId: null }
    );
    expect(suggestedUserId).toBe("d2");
    expect(sameTown("Gulu", [{ name: "x", location: "" }])).toBe(false);
  });

  test("no suggestion when nobody has enough", () => {
    expect(rankSourceOffers([offer("bm", "brand_manager", 1, 1)], { quantity: 5, deliveryLocation: "", resellerUserId: null }).suggestedUserId).toBeUndefined();
  });
});
