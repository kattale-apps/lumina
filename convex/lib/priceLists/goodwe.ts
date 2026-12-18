/**
 * GOODWE inverters, lithium batteries and a monitoring module from the Battery World dealer costing, December 2026 (UGX). The prices are the
 * brand's distribution price: loading the list updates them for the brand's brand managers, and they go in
 * as the company cost until a supplier gives their own. No photos came with the list.
 */
import type { PriceList } from "./sako";

export const GOODWE: PriceList = {
  "key": "goodwe",
  "brand": "GOODWE",
  "title": "GOODWE price list (Battery World, Dec 2026)",
  "source": "Battery World dealer costing, December 2026, UGX",
  "logo": "goodwe-logo.png",
  "distribution": true,
  "updatesDistribution": true,
  "matchByModel": true,
  "items": [
    {
      "categoryKey": "inverter",
      "sku": "GOODWE-GW5000-ES-C10",
      "name": "GOODWE ES Uniq hybrid inverter 5kW (GW5000-ES-C10)",
      "model": "GW5000-ES-C10",
      "specValues": {
        "rated_output_power": 5000,
        "phase": "Single-phase",
        "topology": "Hybrid",
        "battery_voltage": 48
      },
      "description": "ES Uniq hybrid inverter, 5 kW",
      "brand": "GOODWE",
      "supplier": "Battery World",
      "cost": 2900000
    },
    {
      "categoryKey": "inverter",
      "sku": "GOODWE-GW5K-EO-G20",
      "name": "GOODWE inverter 5kW (GW5K-EO-G20)",
      "model": "GW5K-EO-G20",
      "specValues": {
        "rated_output_power": 5000,
        "phase": "Single-phase"
      },
      "description": "Inverter, 5 kW",
      "brand": "GOODWE",
      "supplier": "Battery World",
      "cost": 1850000
    },
    {
      "categoryKey": "inverter",
      "sku": "GOODWE-GW8000-ES-C10",
      "name": "GOODWE ES Uniq hybrid inverter 8kW (GW8000-ES-C10)",
      "model": "GW8000-ES-C10",
      "specValues": {
        "rated_output_power": 8000,
        "phase": "Single-phase",
        "topology": "Hybrid",
        "battery_voltage": 48
      },
      "description": "ES Uniq hybrid inverter, 8 kW",
      "brand": "GOODWE",
      "supplier": "Battery World",
      "cost": 4300000
    },
    {
      "categoryKey": "inverter",
      "sku": "GOODWE-GW12000-ES-C11",
      "name": "GOODWE ES Uniq hybrid inverter 12kW (GW12000-ES-C11)",
      "model": "GW12000-ES-C11",
      "specValues": {
        "rated_output_power": 12000,
        "phase": "Single-phase",
        "topology": "Hybrid",
        "battery_voltage": 48
      },
      "description": "ES Uniq hybrid inverter, 12 kW",
      "brand": "GOODWE",
      "supplier": "Battery World",
      "cost": 5500000
    },
    {
      "categoryKey": "inverter",
      "sku": "GOODWE-ET-LV-20K",
      "name": "GOODWE ET LV hybrid inverter 20kW three-phase",
      "model": "ET LV 20kW",
      "specValues": {
        "rated_output_power": 20000,
        "phase": "Three-phase",
        "topology": "Hybrid",
        "battery_voltage": 48
      },
      "description": "ET LV hybrid inverter, 20 kW, three-phase, low-voltage battery",
      "brand": "GOODWE",
      "supplier": "Battery World",
      "cost": 8400000
    },
    {
      "categoryKey": "accessory",
      "sku": "GOODWE-EZLINK-3000",
      "name": "GOODWE Ezlink 3000 communication module",
      "model": "Ezlink 3000",
      "specValues": {
        "notes": "Ezlink 3000 communication module (WiFi/LAN monitoring)"
      },
      "description": "Ezlink 3000 communication module (WiFi/LAN monitoring)",
      "brand": "GOODWE",
      "supplier": "Battery World",
      "cost": 280000
    },
    {
      "categoryKey": "battery",
      "sku": "GOODWE-LYNX-A-G4-5.0",
      "name": "GOODWE Lynx A G4 lithium battery 5kWh 51.2V (GW5.0-BAT-LV-I-G10)",
      "model": "GW5.0-BAT-LV-I-G10",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 100,
        "usable_energy": 5.12,
        "has_bms": true
      },
      "description": "LiFePO4 low-voltage battery, 5 kWh (Lynx A G4)",
      "brand": "GOODWE",
      "supplier": "Battery World",
      "cost": 3000000
    },
    {
      "categoryKey": "battery",
      "sku": "GOODWE-LX-A5.0-10",
      "name": "GOODWE LX A5.0-10 lithium battery 5kWh 51.2V with stacking brackets",
      "model": "LX A5.0-10",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 100,
        "usable_energy": 5.12,
        "has_bms": true
      },
      "description": "LiFePO4 low-voltage battery, 5 kWh, with stacking brackets",
      "brand": "GOODWE",
      "supplier": "Battery World",
      "cost": 2700000
    }
  ],
  "images": []
};
