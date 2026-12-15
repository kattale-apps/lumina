import { describe, expect, test } from "vitest";
import { countInto, matchesWords, searchWords, sizeDistance, suggestionsFor } from "./search";

const has = (text: string, term: string) => matchesWords(text, searchWords(term));

describe("catalogue search", () => {
  test("matches the start of words, ignoring case and plurals", () => {
    expect(has("Solar panels", "solar")).toBe(true);
    expect(has("Solar panels", "sol")).toBe(true);
    expect(has("Solar panels", "panel")).toBe(true);
    expect(has("Lithium battery 48V 100Ah", "batteries")).toBe(true);
    expect(has("Lithium battery 48V 100Ah", "lithium 48v")).toBe(true);
    expect(has("Hybrid inverter 6kW 48V", "inverters")).toBe(true);
    expect(has("Solar panels", "lar")).toBe(false);
    expect(has("Lithium battery 48V", "lithium 24v")).toBe(false);
  });

  test("finds model codes inside a word", () => {
    expect(has("DEYE SUN-5K-SG04LP1-EU", "sg04")).toBe(true);
  });

  test("suggests the group first, then brands, then product names", () => {
    const all = [
      ...countInto("product", [{ value: "Solar panel 550W" }, { value: "Solar panel 550W" }, { value: "Solar street light 100W" }]),
      ...countInto("category", [{ value: "pv", label: "Solar panels" }]),
      ...countInto("brand", [{ value: "SOLARTHON" }])
    ];
    const shown = suggestionsFor("solar", all);
    expect(shown.map((s) => s.label)).toEqual(["Solar panels", "SOLARTHON", "Solar panel 550W", "Solar street light 100W"]);
    expect(shown[2].count).toBe(2);
    expect(suggestionsFor("", all)).toEqual([]);
  });

  test("finds sizes by value, whatever the unit or spacing", () => {
    expect(has("Lithium battery 51.2V 100Ah 5.12kWh", "5kwh")).toBe(true);
    expect(has("Lithium battery 51.2V 100Ah 5.12kWh", "5 kWh")).toBe(true);
    expect(has("Nominal energy: 5,120 Wh", "5kwh")).toBe(true);
    expect(has("Lithium battery 5 kWh", "5120wh")).toBe(true);
    expect(has("Lithium battery 51.2V 100Ah 5.12kWh", "5,120 wh battery")).toBe(true);
    expect(has("Lithium battery 51.2V 100Ah 5.12kWh", "lithium 48v")).toBe(true);
    expect(has("Lithium battery 12.8V 200Ah", "12v 200ah")).toBe(true);
    expect(has("Power bank 20000mAh", "20ah")).toBe(true);
  });

  test("does not match a different size or another kind of figure", () => {
    expect(has("Lithium battery 51.2V 100Ah 2.56kWh", "5kwh")).toBe(false);
    expect(has("Lithium battery 17.15kWh", "15kwh")).toBe(false);
    expect(has("Lithium battery 25.6V 100Ah 2.56kWh", "3kwh")).toBe(false);
    expect(has("Inverter 148V", "48v")).toBe(false);
    // Energy is not power: a 5 kW inverter is not a 5 kWh battery.
    expect(has("Hybrid inverter 5kW 48V", "5kwh")).toBe(false);
  });

  test("a typed power also finds a battery of that energy", () => {
    expect(has("Lithium battery 51.2V 100Ah 5.12kWh", "5kw battery")).toBe(true);
  });

  test("widening the tolerance finds the nearest sizes", () => {
    expect(has("Solar panel 580W", "550w")).toBe(false);
    expect(matchesWords("Solar panel 580W", searchWords("550w"), 3)).toBe(true);
  });

  test("the closest size comes first", () => {
    const w = searchWords("5kwh");
    expect(sizeDistance("Battery 5kWh", w)).toBe(0);
    expect(sizeDistance("Battery 5.12kWh", w) < sizeDistance("Battery 4800 Wh", w)).toBe(true);
  });
});
