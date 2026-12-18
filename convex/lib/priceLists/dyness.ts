/**
 * DYNESS hybrid inverters and lithium batteries from the Battery World dealer costing, December 2026 (UGX). The prices are the
 * brand's distribution price: loading the list updates them for the brand's brand managers, and they go in
 * as the company cost until a supplier gives their own. No photos came with the list.
 */
import type { PriceList } from "./sako";

export const DYNESS: PriceList = {
  "key": "dyness",
  "brand": "DYNESS",
  "title": "DYNESS price list (Battery World, Dec 2026)",
  "source": "Battery World dealer costing, December 2026, UGX",
  "logo": "dyness-logo.png",
  "distribution": true,
  "updatesDistribution": true,
  "matchByModel": true,
  "items": [
    {
      "categoryKey": "inverter",
      "sku": "DYNESS-D5.0K-LS",
      "name": "DYNESS hybrid inverter 5kW 48V (D5.0K-LS)",
      "model": "D5.0K-LS",
      "specValues": {
        "rated_output_power": 5000,
        "phase": "Single-phase",
        "topology": "Hybrid",
        "battery_voltage": 48
      },
      "description": "Hybrid inverter, 5 kW",
      "brand": "DYNESS",
      "supplier": "Battery World",
      "cost": 2750000
    },
    {
      "categoryKey": "inverter",
      "sku": "DYNESS-D8.0K-LS",
      "name": "DYNESS hybrid inverter 8kW 48V (D8.0K-LS)",
      "model": "D8.0K-LS",
      "specValues": {
        "rated_output_power": 8000,
        "phase": "Single-phase",
        "topology": "Hybrid",
        "battery_voltage": 48
      },
      "description": "Hybrid inverter, 8 kW",
      "brand": "DYNESS",
      "supplier": "Battery World",
      "cost": 3900000
    },
    {
      "categoryKey": "battery",
      "sku": "DYNESS-DL2.5",
      "name": "DYNESS lithium battery 2.56kWh 25.6V 100Ah (DL2.5)",
      "model": "DL2.5",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 25.6,
        "capacity_ah": 100,
        "usable_energy": 2.56,
        "has_bms": true
      },
      "description": "LiFePO4, 25.6 V, 100 Ah, 2.56 kWh",
      "brand": "DYNESS",
      "supplier": "Battery World",
      "cost": 1800000
    },
    {
      "categoryKey": "battery",
      "sku": "DYNESS-DL5.0F",
      "name": "DYNESS lithium battery 5.12kWh 51.2V 100Ah with WiFi (DL5.0F)",
      "model": "DL5.0F",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 100,
        "usable_energy": 5.12,
        "has_bms": true
      },
      "description": "LiFePO4, 51.2 V, 100 Ah, 5.12 kWh, WiFi",
      "brand": "DYNESS",
      "supplier": "Battery World",
      "cost": 2950000
    },
    {
      "categoryKey": "battery",
      "sku": "DYNESS-POWERBOX-PRO-10",
      "name": "DYNESS Powerbox Pro lithium battery 10kWh 51.2V 200Ah",
      "model": "Powerbox Pro",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 200,
        "usable_energy": 10.24,
        "has_bms": true
      },
      "description": "LiFePO4, 51.2 V, 200 Ah, 10 kWh",
      "brand": "DYNESS",
      "supplier": "Battery World",
      "cost": 5800000
    },
    {
      "categoryKey": "battery",
      "sku": "DYNESS-POWERBRICK-MAX-16",
      "name": "DYNESS PowerBrick Max lithium battery 16kWh 51.2V 314Ah",
      "model": "PowerBrick Max",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 314,
        "usable_energy": 16,
        "has_bms": true
      },
      "description": "LiFePO4, 51.2 V, 314 Ah, 16 kWh",
      "brand": "DYNESS",
      "supplier": "Battery World",
      "cost": 7500000
    }
  ],
  "images": []
};
