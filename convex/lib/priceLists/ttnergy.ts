/**
 * TTNergy inverters, lithium batteries and TTN voltage regulators from the supplier's Uganda price
 * lists (Dec 2026), as bundled price-list data for convex/priceLists.ts. Prices were already in UGX.
 * Specs are read from the rating labels in the lists. Photos live in public/price-lists/ttnergy/.
 */
import type { PriceList } from "./sako";

export const TTNERGY: PriceList = {
  "key": "ttnergy",
  "brand": "TTNergy",
  "title": "TTNergy price list",
  "source": "TTNergy price lists (inverters, lithium batteries, voltage regulators), UGX",
  "logo": "ttnergy-logo.png",
  "items": [
    {
      "categoryKey": "inverter",
      "sku": "TT-GAS-1K",
      "name": "Solar inverter 1000VA/1000W 12V (GAS 1.0KW)",
      "model": "GAS 1.0KW",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 380000,
      "specValues": {
        "topology": "Off-grid",
        "rated_output_power": 1000,
        "rated_output_apparent": 1000,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 12,
        "max_pv_input_power": 600,
        "max_pv_voltage": 150,
        "mppt_min_voltage": 20,
        "mppt_max_voltage": 150,
        "max_charge_current": 40
      },
      "description": "Rated power: 1000VA / 1000W, Battery: 12 V (10.5-16 V), Output: 230 V AC, Solar: 600 W max / 150 V max, MPPT range: 20-150 V, Max solar charging current: 40 A, Max AC charging current: 40 A"
    },
    {
      "categoryKey": "inverter",
      "sku": "TT-GAS-1K5",
      "name": "Solar inverter 1500VA/1500W 24V (GAS 1.5KW)",
      "model": "GAS 1.5KW",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 480000,
      "specValues": {
        "topology": "Off-grid",
        "rated_output_power": 1500,
        "rated_output_apparent": 1500,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 24,
        "max_pv_input_power": 1200,
        "max_pv_voltage": 150,
        "mppt_min_voltage": 30,
        "mppt_max_voltage": 150,
        "max_charge_current": 40
      },
      "description": "Rated power: 1500VA / 1500W, Battery: 24 V (21-32 V), Output: 230 V AC, Solar: 1200 W max / 150 V max, MPPT range: 30-150 V, Max solar charging current: 40 A, Max AC charging current: 40 A"
    },
    {
      "categoryKey": "inverter",
      "sku": "TT-PV800-12",
      "name": "Solar inverter 1200VA/1200W 12V (PV800-12 S1.2)",
      "model": "PV800-12 S1.2",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 450000,
      "specValues": {
        "topology": "Off-grid",
        "rated_output_power": 1200,
        "rated_output_apparent": 1200,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 12,
        "max_pv_input_power": 800,
        "max_pv_voltage": 115,
        "mppt_min_voltage": 17,
        "mppt_max_voltage": 115,
        "max_charge_current": 50,
        "max_pv_current": 18
      },
      "description": "Rated power: 1200VA / 1200W, Battery: 12 V (10-15 V), Output: 230 V ±5%, AC input: 90-280 V, Solar: 800 W max / 115 V open circuit, MPPT range: 17-115 V, Max PV current: 18 A, Max charge current: 50 A, Rating: IP21"
    },
    {
      "categoryKey": "inverter",
      "sku": "TT-PV5000-24",
      "name": "Hybrid inverter 3600VA/3600W 24V (PV5000-24 S3.6D)",
      "model": "PV5000-24 S3.6D",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 800000,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 3600,
        "rated_output_apparent": 3600,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 24,
        "max_pv_input_power": 5000,
        "max_pv_voltage": 500,
        "mppt_min_voltage": 40,
        "mppt_max_voltage": 450,
        "max_charge_current": 100,
        "max_pv_current": 18
      },
      "description": "Rated power: 3600VA / 3600W, Battery: 24 V (20-30 V), Output: 230 V ±5%, AC input: 90-280 V, Solar: 5000 W max / 500 V open circuit, MPPT range: 40-450 V, Max PV current: 18 A, Max charge current: 100 A, Rating: IP21"
    },
    {
      "categoryKey": "inverter",
      "sku": "TT-PV9000-48",
      "name": "Hybrid inverter 6000VA/6000W 48V (PV9000-48 S6.0)",
      "model": "PV9000-48 S6.0",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 1050000,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 6000,
        "rated_output_apparent": 6000,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 48,
        "max_pv_input_power": 9000,
        "max_pv_voltage": 500,
        "mppt_min_voltage": 60,
        "mppt_max_voltage": 450,
        "max_charge_current": 120,
        "max_pv_current": 27
      },
      "description": "Rated power: 6000VA / 6000W, Battery: 48 V (40-60 V), Output: 230 V, AC input: 90-280 V, Solar: 9000 W max / 500 V open circuit, MPPT range: 60-450 V, Max PV current: 27 A, Max charge current: 120 A, Rating: IP21"
    },
    {
      "categoryKey": "inverter",
      "sku": "TT-TEX2K-LITE",
      "name": "Hybrid inverter 2000VA/1600W 12V (TEX2K LITE)",
      "model": "TEX2K LITE",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 550000,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 1600,
        "rated_output_apparent": 2000,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 12,
        "max_pv_input_power": 2000,
        "max_pv_voltage": 500,
        "mppt_min_voltage": 30,
        "mppt_max_voltage": 500,
        "max_charge_current": 100
      },
      "description": "Capacity: 2000VA / 1600W, Battery: 12 V DC (150 A), Output: 230 V AC, AC charger: 60 A, Solar: 2000 W max / 500 V max, Solar voltage range: 30-500 V (best 300-400 V), Max charging current: 100 A, Rating: IP21"
    },
    {
      "categoryKey": "inverter",
      "sku": "TT-TEX3K2-LITE",
      "name": "Hybrid inverter 3200VA/3200W 24V (TEX3.2K LITE)",
      "model": "TEX3.2K LITE",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 750000,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 3200,
        "rated_output_apparent": 3200,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 24,
        "max_pv_input_power": 3000,
        "max_pv_voltage": 500,
        "mppt_min_voltage": 30,
        "mppt_max_voltage": 500,
        "max_charge_current": 100
      },
      "description": "Capacity: 3200VA / 3200W, Battery: 24 V DC (138.9 A), Output: 230 V AC, AC charger: 60 A, Solar: 3000 W max / 500 V max, Solar voltage range: 30-500 V (best 300-400 V), Max charging current: 100 A, Rating: IP21"
    },
    {
      "categoryKey": "inverter",
      "sku": "TT-TEX4K2-LITE",
      "name": "Hybrid inverter 4000VA/4000W 24V (TEX4.2K LITE)",
      "model": "TEX4.2K LITE",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 900000,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 4000,
        "rated_output_apparent": 4000,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 24,
        "max_pv_input_power": 5000,
        "max_pv_voltage": 500,
        "mppt_min_voltage": 60,
        "mppt_max_voltage": 500,
        "max_charge_current": 120
      },
      "description": "Capacity: 4000VA / 4000W, Battery: 24 V DC (165 A), Output: 230 V AC, AC charger: 100 A, Solar: 5000 W max / 500 V max, Solar voltage range: 60-500 V (best 300-400 V), Max charging current: 120 A, Two load outputs: Yes (second load cuts off at 22 V), Rating: IP21"
    },
    {
      "categoryKey": "inverter",
      "sku": "TT-TEX6K2-GN",
      "name": "Hybrid inverter 6200VA/6200W 48V (TEX6.2KGN)",
      "model": "TEX6.2KGN",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 1150000,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 6200,
        "rated_output_apparent": 6200,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 48,
        "max_pv_input_power": 8500,
        "max_pv_voltage": 500,
        "mppt_min_voltage": 60,
        "mppt_max_voltage": 500,
        "max_charge_current": 120,
        "max_pv_current": 27
      },
      "description": "Capacity: 6200VA / 6200W, Battery: 48 V (42-64 V), Max battery discharge current: 143 A, Output: 230 V AC, AC charger: 100 A, Solar: 8500 W max / 500 V max, Solar voltage range: 60-500 V (full load 360-430 V), Max solar current: 27 A, Max charging current: 120 A, Two load outputs: Yes (second load cuts off at 44 V), Rating: IP21"
    },
    {
      "categoryKey": "inverter",
      "sku": "TT-MPS-3500H",
      "name": "Hybrid inverter 3500VA/3500W 24V (MPS-3500H)",
      "model": "MPS-3500H",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 1250000,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 3500,
        "rated_output_apparent": 3500,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 24,
        "max_pv_input_power": 5000,
        "max_pv_voltage": 500,
        "mppt_min_voltage": 120,
        "mppt_max_voltage": 450,
        "max_charge_current": 110
      },
      "description": "Rated power: 3500VA / 3500W, Battery: 24 V DC (162 A), Output: 230 V AC, AC charger: 80 A max (30 A default), Solar: 5000 W max / 500 V open circuit, MPPT range: 120-450 V, Max charging current: 110 A, Rating: IP21"
    },
    {
      "categoryKey": "inverter",
      "sku": "TT-MPS-5500H",
      "name": "Hybrid inverter 5500VA/5500W 48V (MPS-5500H)",
      "model": "MPS-5500H",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 1550000,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 5500,
        "rated_output_apparent": 5500,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 48,
        "max_pv_input_power": 6000,
        "max_pv_voltage": 500,
        "mppt_min_voltage": 120,
        "mppt_max_voltage": 450,
        "max_charge_current": 110
      },
      "description": "Rated power: 5500VA / 5500W, Battery: 48 V DC (127 A), Output: 230 V AC, AC charger: 80 A max (30 A default), Solar: 6000 W max / 500 V open circuit, MPPT range: 120-450 V, Max charging current: 110 A, Rating: IP21"
    },
    {
      "categoryKey": "inverter",
      "sku": "TT-MAX11KBN",
      "name": "Hybrid inverter 11000VA/11000W 48V (MAX11KBN)",
      "model": "MAX11KBN",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 2000000,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 11000,
        "rated_output_apparent": 11000,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 48,
        "max_pv_input_power": 15000,
        "max_pv_voltage": 500,
        "mppt_min_voltage": 90,
        "mppt_max_voltage": 500,
        "max_charge_current": 150,
        "max_pv_current": 27,
        "mppt_count": 2
      },
      "description": "Capacity: 11000VA / 11000W, Battery: 48 V (42-64 V), Max battery discharge current: 228 A, Output: 230 V AC, AC charger: 150 A, Solar: 2 × 7500 W / 500 V max, Solar voltage range: 90-500 V (full load 360-430 V), Max solar current: 27 A per input, Max charging current: 150 A, Two load outputs: Yes (second load cuts off at 44 V), Rating: IP21"
    },
    {
      "categoryKey": "battery",
      "sku": "TT-LFP-12V100",
      "name": "Lithium battery 12.8V 100Ah 1.28kWh",
      "model": "12.8V100Ah",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 500000,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 12.8,
        "capacity_ah": 100,
        "usable_energy": 1.28,
        "has_bms": true
      },
      "description": "Nominal energy: 1280 Wh, Nominal voltage: 12.8 V, Capacity: 100 Ah, Cell type: LiFePO4, Style: Box battery with carry strap"
    },
    {
      "categoryKey": "battery",
      "sku": "TT-LFP-12V200",
      "name": "Lithium battery 12.8V 200Ah 2.56kWh",
      "model": "12.8V200Ah",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 1050000,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 12.8,
        "capacity_ah": 200,
        "usable_energy": 2.56,
        "has_bms": true
      },
      "description": "Nominal energy: 2560 Wh, Nominal voltage: 12.8 V, Capacity: 200 Ah, Cell type: LiFePO4, Style: Box battery"
    },
    {
      "categoryKey": "battery",
      "sku": "TT-LFP-12V300",
      "name": "Lithium battery 12.8V 300Ah 3.84kWh",
      "model": "12.8V300Ah",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 1300000,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 12.8,
        "capacity_ah": 300,
        "usable_energy": 3.84,
        "has_bms": true
      },
      "description": "Nominal energy: 3840 Wh, Nominal voltage: 12.8 V, Capacity: 300 Ah, Cell type: LiFePO4, Style: Box battery"
    },
    {
      "categoryKey": "battery",
      "sku": "TT-LFP-24V100",
      "name": "Lithium battery 25.6V 100Ah 2.56kWh (box)",
      "model": "25.6V100Ah",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 1050000,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 25.6,
        "capacity_ah": 100,
        "usable_energy": 2.56,
        "has_bms": true
      },
      "description": "Nominal energy: 2560 Wh, Nominal voltage: 25.6 V, Capacity: 100 Ah, Cell type: LiFePO4, Style: Box battery"
    },
    {
      "categoryKey": "battery",
      "sku": "TT-LFP-24V100-WALL",
      "name": "Lithium battery 25.6V 100Ah 2.56kWh (wall-mounted)",
      "model": "24-100",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 1500000,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 25.6,
        "capacity_ah": 100,
        "usable_energy": 2.56,
        "has_bms": true,
        "max_discharge_current": 100
      },
      "description": "Nominal energy: 2.56 kWh, Nominal voltage: 25.6 V, Voltage range: 20-29.2 V, Capacity: 100 Ah, Cell type: LiFePO4, Nominal current: 100 A, Efficiency: >97%, Display: LCD, Rating: IP20 indoor, Mounting: Wall-mounted"
    },
    {
      "categoryKey": "battery",
      "sku": "TT-BLADE-24V150",
      "name": "Lithium battery 25.6V 150Ah 3.84kWh (BLADE)",
      "model": "BLADE25.6V150Ah",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 1700000,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 25.6,
        "capacity_ah": 150,
        "usable_energy": 3.84,
        "has_bms": true,
        "max_discharge_current": 150,
        "max_charge_current": 150,
        "recommended_dod": 80,
        "cycle_life": 6000,
        "weight": 43
      },
      "description": "Nominal energy: 3.84 kWh, Nominal voltage: 25.6 V, Voltage range: 22-29.2 V, Capacity: 150 Ah, Cell type: LiFePO4, Max charge/discharge current: 150 A, Cycle life: 6000 cycles at 80% DOD, Size: 1140 × 415 × 113.5 mm, Weight: 43 kg, App: Bluetooth (Xiaoxiang)"
    },
    {
      "categoryKey": "battery",
      "sku": "TT-BLADE-48V150",
      "name": "Lithium battery 51.2V 150Ah 7.68kWh (BLADE)",
      "model": "BLADE51.2V150Ah",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 3300000,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 150,
        "usable_energy": 7.68,
        "has_bms": true,
        "max_discharge_current": 150,
        "max_charge_current": 150,
        "recommended_dod": 80,
        "cycle_life": 6000,
        "weight": 70
      },
      "description": "Nominal energy: 7.68 kWh, Nominal voltage: 51.2 V, Voltage range: 44-58.4 V, Capacity: 150 Ah, Cell type: LiFePO4, Max charge/discharge current: 150 A, Cycle life: 6000 cycles at 80% DOD, Size: 1140 × 505 × 113.5 mm, Weight: 70 kg, App: Bluetooth (Xiaoxiang)"
    },
    {
      "categoryKey": "battery",
      "sku": "TT-BLADE-48V300",
      "name": "Lithium battery 51.2V 300Ah 15.36kWh (BLADE)",
      "model": "BLADE51.2V300Ah",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 5800000,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 300,
        "usable_energy": 15.36,
        "has_bms": true,
        "max_discharge_current": 200,
        "max_charge_current": 200,
        "recommended_dod": 80,
        "cycle_life": 6000,
        "weight": 126.5
      },
      "description": "Nominal energy: 15.36 kWh, Nominal voltage: 51.2 V, Voltage range: 44-58.4 V, Capacity: 300 Ah, Cell type: LiFePO4, Max charge/discharge current: 200 A, Cycle life: 6000 cycles at 80% DOD, Size: 1140 × 795 × 113.5 mm, Weight: 126.5 kg, App: Bluetooth (Xiaoxiang)"
    },
    {
      "categoryKey": "battery",
      "sku": "TT-51100-B",
      "name": "Lithium battery 51.2V 100Ah 5.12kWh (TT51100-B)",
      "model": "TT51100-B",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 2700000,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 100,
        "usable_energy": 5.12,
        "has_bms": true,
        "max_discharge_current": 100,
        "max_charge_current": 50
      },
      "description": "Nominal energy: 5.12 kWh, Nominal voltage: 51.2 V, Working voltage: 43.2-58.4 V, Capacity: 100 Ah, Cell type: LiFePO4, Charging current: 50 A (0.5C), Discharging current: 100 A (1C), Mounting: Wall-mounted"
    },
    {
      "categoryKey": "battery",
      "sku": "TT-51200-02",
      "name": "Lithium battery 51.2V 200Ah 10.24kWh (TR51200-02)",
      "model": "TR51200-02",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 4700000,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 200,
        "usable_energy": 10.24,
        "has_bms": true,
        "max_discharge_current": 200,
        "max_charge_current": 100
      },
      "description": "Nominal energy: 10.24 kWh, Nominal voltage: 51.2 V, Working voltage: 43.2-58.4 V, Capacity: 200 Ah (16S2P), Cell type: LiFePO4, Charging current: 100 A (0.5C), Discharging current: 200 A (1C), Mounting: Wall-mounted"
    },
    {
      "categoryKey": "battery",
      "sku": "TT-WYLD48V314",
      "name": "Lithium battery 48V 314Ah 15.07kWh (WYLD48V314Ah)",
      "model": "WYLD48V314Ah",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 5800000,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 48,
        "capacity_ah": 314,
        "usable_energy": 15.072,
        "has_bms": true,
        "max_discharge_current": 200,
        "max_charge_current": 150
      },
      "description": "Nominal energy: 15.072 kWh, Nominal voltage: 48 V, Charge/discharge cut-off: 54 V / 40.5 V, Capacity: 314 Ah, Cell type: LiFePO4, Max charging current: 150 A, Max discharging current: 200 A, Mounting: Wall-mounted, App: Wi-Fi and Bluetooth"
    },
    {
      "categoryKey": "battery",
      "sku": "TT-TLA-512300",
      "name": "Lithium battery 51.2V 300Ah 15.36kWh (TLA-512300)",
      "model": "TLA-512300130",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 5800000,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 300,
        "usable_energy": 15.36,
        "has_bms": true,
        "max_discharge_current": 100,
        "max_charge_current": 100
      },
      "description": "Nominal energy: 15.36 kWh, Nominal voltage: 51.2 V, Working voltage: 43.2-57.6 V, Capacity: 300 Ah, Cell type: LiFePO4, Charging current: 100 A, Discharging current: 100 A"
    },
    {
      "categoryKey": "protection",
      "sku": "TT-SVR-1000",
      "name": "Voltage regulator (stabiliser) 1000VA",
      "model": "PC-SVR1000VA",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 135000,
      "specValues": {
        "device_type": "Voltage protector",
        "current_type": "AC"
      },
      "description": "Type: Automatic voltage regulator (stabiliser), Capacity: 1000 VA, Output: 230 V AC, Display: Digital input/output voltage, Plug: UK 3-pin"
    },
    {
      "categoryKey": "protection",
      "sku": "TT-SVR-1500",
      "name": "Voltage regulator (stabiliser) 1500VA",
      "model": "PC-SVR1500VA",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 150000,
      "specValues": {
        "device_type": "Voltage protector",
        "current_type": "AC"
      },
      "description": "Type: Automatic voltage regulator (stabiliser), Capacity: 1500 VA, Output: 230 V AC, Display: Digital input/output voltage, Plug: UK 3-pin"
    },
    {
      "categoryKey": "protection",
      "sku": "TT-SVR-2000",
      "name": "Voltage regulator (stabiliser) 2000VA",
      "model": "PC-SVR2000VA",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 170000,
      "specValues": {
        "device_type": "Voltage protector",
        "current_type": "AC"
      },
      "description": "Type: Automatic voltage regulator (stabiliser), Capacity: 2000 VA, Output: 230 V AC, Display: Digital input/output voltage, Plug: UK 3-pin"
    },
    {
      "categoryKey": "protection",
      "sku": "TT-SVR-3000",
      "name": "Voltage regulator (stabiliser) 3000VA",
      "model": "PC-SVR3000VA",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 250000,
      "specValues": {
        "device_type": "Voltage protector",
        "current_type": "AC"
      },
      "description": "Type: Automatic voltage regulator (stabiliser), Capacity: 3000 VA, Output: 230 V AC, Display: Digital input/output voltage, Plug: UK 3-pin"
    },
    {
      "categoryKey": "protection",
      "sku": "TT-SVR-5000",
      "name": "Voltage regulator (stabiliser) 5000VA",
      "model": "PC-SVR5000VA",
      "brand": "TTNergy",
      "supplier": "TTNergy (Uganda price list)",
      "cost": 360000,
      "specValues": {
        "device_type": "Voltage protector",
        "current_type": "AC"
      },
      "description": "Type: Automatic voltage regulator (stabiliser), Capacity: 5000 VA, Output: 230 V AC, Display: Digital input/output voltage, Plug: UK 3-pin"
    }
  ],
  "images": [
    {
      "sku": "TT-GAS-1K",
      "file": "tt-gas.jpg"
    },
    {
      "sku": "TT-GAS-1K",
      "file": "tt-gas-1k-label.jpg"
    },
    {
      "sku": "TT-GAS-1K5",
      "file": "tt-gas.jpg"
    },
    {
      "sku": "TT-GAS-1K5",
      "file": "tt-gas-1k5-label.jpg"
    },
    {
      "sku": "TT-PV800-12",
      "file": "tt-pv-tall.jpg"
    },
    {
      "sku": "TT-PV800-12",
      "file": "tt-pv800-label.jpg"
    },
    {
      "sku": "TT-PV5000-24",
      "file": "tt-pv-tall.jpg"
    },
    {
      "sku": "TT-PV5000-24",
      "file": "tt-pv5000-label.jpg"
    },
    {
      "sku": "TT-PV9000-48",
      "file": "tt-pv9000-48-6kva.jpg"
    },
    {
      "sku": "TT-PV9000-48",
      "file": "tt-pv-wide.jpg"
    },
    {
      "sku": "TT-PV9000-48",
      "file": "tt-pv9000-label.jpg"
    },
    {
      "sku": "TT-TEX2K-LITE",
      "file": "tt-tex.jpg"
    },
    {
      "sku": "TT-TEX2K-LITE",
      "file": "tt-tex2k-label.jpg"
    },
    {
      "sku": "TT-TEX3K2-LITE",
      "file": "tt-tex.jpg"
    },
    {
      "sku": "TT-TEX3K2-LITE",
      "file": "tt-tex3k2-label.jpg"
    },
    {
      "sku": "TT-TEX4K2-LITE",
      "file": "tt-pv-wide.jpg"
    },
    {
      "sku": "TT-TEX4K2-LITE",
      "file": "tt-tex4k2-label.jpg"
    },
    {
      "sku": "TT-TEX6K2-GN",
      "file": "tt-tex6k2.jpg"
    },
    {
      "sku": "TT-TEX6K2-GN",
      "file": "tt-tex6k2-label.jpg"
    },
    {
      "sku": "TT-MPS-3500H",
      "file": "tt-mps.jpg"
    },
    {
      "sku": "TT-MPS-3500H",
      "file": "tt-mps3500-label.jpg"
    },
    {
      "sku": "TT-MPS-5500H",
      "file": "tt-mps.jpg"
    },
    {
      "sku": "TT-MPS-5500H",
      "file": "tt-mps5500-label.jpg"
    },
    {
      "sku": "TT-MAX11KBN",
      "file": "tt-gas.jpg"
    },
    {
      "sku": "TT-MAX11KBN",
      "file": "tt-max11k-label.jpg"
    },
    {
      "sku": "TT-LFP-12V100",
      "file": "tt-lfp-12v100.jpg"
    },
    {
      "sku": "TT-LFP-12V300",
      "file": "tt-lfp-12v300.jpg"
    },
    {
      "sku": "TT-LFP-24V100",
      "file": "tt-lfp-24v100.jpg"
    },
    {
      "sku": "TT-LFP-24V100-WALL",
      "file": "tt-wall-24v.jpg"
    },
    {
      "sku": "TT-LFP-24V100-WALL",
      "file": "tt-wall-24v-label.jpg"
    },
    {
      "sku": "TT-BLADE-24V150",
      "file": "tt-blade-24v150-label.jpg"
    },
    {
      "sku": "TT-BLADE-48V150",
      "file": "tt-blade-48v150-label.jpg"
    },
    {
      "sku": "TT-BLADE-48V300",
      "file": "tt-blade-48v300-label.jpg"
    },
    {
      "sku": "TT-51100-B",
      "file": "tt-wall-48v.jpg"
    },
    {
      "sku": "TT-51100-B",
      "file": "tt-51100-label.jpg"
    },
    {
      "sku": "TT-51200-02",
      "file": "tt-wall-48v.jpg"
    },
    {
      "sku": "TT-51200-02",
      "file": "tt-51200-label.jpg"
    },
    {
      "sku": "TT-WYLD48V314",
      "file": "tt-wall-48v.jpg"
    },
    {
      "sku": "TT-WYLD48V314",
      "file": "tt-wyld314-label.jpg"
    },
    {
      "sku": "TT-TLA-512300",
      "file": "tt-tla512300-label.jpg"
    },
    {
      "sku": "TT-SVR-1000",
      "file": "tt-svr1000.jpg"
    },
    {
      "sku": "TT-SVR-1500",
      "file": "tt-svr1500.jpg"
    },
    {
      "sku": "TT-SVR-2000",
      "file": "tt-svr2000.jpg"
    },
    {
      "sku": "TT-SVR-3000",
      "file": "tt-svr3000.jpg"
    },
    {
      "sku": "TT-SVR-5000",
      "file": "tt-svr5000.jpg"
    }
  ]
};
