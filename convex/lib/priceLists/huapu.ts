/**
 * HUAPU (the VL range on SRNE Solar Uganda's 10 December 2026 distributor price list, shown with the Huapu
 * logo): portable power stations and wall-mount lithium batteries. Prices are the UGX column, the
 * distribution price.
 */
import type { PriceList } from "./sako";

export const HUAPU: PriceList = {
  "key": "huapu",
  "brand": "HUAPU",
  "title": "HUAPU price list (SRNE Solar Uganda, Dec 2026)",
  "source": "SRNE Solar Uganda distributor price list, 10 December 2026 (UGX column, the USD distributor price converted)",
  "logo": "huapu-logo.png",
  "replacesBrand": true,
  "distribution": true,
  "updatesDistribution": true,
  "matchByModel": true,
  "items": [
    {
      "categoryKey": "portable_power",
      "sku": "HUAPU-VL01S",
      "name": "HUAPU power station 500W 1kWh (VL01S)",
      "brand": "HUAPU",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "VL01S",
      "description": "Solar input MPPT 10-55 V, 300 W max. AC input 90-280 V, 45-65 Hz, 500 W max. LiFePO4 battery 1004.8 Wh (3.2 V 314 Ah). AC output 185-230 V 50 Hz, 500 W pure sine wave. USB 5 V 1 A.",
      "warrantyMonths": 60,
      "specValues": {
        "output_power": 500,
        "battery_energy": 1004.8,
        "battery_voltage": 3.2,
        "solar_input": true
      },
      "cost": 1100000
    },
    {
      "categoryKey": "portable_power",
      "sku": "HUAPU-VL02S",
      "name": "HUAPU power station 1000W 2kWh (VL02S)",
      "brand": "HUAPU",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "VL02S",
      "description": "Solar input MPPT 10-55 V, 550 W max. AC input 90-280 V, 45-65 Hz, 800 W max. LiFePO4 battery 2009.6 Wh (6.4 V 314 Ah). AC output 185-230 V 50 Hz, 1000 W pure sine wave. USB 5 V 1 A.",
      "warrantyMonths": 60,
      "specValues": {
        "output_power": 1000,
        "battery_energy": 2009.6,
        "battery_voltage": 6.4,
        "solar_input": true
      },
      "cost": 1680000
    },
    {
      "categoryKey": "battery",
      "sku": "HUAPU-VL04B",
      "name": "HUAPU lithium battery 25.6V 157Ah 4kWh (VL04B)",
      "brand": "HUAPU",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "VL04B",
      "description": "LiFePO4, 157 Ah, 4019.2 Wh. Voltage range 22.4-28 V, charge 28-29.6 V, cut-off 22.4 V. 100 A recommended charge, 200 A max charge and discharge. RS485, works with Pylon-protocol inverters.",
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 25.6,
        "capacity_ah": 157,
        "usable_energy": 4.02,
        "has_bms": true,
        "max_charge_current": 200,
        "max_discharge_current": 200
      },
      "cost": 2200000
    },
    {
      "categoryKey": "battery",
      "sku": "HUAPU-VL08B",
      "name": "HUAPU lithium battery 51.2V 157Ah 8kWh (VL08B)",
      "brand": "HUAPU",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "VL08B",
      "description": "LiFePO4, 157 Ah, 8038 Wh. Voltage range 44.8-56 V, charge 56-57.6 V, cut-off 44.8 V. 50 A recommended charge, 100 A max charge and discharge. RS485 and CAN, works with Growatt, GoodWe and Sol-Ark inverters.",
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 157,
        "usable_energy": 8.04,
        "has_bms": true,
        "max_charge_current": 100,
        "max_discharge_current": 100
      },
      "cost": 3680000
    },
    {
      "categoryKey": "battery",
      "sku": "HUAPU-VL16B",
      "name": "HUAPU lithium battery 51.2V 314Ah 16kWh (VL16B)",
      "brand": "HUAPU",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "VL16B",
      "description": "LiFePO4, 314 Ah, 16076 Wh. Voltage range 44.8-56 V, charge 56-57.6 V, cut-off 44.8 V. 100 A recommended charge, 200 A max charge and discharge. RS485 and CAN, works with Growatt, GoodWe and Sol-Ark inverters.",
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 314,
        "usable_energy": 16.08,
        "has_bms": true,
        "max_charge_current": 200,
        "max_discharge_current": 200
      },
      "cost": 6560000
    }
  ],
  "images": []
};
