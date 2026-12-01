import { describe, expect, test } from "vitest";
import { DEFAULT_CATEGORIES } from "./lib/catalogueDefaults";
import { extractSpecs, type SpecFieldDef } from "./lib/specExtract";

const fieldsOf = (key: string) =>
  DEFAULT_CATEGORIES.find((c) => c.key === key)!.fields.map((f) => ({ ...f, retired: false })) as SpecFieldDef[];
const values = (text: string, category: string) =>
  Object.fromEntries(extractSpecs(text, fieldsOf(category)).map((s) => [s.key, s.value]));

describe("reading specs from a spec sheet's text", () => {
  test("a solar panel datasheet, first model column, decimal commas and thousands", () => {
    const text = [
      "JKM550M-72HL4-V 535-555 Watt MONO PERC HALF CELL MODULE",
      "Electrical Characteristics   JKM550M  JKM555M",
      "Maximum Power (Pmax) 550Wp 555Wp",
      "Maximum Power Voltage (Vmp) 41,8V 42,0V",
      "Maximum Power Current (Imp) 13.16A 13.21A",
      "Open-circuit Voltage (Voc) 49.90V 50.10V",
      "Short-circuit Current (Isc) 14.01A 14.05A",
      "Module Efficiency STC (%) 21.33% 21.52%",
      "Maximum System Voltage 1,500VDC (IEC)",
      "Temperature coefficients of Voc -0.28%/°C",
      "Cell Type Monocrystalline PERC",
      "Weight 28.9 kg",
      "Dimensions 2274×1134×35mm"
    ].join("\n");
    expect(values(text, "pv_panel")).toMatchObject({
      rated_power: 550, vmp: 41.8, imp: 13.16, voc: 49.9, isc: 14.01, efficiency: 21.33,
      max_system_voltage: 1500, cell_type: "Monocrystalline", weight: 28.9
    });
  });

  test("an inverter datasheet: kW to W, an MPPT range, choices on the label's line", () => {
    const text = [
      "SUN-5K-SG03LP1-EU Hybrid Inverter",
      "Rated Output Power 5kW",
      "Max. PV Input Power 6.5 kW",
      "Max. PV Input Voltage 500V",
      "MPPT Voltage Range 150-425V",
      "Number of MPPT 2",
      "Max. Charging Current 120A",
      "Battery Voltage 48V",
      "Output Phase Single-phase",
      "Output Frequency 50/60Hz",
      "Peak Efficiency 97.6%"
    ].join("\n");
    expect(values(text, "inverter")).toMatchObject({
      rated_output_power: 5000, max_pv_input_power: 6500, max_pv_voltage: 500,
      mppt_min_voltage: 150, mppt_max_voltage: 425, mppt_count: 2, max_charge_current: 120,
      battery_voltage: 48, phase: "Single-phase", output_frequency: 50, topology: "Hybrid", efficiency: 97.6
    });
  });

  test("every value names the line it came from, and nothing is made up", () => {
    const found = extractSpecs("Open circuit voltage: 49.5 V\nSomething else 12", fieldsOf("pv_panel"));
    expect(found).toEqual([
      { key: "voc", label: "Open-circuit voltage (Voc)", value: 49.5, unit: "V", source: "Open circuit voltage: 49.5 V" }
    ]);
    expect(extractSpecs("", fieldsOf("battery"))).toEqual([]);
    // "Voc" inside a longer word does not count.
    expect(extractSpecs("Vocal range 12", fieldsOf("pv_panel"))).toEqual([]);
  });
});
