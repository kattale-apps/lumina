/**
 * SRNE inverters, all-in-one systems, lithium and gel batteries, high-voltage battery cabinets, MPPT
 * controllers, street lights, a 620 W panel and the Solarman WiFi kit, from SRNE Solar Uganda's distributor
 * price list of 10 December 2026. Prices are the UGX column (the USD distributor price converted): loading
 * the list updates the SRNE distribution price, adds what is missing and takes every other SRNE product off
 * sale: only the items on this list are valid. No photos came with the list.
 */
import type { PriceList } from "./sako";

export const SRNE: PriceList = {
  "key": "srne",
  "brand": "SRNE",
  "title": "SRNE price list (SRNE Solar Uganda, Dec 2026)",
  "source": "SRNE Solar Uganda distributor price list, 10 December 2026 (UGX column, the USD distributor price converted)",
  "replacesBrand": true,
  "distribution": true,
  "updatesDistribution": true,
  "matchByModel": true,
  "items": [
    {
      "categoryKey": "inverter",
      "sku": "SRNE-EOT01S",
      "name": "SRNE all-in-one 1.5kW 12V inverter with 1.28kWh lithium battery (EOT01S)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "EOT01S",
      "description": "All-in-one off-grid system: MPPT controller, inverter and LiFePO4 battery. 12.8 V, 1.5 kW, 1.28 kWh, 100 A max DC charge, 1100 W max PV, DC and USB fast charging, plug and play. Warranty: inverter 3 years, battery 5 years.",
      "warrantyMonths": 36,
      "specValues": {
        "rated_output_power": 1500,
        "phase": "Single-phase",
        "topology": "Off-grid",
        "battery_voltage": 12.8,
        "max_charge_current": 100,
        "max_pv_input_power": 1100,
        "output_voltage": 230
      },
      "cost": 1960000
    },
    {
      "categoryKey": "inverter",
      "sku": "SRNE-EOT02S",
      "name": "SRNE all-in-one 3kW 24V inverter with 2.56kWh lithium battery (EOT02S)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "EOT02S",
      "description": "All-in-one off-grid system: MPPT controller, inverter and LiFePO4 battery. 25.6 V, 3 kW, 230 V output, 2.56 kWh, 100 A max DC charge, 1500 W max PV, DC and USB fast charging, silent fan, plug and play. Warranty: inverter 3 years, battery 5 years.",
      "warrantyMonths": 36,
      "specValues": {
        "rated_output_power": 3000,
        "phase": "Single-phase",
        "topology": "Off-grid",
        "battery_voltage": 25.6,
        "max_charge_current": 100,
        "max_pv_input_power": 1500,
        "output_voltage": 230
      },
      "cost": 2860000
    },
    {
      "categoryKey": "inverter",
      "sku": "SRNE-EOT05S",
      "name": "SRNE all-in-one 5kW 48V inverter with 5.12kWh lithium battery (EOT05S)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "EOT05S",
      "description": "All-in-one off-grid system: MPPT controller, inverter and LiFePO4 battery. 51.2 V, 5 kW, 230 V output, 5.12 kWh, 100 A max DC charge, 5500 W max PV, plug and play. Warranty: inverter 3 years, battery 5 years.",
      "warrantyMonths": 36,
      "specValues": {
        "rated_output_power": 5000,
        "phase": "Single-phase",
        "topology": "Off-grid",
        "battery_voltage": 51.2,
        "max_charge_current": 100,
        "max_pv_input_power": 5500,
        "output_voltage": 230
      },
      "cost": 4560000
    },
    {
      "categoryKey": "battery",
      "sku": "SRNE-EOS02B-12",
      "name": "SRNE wall-mount lithium battery 12.8V 200Ah 2.56kWh (EOS02B-12)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "EOS02B-12",
      "description": "Wall-mount LiFePO4, 12.8 V 200 Ah, 2.56 kWh. 6000 cycles at 80% DOD, max charge voltage 14.4 V, 100 A standard / 120 A max charge-discharge, BMS communication, parallel up to 4, WiFi monitoring.",
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 12.8,
        "capacity_ah": 200,
        "usable_energy": 2.56,
        "has_bms": true,
        "max_charge_current": 100,
        "max_discharge_current": 100,
        "cycle_life": 6000,
        "recommended_dod": 80
      },
      "cost": 1760000
    },
    {
      "categoryKey": "battery",
      "sku": "SRNE-EOS02B-24",
      "name": "SRNE wall-mount lithium battery 25.6V 100Ah 2.56kWh (EOS02B-24)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "EOS02B-24",
      "description": "Wall-mount LiFePO4, 25.6 V 100 Ah, 2.56 kWh. 6000 cycles at 80% DOD, max charge voltage 28.8 V, 50 A standard / 100 A max charge-discharge, BMS communication, parallel up to 4, WiFi monitoring.",
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 25.6,
        "capacity_ah": 100,
        "usable_energy": 2.56,
        "has_bms": true,
        "max_charge_current": 50,
        "max_discharge_current": 50,
        "cycle_life": 6000,
        "recommended_dod": 80
      },
      "cost": 1860000
    },
    {
      "categoryKey": "battery",
      "sku": "SRNE-SE05B",
      "name": "SRNE wall-mount lithium battery 51.2V 100Ah 5.12kWh (SE05B)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "SE05B",
      "description": "Wall-mount LiFePO4, 51.2 V 100 Ah, 5.12 kWh. 6000 cycles at 80% DOD, max charge voltage 58.4 V, 50 A standard / 100 A max charge-discharge, BMS communication and parallel, WiFi/Bluetooth monitoring.",
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 100,
        "usable_energy": 5.12,
        "has_bms": true,
        "max_charge_current": 50,
        "max_discharge_current": 50,
        "cycle_life": 6000,
        "recommended_dod": 80
      },
      "cost": 2960000
    },
    {
      "categoryKey": "battery",
      "sku": "SRNE-SE10B",
      "name": "SRNE wall-mount lithium battery 51.2V 205Ah 10.49kWh (SE10B)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "SE10B",
      "description": "Wall-mount LiFePO4, 51.2 V 205 Ah, 10.49 kWh. 6000 cycles at 80% DOD, max charge voltage 58.4 V, 100 A standard / 200 A max charge-discharge, BMS communication and parallel, WiFi/Bluetooth monitoring.",
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 205,
        "usable_energy": 10.49,
        "has_bms": true,
        "max_charge_current": 100,
        "max_discharge_current": 100,
        "cycle_life": 6000,
        "recommended_dod": 80
      },
      "cost": 5300000
    },
    {
      "categoryKey": "battery",
      "sku": "SRNE-SE16B-PRO",
      "name": "SRNE wall-mount lithium battery 51.2V 314Ah 16.07kWh (SE16B-Pro)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "SE16B-Pro",
      "description": "Wall-mount LiFePO4, 51.2 V 314 Ah, 16.07 kWh. 8000 cycles at 80% DOD, max charge voltage 58.4 V, 150 A standard / 200 A max charge-discharge, BMS communication, built-in 240 A breaker, WiFi/Bluetooth monitoring.",
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 314,
        "usable_energy": 16.07,
        "has_bms": true,
        "max_charge_current": 150,
        "max_discharge_current": 150,
        "cycle_life": 8000,
        "recommended_dod": 80
      },
      "cost": 6960000
    },
    {
      "categoryKey": "battery",
      "sku": "SRNE-EOC05B-UL",
      "name": "SRNE rack-mount lithium battery 51.2V 100Ah 5.12kWh (EOC05B-UL)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "EOC05B-UL",
      "description": "Rack-mount LiFePO4, 51.2 V 100 Ah, 5.12 kWh. 6000 cycles at 80% DOD, max charge voltage 57.6 V, 50 A standard / 100 A max charge-discharge, BMS communication, parallel up to 16, WiFi/Bluetooth monitoring.",
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 100,
        "usable_energy": 5.12,
        "has_bms": true,
        "max_charge_current": 50,
        "max_discharge_current": 50,
        "cycle_life": 6000,
        "recommended_dod": 80
      },
      "cost": 2960000
    },
    {
      "categoryKey": "inverter",
      "sku": "SRNE-HF1215S60-108",
      "name": "SRNE off-grid solar inverter 1.5kW 12V (HF1215S60-108)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "HF1215S60-108",
      "description": "1.5 kW 12 V single-phase solar inverter with built-in MPPT (15-90 V), 60 A max battery charge, 108 V max open-circuit voltage, 1000 W max PV.",
      "warrantyMonths": 24,
      "specValues": {
        "rated_output_power": 1500,
        "phase": "Single-phase",
        "topology": "Off-grid",
        "battery_voltage": 12,
        "max_charge_current": 60,
        "max_pv_voltage": 108,
        "max_pv_input_power": 1000,
        "mppt_min_voltage": 15,
        "mppt_max_voltage": 90
      },
      "cost": 732000
    },
    {
      "categoryKey": "inverter",
      "sku": "SRNE-HF2430S60-108",
      "name": "SRNE off-grid solar inverter 3kW 24V (HF2430S60-108)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "HF2430S60-108",
      "description": "3 kW 24 V single-phase solar inverter with built-in MPPT (30-90 V), 60 A max battery charge, 108 V max open-circuit voltage, 1600 W max PV.",
      "warrantyMonths": 24,
      "specValues": {
        "rated_output_power": 3000,
        "phase": "Single-phase",
        "topology": "Off-grid",
        "battery_voltage": 24,
        "max_charge_current": 60,
        "max_pv_voltage": 108,
        "max_pv_input_power": 1600,
        "mppt_min_voltage": 30,
        "mppt_max_voltage": 90
      },
      "cost": 922000
    },
    {
      "categoryKey": "inverter",
      "sku": "SRNE-HF2440S130-H",
      "name": "SRNE solar inverter 4kW 24V (HF2440S130-H)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "HF2440S130-H",
      "description": "4 kW 24 V solar inverter, 230 V single-phase output, 130 A max battery charge, 500 V solar input, 6000 W max PV.",
      "warrantyMonths": 24,
      "specValues": {
        "rated_output_power": 4000,
        "phase": "Single-phase",
        "battery_voltage": 24,
        "max_charge_current": 130,
        "max_pv_voltage": 500,
        "max_pv_input_power": 6000,
        "output_voltage": 230
      },
      "cost": 1100000
    },
    {
      "categoryKey": "inverter",
      "sku": "SRNE-AFP4850S100-H",
      "name": "SRNE solar inverter 5kW 48V (AFP4850S100-H)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "AFP4850S100-H",
      "description": "5 kW 48 V solar inverter, single-phase output or three-phase in parallel (1-6 units). 100 A max battery charge, 500 V max open-circuit voltage, 7500 W max PV, MPPT 60-450 V.",
      "warrantyMonths": 24,
      "specValues": {
        "rated_output_power": 5000,
        "phase": "Single-phase",
        "battery_voltage": 48,
        "max_charge_current": 100,
        "max_pv_voltage": 500,
        "max_pv_input_power": 7500,
        "mppt_min_voltage": 60,
        "mppt_max_voltage": 450
      },
      "cost": 1330000
    },
    {
      "categoryKey": "inverter",
      "sku": "SRNE-AEP4860S135-H",
      "name": "SRNE solar inverter 6kW 48V dual MPPT (AEP4860S135-H)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "AEP4860S135-H",
      "description": "6 kW 48 V solar inverter, 230 V single-phase output or three-phase in parallel (1-6 units). 135 A max PV charge, 2 MPPTs (65-450 V each), 500 V + 500 V max input, 6000 W + 6000 W max PV.",
      "warrantyMonths": 60,
      "specValues": {
        "rated_output_power": 6000,
        "phase": "Single-phase",
        "battery_voltage": 48,
        "max_charge_current": 135,
        "max_pv_voltage": 500,
        "max_pv_input_power": 12000,
        "mppt_count": 2,
        "mppt_min_voltage": 65,
        "mppt_max_voltage": 450,
        "output_voltage": 230
      },
      "cost": 1860000
    },
    {
      "categoryKey": "inverter",
      "sku": "SRNE-ASP48100S200-H",
      "name": "SRNE solar inverter 10kW 48V dual MPPT (ASP48100S200-H)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "ASP48100S200-H",
      "description": "10 kW 48 V solar inverter, single-phase output or three-phase in parallel (1-6 units). 200 A max battery charge, 2 MPPTs (125-425 V), 500 V + 500 V max open-circuit voltage, 5500 W + 5500 W max PV.",
      "warrantyMonths": 24,
      "specValues": {
        "rated_output_power": 10000,
        "phase": "Single-phase",
        "battery_voltage": 48,
        "max_charge_current": 200,
        "max_pv_voltage": 500,
        "max_pv_input_power": 11000,
        "mppt_count": 2,
        "mppt_min_voltage": 125,
        "mppt_max_voltage": 425
      },
      "cost": 3560000
    },
    {
      "categoryKey": "inverter",
      "sku": "SRNE-ASP48120S200-H",
      "name": "SRNE solar inverter 12kW 48V dual MPPT (ASP48120S200-H)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "ASP48120S200-H",
      "description": "12 kW 48 V solar inverter, single-phase output or three-phase in parallel (1-6 units). 200 A max battery charge, 2 MPPTs (125-425 V), 500 V + 500 V max open-circuit voltage, 6600 W + 6600 W max PV.",
      "warrantyMonths": 24,
      "specValues": {
        "rated_output_power": 12000,
        "phase": "Single-phase",
        "battery_voltage": 48,
        "max_charge_current": 200,
        "max_pv_voltage": 500,
        "max_pv_input_power": 13200,
        "mppt_count": 2,
        "mppt_min_voltage": 125,
        "mppt_max_voltage": 425
      },
      "cost": 3760000
    },
    {
      "categoryKey": "inverter",
      "sku": "SRNE-ASP48120SH3",
      "name": "SRNE three-phase solar inverter 12kW 48V (ASP48120SH3)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "ASP48120SH3",
      "description": "12 kW 48 V solar inverter charger, 230/400 V three-phase. 260 A max battery charge, 2 MPPTs (200-650 V), 800 V + 800 V max PV voltage, 9000 W + 9000 W max PV, parallel 1-6.",
      "warrantyMonths": 24,
      "specValues": {
        "rated_output_power": 12000,
        "phase": "Three-phase",
        "battery_voltage": 48,
        "max_charge_current": 260,
        "max_pv_voltage": 800,
        "max_pv_input_power": 18000,
        "mppt_count": 2,
        "mppt_min_voltage": 200,
        "mppt_max_voltage": 650,
        "output_voltage": 400
      },
      "cost": 3760000
    },
    {
      "categoryKey": "inverter",
      "sku": "SRNE-ASP48200SH3",
      "name": "SRNE three-phase solar inverter 20kW 48V (ASP48200SH3)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "ASP48200SH3",
      "description": "20 kW 48 V three-phase solar inverter, 230/400 V. Battery 40-60 V, 360 A max charge/discharge, 1000 V max PV voltage, 2 MPPTs (160-800 V), 15 kW + 15 kW max PV, 36 A + 36 A PV current, parallel 1-6.",
      "warrantyMonths": 24,
      "specValues": {
        "rated_output_power": 20000,
        "phase": "Three-phase",
        "battery_voltage": 48,
        "max_charge_current": 360,
        "max_pv_voltage": 1000,
        "max_pv_input_power": 30000,
        "mppt_count": 2,
        "mppt_min_voltage": 160,
        "mppt_max_voltage": 800,
        "max_pv_current": 36,
        "output_voltage": 400
      },
      "cost": 6960000
    },
    {
      "categoryKey": "inverter",
      "sku": "SRNE-IESP600SH3",
      "name": "SRNE 60kW three-phase high-voltage inverter for business (IESP600SH3)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "IESP600SH3",
      "description": "Commercial and industrial (C&I) high-voltage 60 kW three-phase inverter. 2 battery inputs, 150-820 V battery range, 160 A (80 A + 80 A) max charge/discharge, 4 MPPTs (150-850 V), 40 A per MPPT, off-grid peak 1.5x rated power for 10 s, parallel 1-9.",
      "warrantyMonths": 60,
      "specValues": {
        "rated_output_power": 60000,
        "phase": "Three-phase",
        "max_charge_current": 160,
        "mppt_count": 4,
        "mppt_min_voltage": 150,
        "mppt_max_voltage": 850,
        "max_pv_current": 40
      },
      "cost": 16600000
    },
    {
      "categoryKey": "accessory",
      "sku": "SRNE-108306",
      "name": "SRNE Solarman WiFi monitoring kit (108306)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "108306",
      "description": "Solarman WiFi kit for monitoring SRNE inverters remotely.",
      "warrantyMonths": 12,
      "specValues": {
        "notes": "Solarman WiFi kit for remote monitoring"
      },
      "cost": 130000
    },
    {
      "categoryKey": "pv_panel",
      "sku": "SRNE-VL620W-144M",
      "name": "Solar panel 620W bifacial double-glass (VL620W-144M)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "VL620W-144M",
      "description": "620 W panel, 6x24 cells (182x91 mm), 2278x1134x30 mm, 31.5 kg. 2.0 mm anti-reflection front glass + 2.0 mm heat-strengthened back glass, aluminium frame, junction box and MC4 cable. 36 per pallet.",
      "warrantyMonths": 60,
      "specValues": {
        "rated_power": 620,
        "cell_type": "Monocrystalline",
        "length": 2278,
        "width": 1134,
        "weight": 31.5
      },
      "cost": 342000
    },
    {
      "categoryKey": "battery",
      "sku": "SRNE-SR-KET60B",
      "name": "SRNE high-voltage battery cabinet 63kWh 307.2V (SR-Ket60B)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "SR-Ket60B",
      "description": "High-voltage LiFePO4 storage system, 63 kWh, 307.2 V: 6 packs of 51.2 V 205 Ah 10.49 kWh, PDU200B high-voltage box (200 A), standard bracket and cables. 150 A max charge, 200 A max discharge.",
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 307.2,
        "capacity_ah": 205,
        "usable_energy": 63,
        "has_bms": true,
        "max_charge_current": 150,
        "max_discharge_current": 200
      },
      "cost": 36600000
    },
    {
      "categoryKey": "battery",
      "sku": "SRNE-SR-KET120B",
      "name": "SRNE high-voltage battery cabinet 120kWh 614.4V (SR-Ket120B)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "SR-Ket120B",
      "description": "High-voltage LiFePO4 storage system, 120 kWh, 614.4 V: 12 packs of 51.2 V 205 Ah 10.49 kWh, PDU200B high-voltage box (200 A), standard bracket and cables. 150 A max charge, 200 A max discharge.",
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 614.4,
        "capacity_ah": 205,
        "usable_energy": 120,
        "has_bms": true,
        "max_charge_current": 150,
        "max_discharge_current": 200
      },
      "cost": 69600000
    },
    {
      "categoryKey": "battery",
      "sku": "SRNE-SR-KET96C",
      "name": "SRNE high-voltage battery cabinet 96.5kWh 307.2V (SR-Ket96C)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "SR-Ket96C",
      "description": "High-voltage LiFePO4 storage system, 96.5 kWh, 307.2 V: 6 packs of 51.2 V 314 Ah 16.08 kWh, PDU200C high-voltage box (250 A), standard bracket and cables. 200 A max charge and discharge.",
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 307.2,
        "capacity_ah": 314,
        "usable_energy": 96.5,
        "has_bms": true,
        "max_charge_current": 200,
        "max_discharge_current": 200
      },
      "cost": 48600000
    },
    {
      "categoryKey": "battery",
      "sku": "SRNE-SR-KET209C",
      "name": "SRNE high-voltage battery cabinet 209kWh 665.6V (SR-Ket209C)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "SR-Ket209C",
      "description": "High-voltage LiFePO4 storage system, 209 kWh, 665.6 V: 13 packs of 51.2 V 314 Ah 16.08 kWh, PDU200C high-voltage box (250 A), standard bracket and cables. 200 A max charge and discharge.",
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 665.6,
        "capacity_ah": 314,
        "usable_energy": 209,
        "has_bms": true,
        "max_charge_current": 200,
        "max_discharge_current": 200
      },
      "cost": 98600000
    },
    {
      "categoryKey": "charge_controller",
      "sku": "SRNE-SHINER2420",
      "name": "SRNE MPPT charge controller 20A 12/24V (Shiner2420)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "Shiner2420",
      "description": "12 V / 24 V MPPT solar charge controller, 20 A, 60 V max PV voltage, heat-sink cooling.",
      "warrantyMonths": 36,
      "specValues": {
        "technology": "MPPT",
        "max_charge_current": 20,
        "battery_voltage": 24,
        "max_pv_voltage": 60
      },
      "cost": 132000
    },
    {
      "categoryKey": "charge_controller",
      "sku": "SRNE-SHINER2430",
      "name": "SRNE MPPT charge controller 30A 12/24V (Shiner2430)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "Shiner2430",
      "description": "12 V / 24 V MPPT solar charge controller, 30 A, 100 V max PV voltage, heat-sink cooling.",
      "warrantyMonths": 36,
      "specValues": {
        "technology": "MPPT",
        "max_charge_current": 30,
        "battery_voltage": 24,
        "max_pv_voltage": 100
      },
      "cost": 196000
    },
    {
      "categoryKey": "charge_controller",
      "sku": "SRNE-MF4860N15",
      "name": "SRNE MPPT charge controller 60A 12-48V (MF4860N15)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "MF4860N15",
      "description": "12/24/36/48 V MPPT solar charge controller, 60 A, 145 V max input voltage, fan cooling.",
      "warrantyMonths": 36,
      "specValues": {
        "technology": "MPPT",
        "max_charge_current": 60,
        "battery_voltage": 48,
        "max_pv_voltage": 145
      },
      "cost": 550000
    },
    {
      "categoryKey": "charge_controller",
      "sku": "SRNE-MC48100N25",
      "name": "SRNE MPPT charge controller 100A 12-48V (MC48100N25)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "MC48100N25",
      "description": "12/24/36/48 V MPPT solar charge controller, 100 A, 250 V max PV voltage, heat-sink cooling.",
      "warrantyMonths": 36,
      "specValues": {
        "technology": "MPPT",
        "max_charge_current": 100,
        "battery_voltage": 48,
        "max_pv_voltage": 250
      },
      "cost": 1000000
    },
    {
      "categoryKey": "charge_controller",
      "sku": "SRNE-DM200-W-G4-B0",
      "name": "SRNE MPPT street light controller 20A 12/24V (DM200-W(G4)-B0)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "DM200-W(G4)-B0",
      "description": "12 V / 24 V MPPT solar street light controller, 20 A. Max solar input 260 W at 12 V, 520 W at 24 V.",
      "warrantyMonths": 36,
      "specValues": {
        "technology": "MPPT",
        "max_charge_current": 20,
        "battery_voltage": 24,
        "max_pv_power": 520
      },
      "cost": 130000
    },
    {
      "categoryKey": "solar_lighting",
      "sku": "SRNE-BS200",
      "name": "SRNE solar street light, 20W panel, 60Ah lithium (BS200)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "BS200",
      "description": "Solar street light with light control, remote control and radar sensing. ABS body with optical reflector, 3.2 V 20 W monocrystalline panel (905x398 mm), lamp 910x400x91 mm, 60 Ah LiFePO4 battery, 220 LED beads.",
      "warrantyMonths": 24,
      "specValues": {
        "light_type": "Street light",
        "panel_power": 20,
        "notes": "Light, remote and radar control; 60 Ah LiFePO4; 220 LED beads"
      },
      "cost": 356000
    },
    {
      "categoryKey": "solar_lighting",
      "sku": "SRNE-BS800",
      "name": "SRNE solar street light, 26W panel, 20Ah lithium (BS800)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "BS800",
      "description": "Solar street light with light control, remote control and radar sensing. ABS body with optical reflector, 6 V 26 W monocrystalline panel (510x335 mm), lamp 615x350x72 mm, 20 Ah LiFePO4 battery, 220 LED beads.",
      "warrantyMonths": 24,
      "specValues": {
        "light_type": "Street light",
        "panel_power": 26,
        "notes": "Light, remote and radar control; 20 Ah LiFePO4; 220 LED beads"
      },
      "cost": 196000
    },
    {
      "categoryKey": "battery",
      "sku": "SRNE-LG12100",
      "name": "SRNE gel battery 12V 100Ah (LG12100)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "LG12100",
      "description": "Storage gel battery, 12 V 100 Ah.",
      "warrantyMonths": 12,
      "specValues": {
        "chemistry": "Gel lead-acid",
        "nominal_voltage": 12,
        "capacity_ah": 100,
        "usable_energy": 1.2,
        "has_bms": false
      },
      "cost": 422000
    },
    {
      "categoryKey": "battery",
      "sku": "SRNE-LG12200",
      "name": "SRNE gel battery 12V 200Ah (LG12200)",
      "brand": "SRNE",
      "supplier": "SRNE Solar Uganda Limited",
      "model": "LG12200",
      "description": "Storage gel battery, 12 V 200 Ah.",
      "warrantyMonths": 12,
      "specValues": {
        "chemistry": "Gel lead-acid",
        "nominal_voltage": 12,
        "capacity_ah": 200,
        "usable_energy": 2.4,
        "has_bms": false
      },
      "cost": 765000
    }
  ],
  "images": []
};
