import { describe, expect, test } from "vitest";
import { matchesWords, searchWords } from "./search";
import { batteryRatings, ratingRows, specSearchText } from "./batteryRatings";

const battery = { categoryKey: "battery", name: "Lithium battery 51.2V 100Ah", specValues: { nominal_voltage: 51.2, capacity_ah: 100, max_discharge_current: 100 } };

describe("battery ratings", () => {
  test("energy is V × Ah and discharge power is V × A, in both units", () => {
    expect(ratingRows(batteryRatings(battery))).toEqual([
      { label: "Stored energy (V × Ah)", value: "5,120 Wh (5.12 kWh)" },
      { label: "Max discharge power (V × A)", value: "5,120 W (5.12 kW)" }
    ]);
  });

  test("without voltage or capacity, the energy comes from what is saved or written", () => {
    expect(batteryRatings({ categoryKey: "battery", name: "Wall battery 10kWh", specValues: {} }).energyWh).toBe(10000);
    expect(batteryRatings({ categoryKey: "battery", description: "Nominal energy: 15.36 kWh", specValues: {} }).energyWh).toBe(15360);
    expect(batteryRatings({ categoryKey: "portable_power", specValues: { battery_energy: 1000 } }).energyWh).toBe(1000);
    const usable = batteryRatings({ categoryKey: "battery", specValues: { usable_energy: 4.6 } });
    expect(ratingRows(usable)[0]).toEqual({ label: "Usable energy", value: "4,600 Wh (4.6 kWh)" });
  });

  test("anything that is not a battery gets nothing", () => {
    expect(ratingRows(batteryRatings({ categoryKey: "inverter", name: "Hybrid inverter 5kW 48V", specValues: { battery_voltage: 48 } }))).toEqual([]);
  });

  test("search finds a battery by its worked-out figures", () => {
    const text = `${battery.name} ${specSearchText(battery, [{ key: "nominal_voltage", unit: "V" }, { key: "capacity_ah", unit: "Ah" }])}`;
    for (const term of ["5kwh", "5 kWh", "5120wh", "5,120 Wh", "5.12kw", "5kw battery"]) {
      expect(matchesWords(text, searchWords(term))).toBe(true);
    }
    expect(matchesWords(text, searchWords("10kwh"))).toBe(false);
  });

  test("voltage and capacity written only in the name or description still give the energy", () => {
    const product = { categoryKey: "battery", name: "Lithium battery 48V 100Ah", specValues: {} };
    expect(batteryRatings(product).energyWh).toBe(4800);
    const fromText = batteryRatings({ categoryKey: "lithium", categoryName: "Lithium batteries", name: "Wall battery", description: "Nominal voltage: 25.6 V, Capacity: 200 Ah", specValues: {} });
    expect(fromText.energyWh).toBe(5120);
    expect(matchesWords(`Lithium battery 48V 100Ah ${specSearchText(product)}`, searchWords("5kwh"))).toBe(true);
  });
});
