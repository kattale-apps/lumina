import { describe, expect, test } from "vitest";
import { looseBrandKey, oneSpellingPerBrand } from "./shopLook";

describe("one spelling per brand in the shop", () => {
  test("capitals, spaces and dashes do not make a second brand", () => {
    expect(new Set(["Alltop", "ALLTOP", "All Top", "All-top", " Alltop "].map(looseBrandKey)).size).toBe(1);
    expect(looseBrandKey("Deye")).not.toBe(looseBrandKey("Dyness"));
  });

  test("every product carries the spelling most of the brand's products use", () => {
    const { products, spellings } = oneSpellingPerBrand([
      { id: 1, brand: "Alltop" },
      { id: 2, brand: "ALLTOP" },
      { id: 3, brand: "Alltop " },
      { id: 4, brand: "Deye" }
    ]);
    expect(products.map((p) => p.brand)).toEqual(["Alltop", "Alltop", "Alltop", "Deye"]);
    expect(new Set(products.map((p) => p.brand)).size).toBe(2);
    expect(spellings.get("alltop")).toEqual(["Alltop", "ALLTOP"]);
  });
});
