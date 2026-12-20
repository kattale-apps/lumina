/**
 * DEYE hybrid inverters, lithium batteries and high-voltage battery parts from the Battery World dealer costing, December 2026 (UGX). The prices are the
 * brand's distribution price: loading the list updates them for the brand's brand managers, and they go in
 * as the company cost until a supplier gives their own. Only the items on this list are valid: loading it
 * takes every other DEYE product off sale. No photos came with the list.
 */
import type { PriceList } from "./sako";

export const DEYE: PriceList = {
  "key": "deye",
  "brand": "DEYE",
  "title": "DEYE price list (Battery World, Dec 2026)",
  "source": "Battery World dealer costing, December 2026, UGX",
  "replacesBrand": true,
  "distribution": true,
  "updatesDistribution": true,
  "matchByModel": true,
  "items": [
    {
      "categoryKey": "inverter",
      "sku": "DEYE-SUN-3K-SG04LP1-24-EU",
      "name": "DEYE hybrid inverter 3kW 24V",
      "model": "SUN-3K-SG04LP1-24-EU",
      "specValues": {
        "rated_output_power": 3000,
        "phase": "Single-phase",
        "topology": "Hybrid",
        "battery_voltage": 24
      },
      "description": "Hybrid inverter, 3 kW, single-phase, 24 V battery",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 2700000
    },
    {
      "categoryKey": "inverter",
      "sku": "DEYE-SUN-3K-SG04LP1-EU-48V",
      "name": "DEYE hybrid inverter 3kW 48V",
      "model": "SUN-3K-SG04LP1-EU",
      "specValues": {
        "rated_output_power": 3000,
        "phase": "Single-phase",
        "topology": "Hybrid",
        "battery_voltage": 48
      },
      "description": "Hybrid inverter, 3 kW, single-phase, 48 V battery (listed by the dealer as SUN-3K-SG04LP1-24-EU 48v)",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 2400000
    },
    {
      "categoryKey": "inverter",
      "sku": "DEYE-SUN-5K-SG06LP1-EU-CM2",
      "name": "DEYE hybrid inverter 5kW 48V",
      "model": "SUN-5K-SG06LP1-EU-CM2",
      "specValues": {
        "rated_output_power": 5000,
        "phase": "Single-phase",
        "topology": "Hybrid",
        "battery_voltage": 48
      },
      "description": "Hybrid inverter, 5 kW, single-phase, low-voltage (48 V) battery",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 2800000
    },
    {
      "categoryKey": "inverter",
      "sku": "DEYE-SUN-8K-SG06LP1-EU-CM3",
      "name": "DEYE hybrid inverter 8kW 48V",
      "model": "SUN-8K-SG06LP1-EU-CM3",
      "specValues": {
        "rated_output_power": 8000,
        "phase": "Single-phase",
        "topology": "Hybrid",
        "battery_voltage": 48
      },
      "description": "Hybrid inverter, 8 kW, single-phase, low-voltage (48 V) battery",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 4400000
    },
    {
      "categoryKey": "inverter",
      "sku": "DEYE-SUN-10K-SG02LP1-EU-AM3",
      "name": "DEYE hybrid inverter 10kW 48V",
      "model": "SUN-10K-SG02LP1-EU-AM3",
      "specValues": {
        "rated_output_power": 10000,
        "phase": "Single-phase",
        "topology": "Hybrid",
        "battery_voltage": 48
      },
      "description": "Hybrid inverter, 10 kW, single-phase, low-voltage (48 V) battery",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 5650000
    },
    {
      "categoryKey": "inverter",
      "sku": "DEYE-SUN-12K-SG02LP1-EU-AM3",
      "name": "DEYE hybrid inverter 12kW 48V",
      "model": "SUN-12K-SG02LP1-EU-AM3",
      "specValues": {
        "rated_output_power": 12000,
        "phase": "Single-phase",
        "topology": "Hybrid",
        "battery_voltage": 48
      },
      "description": "Hybrid inverter, 12 kW, single-phase, low-voltage (48 V) battery",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 6550000
    },
    {
      "categoryKey": "inverter",
      "sku": "DEYE-SUN-16K-SG01LP1-EU-AM3-P-1PH",
      "name": "DEYE hybrid inverter 16kW 48V single-phase",
      "model": "SUN-16K-SG01LP1-EU-AM3-P",
      "specValues": {
        "rated_output_power": 16000,
        "phase": "Single-phase",
        "topology": "Hybrid",
        "battery_voltage": 48
      },
      "description": "Hybrid inverter, 16 kW, single-phase, low-voltage (48 V) battery",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 7800000
    },
    {
      "categoryKey": "inverter",
      "sku": "DEYE-SUN-16K-SG01LP1-EU-AM3-P-3PH",
      "name": "DEYE hybrid inverter 16kW 48V three-phase",
      "model": "SUN-16K-SG01LP1-EU-AM3-P (3Ph)",
      "specValues": {
        "rated_output_power": 16000,
        "phase": "Three-phase",
        "topology": "Hybrid",
        "battery_voltage": 48
      },
      "description": "Hybrid inverter, 16 kW, three-phase, low-voltage (48 V) battery (dealer lists it as SUN-16k-SG01LP1-EU-AM3-P 3Ph)",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 8100000
    },
    {
      "categoryKey": "inverter",
      "sku": "DEYE-SUN-20K-SG01HP3-EU-AM2",
      "name": "DEYE hybrid inverter 20kW three-phase high-voltage",
      "model": "SUN-20K-SG01HP3-EU-AM2",
      "specValues": {
        "rated_output_power": 20000,
        "phase": "Three-phase",
        "topology": "Hybrid"
      },
      "description": "Hybrid inverter, 20 kW, three-phase, high-voltage battery",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 7700000
    },
    {
      "categoryKey": "inverter",
      "sku": "DEYE-SUN-20K-SG01LP3-EU-AM2",
      "name": "DEYE hybrid inverter 20kW 48V three-phase",
      "model": "SUN-20K-SG01LP3-EU-AM2",
      "specValues": {
        "rated_output_power": 20000,
        "phase": "Three-phase",
        "topology": "Hybrid",
        "battery_voltage": 48
      },
      "description": "Hybrid inverter, 20 kW, three-phase, low-voltage (48 V) battery",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 11300000
    },
    {
      "categoryKey": "inverter",
      "sku": "DEYE-SUN-30K-SG02HP3-EU-AM3",
      "name": "DEYE hybrid inverter 30kW three-phase high-voltage",
      "model": "SUN-30K-SG02HP3-EU-AM3",
      "specValues": {
        "rated_output_power": 30000,
        "phase": "Three-phase",
        "topology": "Hybrid"
      },
      "description": "Hybrid inverter, 30 kW, three-phase, high-voltage battery",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 12000000
    },
    {
      "categoryKey": "battery",
      "sku": "DEYE-SE-G5.1",
      "name": "DEYE lithium battery 5.12kWh 51.2V 100Ah (SE-G5.1, white)",
      "model": "SE-G5.1",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 100,
        "usable_energy": 5.12,
        "has_bms": true
      },
      "description": "LiFePO4, 51.2 V, 100 Ah, 5.12 kWh, white",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 2950000
    },
    {
      "categoryKey": "battery",
      "sku": "DEYE-SE-G10.2",
      "name": "DEYE lithium battery 10.2kWh 51.2V 200Ah (SE-G10.2, white)",
      "model": "SE-G10.2",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 200,
        "usable_energy": 10.24,
        "has_bms": true
      },
      "description": "LiFePO4, 51.2 V, 200 Ah, 10.2 kWh, white",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 5450000
    },
    {
      "categoryKey": "battery",
      "sku": "DEYE-SE-F16-C",
      "name": "DEYE wall-mount lithium battery 16kWh 51.2V 314Ah (SE-F16-C)",
      "model": "SE-F16-C",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 314,
        "usable_energy": 16,
        "has_bms": true
      },
      "description": "LiFePO4, 51.2 V, 314 Ah, 16 kWh, wall mount",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 7300000
    },
    {
      "categoryKey": "battery",
      "sku": "DEYE-BOS-G-PRO-5.1",
      "name": "DEYE BOS-G PRO high-voltage battery module 5.1kWh",
      "model": "BOS-G PRO 5.1kWh HV",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 100,
        "usable_energy": 5.12,
        "has_bms": true
      },
      "description": "LiFePO4 high-voltage stack module, 5.1 kWh; needs the BOS-G PDU and rack",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 3300000
    },
    {
      "categoryKey": "accessory",
      "sku": "DEYE-BOS-G-RACK-13U",
      "name": "DEYE BOS-G 13-floor 3U rack (high-voltage)",
      "model": "13 floor 3U Rack HV",
      "specValues": {
        "notes": "Rack for BOS-G PRO high-voltage battery modules, 13 floors, 3U"
      },
      "description": "Rack for BOS-G PRO high-voltage battery modules, 13 floors, 3U",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 1300000
    },
    {
      "categoryKey": "accessory",
      "sku": "DEYE-BOS-G-PDU-12",
      "name": "DEYE BOS-G PDU (up to 12 batteries)",
      "model": "BOS-G PDU",
      "specValues": {
        "notes": "Power distribution unit for a BOS-G PRO high-voltage battery stack of up to 12 modules"
      },
      "description": "Power distribution unit for a BOS-G PRO high-voltage battery stack of up to 12 modules",
      "brand": "DEYE",
      "supplier": "Battery World",
      "cost": 3250000
    }
  ],
  "images": []
};
