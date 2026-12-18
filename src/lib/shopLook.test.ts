import { describe, expect, test } from "vitest";
import { looseBrandKey, oneSpellingPerBrand } from "./shopLook";

describe("one spelling per brand in the shop", () => {
  test("capitals, spaces and dashes do not make a second brand", () => {
    expect(new Set(["Alltop", "ALLTOP", "All Top", "All-top", " Alltop "].map(looseBrandKey)).size).toBe(1);
    expect(looseBrandKey("Deye")).not.toBe(looseBrandKey("Dyness"));
  });

  test("every product carries one spelling of its brand, in capitals", () => {
    const { products, spellings } = oneSpellingPerBrand([
      { id: 1, brand: "Alltop" },
      { id: 2, brand: "ALLTOP" },
      { id: 3, brand: "Alltop " },
      { id: 4, brand: "LC Star" }
    ]);
    expect(products.map((p) => p.brand)).toEqual(["ALLTOP", "ALLTOP", "ALLTOP", "LC-STAR"]);
    expect(new Set(products.map((p) => p.brand)).size).toBe(2);
    expect(spellings.get("alltop")).toEqual(["Alltop", "ALLTOP"]);
  });
});
