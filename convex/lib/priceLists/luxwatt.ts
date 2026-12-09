/**
 * LUXWATT products (GenixGreen's second brand) from the same Uganda quotation (28 Aug 2026), as
 * bundled price-list data for convex/priceLists.ts. USD costs converted to UGX at 4,090 per dollar,
 * tax exclusive. Photos live in public/price-lists/luxwatt/.
 */
import type { PriceList } from "./sako";

export const LUXWATT: PriceList = {
  "key": "luxwatt",
  "brand": "LUXWATT",
  "title": "Luxwatt price list (GenixGreen Uganda quotation)",
  "source": "GenixGreen quotation for Uganda, 28 Aug 2026 (USD × 4,090, tax exclusive)",
  "logo": "luxwatt-logo.png",
  "items": [
    {
      "categoryKey": "portable_power",
      "sku": "LW-JLS-SH1000",
      "name": "Portable power station 300W 1kWh (JLS-SH1000)",
      "model": "JLS-SH1000",
      "brand": "LUXWATT",
      "supplier": "Shenzhen GenixGreen Technology (Uganda quotation)",
      "specValues": {
        "output_power": 300,
        "battery_energy": 1000,
        "solar_input": true
      },
      "description": "AC output: 300 W (600 W peak) 220 V 50 Hz, Battery: 1 kWh LiFePO4, Solar charging: 12-60 V up to 200 W, USB: 2 × QC3.0 + Type-C PD 18 W, Cycle life: >2000 cycles at 80% DOD, Size: 310 × 142 × 219 mm, Weight: 10 kg",
      "cost": 1063400,
      "warrantyMonths": 36
    },
    {
      "categoryKey": "portable_power",
      "sku": "LW-LV-ONE10L25",
      "name": "All-in-one power unit 2.5kW 2.56kWh (LV-ONE10L25)",
      "model": "LV-ONE10L25",
      "brand": "LUXWATT",
      "supplier": "Shenzhen GenixGreen Technology (Uganda quotation)",
      "specValues": {
        "output_power": 2500,
        "battery_energy": 2560
      },
      "description": "Inverter: 2.5 kW, Battery: 2.56 kWh, Type: Low-voltage all in one portable",
      "cost": 3067500
    },
    {
      "categoryKey": "battery",
      "sku": "LW-BOX40S-B",
      "name": "Lithium battery 25.6V 100Ah 2.56kWh (BOX40S-B)",
      "model": "BOX40S-B",
      "brand": "LUXWATT",
      "supplier": "Shenzhen GenixGreen Technology (Uganda quotation)",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 25.6,
        "capacity_ah": 100,
        "has_bms": true,
        "usable_energy": 2.56
      },
      "description": "Nominal energy: 2.56 kWh, Nominal voltage: 25.6 V, Capacity: 100 Ah, Cell type: LiFePO4, Type: Rack-style home battery with on/off switch",
      "cost": 2249500
    },
    {
      "categoryKey": "inverter",
      "sku": "LW-L-HOLLE-3K6-1PNN",
      "name": "Hybrid inverter 3.6kW single-phase (L-HOLLE-3K6-1PNN)",
      "model": "L-HOLLE-3K6-1PNN",
      "brand": "LUXWATT",
      "supplier": "Shenzhen GenixGreen Technology (Uganda quotation)",
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 3600,
        "rated_output_apparent": 3600,
        "phase": "Single-phase",
        "output_voltage": 230
      },
      "description": "Rated output: 3.6 kW, Type: Hybrid, Phase: Single-phase",
      "cost": 1349700
    },
    {
      "categoryKey": "inverter",
      "sku": "LW-L-HOMLE-05K-1PTW",
      "name": "Hybrid inverter 5kW single-phase (L-HOMLE-05K-1PTW)",
      "model": "L-HOMLE-05K-1PTW",
      "brand": "LUXWATT",
      "supplier": "Shenzhen GenixGreen Technology (Uganda quotation)",
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 5000,
        "rated_output_apparent": 5000,
        "phase": "Single-phase",
        "output_voltage": 230
      },
      "description": "Rated output: 5 kW, Type: Hybrid, Phase: Single-phase",
      "cost": 2658500
    }
  ],
  "images": [
    {
      "sku": "LW-JLS-SH1000",
      "file": "lw-jls-sh1000.jpg"
    },
    {
      "sku": "LW-BOX40S-B",
      "file": "lw-box40s.jpg"
    }
  ]
};
