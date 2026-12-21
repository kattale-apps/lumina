import { describe, expect, test } from "vitest";
import { awgInText, awgToMm2, cableLine, soldByMetre, voltageLine } from "./productLines";

describe("voltage on every item where it is known", () => {
  test("panel: Vmp and Voc", () => {
    expect(voltageLine({ categoryKey: "pv_panel", specValues: { vmp: 41.8, voc: 49.9, max_system_voltage: 1500 } })).toBe("Vmp 41.8 V · Voc 49.9 V");
    expect(voltageLine({ categoryKey: "pv_panel", specValues: { max_system_voltage: 1500 } })).toBe("System up to 1500 V");
    expect(voltageLine({ categoryKey: "pv_panel", name: "550W mono panel" })).toBeNull();
  });
  test("battery, inverter, controller, protection, charger", () => {
    expect(voltageLine({ categoryKey: "battery", specValues: { nominal_voltage: 51.2 } })).toBe("51.2 V");
    expect(voltageLine({ categoryKey: "battery", name: "Lithium 12V 100Ah" })).toBe("12 V");
    expect(voltageLine({ categoryKey: "inverter", specValues: { battery_voltage: 48, output_voltage: 230, max_pv_voltage: 500 } })).toBe("Battery 48 V · Output 230 V AC · Solar input up to 500 V");
    expect(voltageLine({ categoryKey: "charge_controller", specValues: { battery_voltage: 24, max_pv_voltage: 100 } })).toBe("Battery 24 V · Solar input up to 100 V");
    expect(voltageLine({ categoryKey: "protection", specValues: { rated_voltage: 1000, current_type: "DC" } })).toBe("Rated 1000 V DC");
    expect(voltageLine({ categoryKey: "battery_charger", specValues: { output_voltage: 14.6 } })).toBe("Output 14.6 V");
  });
  test("a category an administrator added: its own voltage fields", () => {
    expect(voltageLine({ categoryKey: "fans", specValues: { supply: 12 } }, [{ key: "supply", label: "Supply", unit: "V" }])).toBe("Supply 12 V");
  });
});

describe("cables in mm²", () => {
  test("AWG to mm²", () => {
    expect(awgToMm2(6)).toBe(13.3);
    expect(awgToMm2(10)).toBe(5.26);
    expect(awgToMm2(4)).toBe(21.2);
    expect(awgToMm2(-1)).toBe(67.4); // 2/0
    expect(awgInText("Battery lead 4 AWG, red")).toBe(4);
    expect(awgInText("Silicone wire 10# red")).toBe(10);
    expect(awgInText("2/0 AWG welding cable")).toBe(-1);
  });
  test("size line, from the AWG when only that is known; a lead's length", () => {
    expect(cableLine({ categoryKey: "cable", specValues: { awg: 6, conductor_size: 13.3, length: 1.2 } })).toBe("13.3 mm² (6 AWG) · 1.2 m long");
    expect(cableLine({ categoryKey: "cable", specValues: { awg: 6, length: 0.2 } })).toBe("13.3 mm² (6 AWG) · 20 cm long");
    expect(cableLine({ categoryKey: "cable", name: "Silicone wire 8 AWG (per metre)", specValues: { length: 1 } })).toBe("8.37 mm² (8 AWG)");
    expect(cableLine({ categoryKey: "cable", specValues: { conductor_size: 4, length: 1 } })).toBe("4 mm²");
    expect(cableLine({ categoryKey: "battery", specValues: { awg: 6 } })).toBeNull();
  });
  test("sold by the metre", () => {
    expect(soldByMetre({ categoryKey: "cable", specValues: { length: 1 } })).toBe(true);
    expect(soldByMetre({ categoryKey: "cable", specValues: { length: 1.2 } })).toBe(false);
    expect(soldByMetre({ categoryKey: "cable", name: "Cable 2.5 mm² (per metre)" })).toBe(true);
    expect(soldByMetre({ categoryKey: "inverter", specValues: { length: 1 } })).toBe(false);
  });
});
