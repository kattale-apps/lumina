/**
 * SAKO Uganda price list (SKB) from Solaraire Ventures, as bundled price-list data for convex/priceLists.ts.
 * Prices are SAKO's unit prices (1 pc) in UGX: they go in as the earlier price-list cost until a SAKO
 * brand manager gives their own. Photos live in public/price-lists/sako/.
 */
export type PriceListItem = {
  categoryKey: string;
  sku: string;
  name: string;
  brand: string;
  supplier?: string;
  model: string;
  description?: string;
  warrantyMonths?: number;
  specValues: Record<string, number | string | boolean>;
  cost?: number;
};
export type PriceList = {
  key: string;
  brand: string;
  title: string;
  source: string;
  // File name of the brand logo in the list's folder; none leaves the brand's logo as it is.
  logo?: string;
  // The list is the brand's whole range: loading it takes the brand's other products off sale.
  replacesBrand?: boolean;
  // The list's prices are the brand's distribution prices: loading gives them to the brand's brand
  // managers where they have none (a list that replaces the brand always does).
  distribution?: boolean;
  // The list's prices replace the brand managers' distribution prices, not only where they have none.
  updatesDistribution?: boolean;
  // Products of the brand already in the catalogue under another SKU are matched by model, so the
  // list updates them instead of adding them again.
  matchByModel?: boolean;
  items: PriceListItem[];
  images: { sku: string; file: string }[];
};

export const SAKO: PriceList = {
  "key": "sako",
  "brand": "SAKO",
  "title": "SAKO Uganda price list (Solaraire Ventures)",
  "source": "SAKO Uganda price list (SKB), Solaraire Ventures",
  "logo": "sako-logo.png",
  "items": [
    {
      "categoryKey": "inverter",
      "sku": "SAKO-ESUN-1KVA",
      "name": "Off-grid solar inverter 1kVA 850W 12V",
      "model": "E SUN 1KVA/850W",
      "specValues": {
        "topology": "Off-grid",
        "rated_output_power": 850,
        "rated_output_apparent": 1000,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 12,
        "mppt_min_voltage": 20,
        "max_pv_voltage": 150,
        "mppt_max_voltage": 150,
        "max_charge_current": 40
      },
      "cost": 650000,
      "description": "AC output power: 850 W, Battery input voltage: 12 V, PV input voltage range: 20-150 VDC, Controller: 40 A MPPT",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "inverter",
      "sku": "SAKO-ESUN-3KVA",
      "name": "Off-grid solar inverter 3kVA 2700W 24V",
      "model": "E SUN 3KVA/2700W",
      "specValues": {
        "topology": "Off-grid",
        "rated_output_power": 2700,
        "rated_output_apparent": 3000,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 24,
        "mppt_min_voltage": 30,
        "max_pv_voltage": 400,
        "mppt_max_voltage": 400,
        "max_pv_input_power": 3200,
        "max_charge_current": 80
      },
      "cost": 850000,
      "description": "AC output power: 2.7 kW, Battery input voltage: 24 V, PV input voltage range: 30-400 VDC, Controller: 80 A MPPT, Max PV input power: 3200 W",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "inverter",
      "sku": "SAKO-ESUNB-4.2KVA",
      "name": "Hybrid solar inverter 4.2kVA 3.5kW 24V",
      "model": "ESUN-B 4.2KVA",
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 3500,
        "rated_output_apparent": 4200,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 24,
        "mppt_min_voltage": 40,
        "max_pv_voltage": 500,
        "mppt_max_voltage": 500,
        "max_pv_input_power": 4500,
        "max_charge_current": 100
      },
      "cost": 1350000,
      "description": "Output: 3.5 kW / 24 V, Controller: 100 A MPPT, PV input voltage: 40-500 VDC, Max PV input power: 4500 W, Dual output: Yes, Works without battery: Yes, Parallel: No",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "inverter",
      "sku": "SAKO-ESUNB-6.2KVA",
      "name": "Hybrid solar inverter 6.2kVA 5.5kW 48V",
      "model": "ESUN-B 6.2KVA",
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 5500,
        "rated_output_apparent": 6200,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 48,
        "mppt_min_voltage": 120,
        "max_pv_voltage": 500,
        "mppt_max_voltage": 500,
        "max_pv_input_power": 6500,
        "max_charge_current": 100
      },
      "cost": 1650000,
      "description": "Output: 5.5 kW / 48 V, Controller: 100 A MPPT, PV input voltage: 120-500 VDC, Max PV input power: 6500 W, Dual output: Yes, Works without battery: Yes, Parallel: No",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "inverter",
      "sku": "SAKO-SUNON-4.2KW",
      "name": "Hybrid solar inverter 4.2kW 24V",
      "model": "SUNON-UTRAL 4.2KW",
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 4200,
        "rated_output_apparent": 4200,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 24,
        "mppt_min_voltage": 90,
        "max_pv_voltage": 500,
        "mppt_max_voltage": 500,
        "max_pv_input_power": 6200,
        "max_charge_current": 140
      },
      "cost": 1250000,
      "description": "Output: 4.2 kW / 24 VDC / 230 VAC, PV input voltage: 90-500 VDC, Controller: 140 A MPPT, Max PV input power: 6200 W, Grid: On and off-grid hybrid, Works without battery: Yes, Remote Wi-Fi: Optional",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "inverter",
      "sku": "SAKO-SUNON-6.2KW",
      "name": "Hybrid solar inverter 6.2kW 48V",
      "model": "SUNON-UTRAL 6.2KW",
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 6200,
        "rated_output_apparent": 6200,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 48,
        "mppt_min_voltage": 90,
        "max_pv_voltage": 500,
        "mppt_max_voltage": 500,
        "max_pv_input_power": 6500,
        "max_charge_current": 120
      },
      "cost": 1650000,
      "description": "Output: 6.2 kW / 48 VDC / 230 VAC, PV input voltage: 90-500 VDC, Controller: 120 A MPPT, Max PV input power: 6500 W, Grid: On and off-grid hybrid, Works without battery: Yes, Remote Wi-Fi: Optional",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "inverter",
      "sku": "SAKO-SUNPOLOKING-4.2KW",
      "name": "Hybrid solar inverter 4.2kW 24V (Sunpolo King)",
      "model": "SUNPOLO-KING 4.2KW/4200W",
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 4200,
        "rated_output_apparent": 4200,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 24,
        "max_pv_voltage": 450,
        "mppt_max_voltage": 450,
        "max_pv_input_power": 5000,
        "max_charge_current": 120
      },
      "cost": 1800000,
      "description": "Output: 4.2 kW / 24 V, Controller: 120 A MPPT, Max PV input voltage: 450 VDC, Max PV input power: 5000 W, Remote Wi-Fi: Yes, BMS communication: Yes",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "inverter",
      "sku": "SAKO-SUNPOLOKING-6.2KVA",
      "name": "Hybrid solar inverter 6.2kVA 48V (Sunpolo King)",
      "model": "SUNPOLO-KING 6.2KVA/6200W",
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 6200,
        "rated_output_apparent": 6200,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 48,
        "max_pv_input_power": 6000,
        "max_charge_current": 120,
        "max_pv_current": 27
      },
      "cost": 2000000,
      "description": "Output: 6.2 kVA / 48 V, Controller: 120 A MPPT, Max PV input current: 27 A, Max PV input power: 6 kW, Parallel kit: Yes, Remote Wi-Fi: Yes, BMS communication: Yes",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "inverter",
      "sku": "SAKO-SUNPOLO-11K",
      "name": "Hybrid solar inverter 11kVA 48V (Sunpolo)",
      "model": "SUNPOLO 11K",
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 11000,
        "rated_output_apparent": 11000,
        "phase": "Single-phase",
        "output_voltage": 230,
        "output_frequency": 50,
        "battery_voltage": 48,
        "mppt_min_voltage": 90,
        "max_pv_voltage": 450,
        "mppt_max_voltage": 450,
        "max_pv_input_power": 11000,
        "max_charge_current": 150,
        "max_pv_current": 27,
        "mppt_count": 2
      },
      "cost": 3800000,
      "description": "AC output power: 11 kVA, Battery input voltage: 48 V, PV input voltage range: 90-450 VDC, Controller: 150 A MPPT, Max PV input power: 5500 W × 2, Max PV input current: 27 A × 2",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "portable_power",
      "sku": "SAKO-ALPHA-300W-900WH",
      "name": "All-in-one power unit 300W 900Wh (Alpha-ESS)",
      "model": "Alpha-ESS 300W/900Wh",
      "specValues": {
        "output_power": 300,
        "battery_energy": 900,
        "solar_input": true
      },
      "cost": 650000,
      "description": "Inverter: 300 W off-grid, Lithium battery: 900 Wh, Solar charger: 60 A MPPT, AC charger: Yes, Type: All in one",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "portable_power",
      "sku": "SAKO-ALPHA-300W-1000WH",
      "name": "All-in-one power unit 300W 1000Wh (Alpha-ESS)",
      "model": "Alpha-ESS 300W/1000Wh",
      "specValues": {
        "output_power": 300,
        "battery_energy": 1000,
        "solar_input": true
      },
      "cost": 750000,
      "description": "Inverter: 300 W off-grid, Lithium battery: 1000 Wh, Solar charger: 60 A MPPT, AC charger: Yes, Type: All in one",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "portable_power",
      "sku": "SAKO-ALPHA-1000W-2KWH",
      "name": "All-in-one power unit 1000W 2kWh (Alpha-ESS)",
      "model": "Alpha-ESS 1000W/2000Wh",
      "specValues": {
        "output_power": 1000,
        "battery_energy": 2000,
        "solar_input": true
      },
      "cost": 1850000,
      "description": "Inverter: 1000 W off-grid (1200 W on the price list), Lithium battery: 2000 Wh, Solar charger: 80 A MPPT, AC charger: Yes, Type: All in one",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "portable_power",
      "sku": "SAKO-ALPHA-3K-5.12KWH",
      "name": "All-in-one power unit 3kW 5.12kWh (Alpha-ESS)",
      "model": "Alpha-ESS 3K/5.12kWh",
      "specValues": {
        "output_power": 3000,
        "battery_energy": 5120,
        "solar_input": true
      },
      "cost": 5000000,
      "description": "Inverter: 3000 W off-grid, Lithium battery: 5120 Wh, Solar charger: 80 A MPPT, Type: All in one, New arrival: Yes",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "portable_power",
      "sku": "SAKO-ALPHA-11K-15KWH",
      "name": "All-in-one power unit 11kW 15kWh (Alpha-ESS)",
      "model": "Alpha-ESS 11K/15kWh",
      "specValues": {
        "output_power": 11000,
        "battery_energy": 15000,
        "solar_input": true
      },
      "cost": 12500000,
      "description": "Inverter: 11 kW, Lithium battery: 15 kWh, Max PV input power: 12000 W, Solar charger: 150 A MPPT, PV input current: 27 A / 27 A, PV input voltage range: 90-500 V, BMS: Yes, Warranty: 2 years inverter, 5 years lithium battery, Type: All in one",
      "warrantyMonths": 24,
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "battery",
      "sku": "SAKO-LIMAX-12.8V100AH",
      "name": "Lithium battery 12.8V 100Ah (Li-Max)",
      "model": "Li-Max 12.8V 100Ah",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 12.8,
        "capacity_ah": 100,
        "max_discharge_current": 100,
        "has_bms": true,
        "cycle_life": 3000
      },
      "cost": 800000,
      "warrantyMonths": 36,
      "description": "Battery type: LiFePO4, Nominal voltage: 12.8 V, Nominal capacity: 1280 Wh (25 °C, 0.2C), Cycle life: 3000, BMS: 100 A",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "battery",
      "sku": "SAKO-LIMAX-12.8V200AH",
      "name": "Lithium battery 12.8V 200Ah (Li-Max)",
      "model": "Li-Max 12.8V 200Ah",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 12.8,
        "capacity_ah": 200,
        "max_discharge_current": 200,
        "has_bms": true,
        "cycle_life": 3000
      },
      "cost": 1475000,
      "warrantyMonths": 36,
      "description": "Battery type: LiFePO4, Nominal voltage: 12.8 V, Nominal capacity: 2560 Wh (25 °C, 0.2C), Cycle life: 3000, BMS: 200 A",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "battery",
      "sku": "SAKO-LISUN-25.6V100AH",
      "name": "Lithium battery 25.6V 100Ah (Li-Sun)",
      "model": "SK-25.6V100AH (Li-Sun)",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 25.6,
        "capacity_ah": 100,
        "max_discharge_current": 100,
        "has_bms": true,
        "cycle_life": 6000,
        "weight": 28.2
      },
      "cost": 2000000,
      "warrantyMonths": 60,
      "description": "Battery type: LiFePO4, Nominal voltage: 25.6 V, Nominal capacity: 2560 Wh (25 °C, 0.2C), Cycle life: 6000, BMS: 100 A, Cells: A grade, Weight: 28.2 kg net, 31.7 kg gross",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "battery",
      "sku": "SAKO-LISUN-51.2V100AH",
      "name": "Lithium battery 51.2V 100Ah (Li-Sun)",
      "model": "LI-SUN 51.2V100AH",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 100,
        "max_discharge_current": 100,
        "has_bms": true,
        "cycle_life": 6000
      },
      "cost": 3200000,
      "warrantyMonths": 60,
      "description": "Battery type: LiFePO4, Nominal voltage: 51.2 V, Nominal capacity: 5120 Wh (25 °C, 0.2C), Cycle life: 6000, BMS: smart 100 A, Cells: A grade",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "battery",
      "sku": "SAKO-LISUN-51.2V200AH",
      "name": "Lithium battery 51.2V 200Ah (Li-Sun)",
      "model": "Li-Sun 51.2V200AH",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 200,
        "has_bms": true,
        "cycle_life": 6000
      },
      "cost": 6100000,
      "warrantyMonths": 60,
      "description": "Battery type: LiFePO4, Nominal voltage: 51.2 V, Nominal capacity: 10240 Wh (25 °C, 0.2C), Cycle life: 6000 (25 °C, 0.2C), Cells: new",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "battery",
      "sku": "SAKO-SK-51.2V300AH",
      "name": "Lithium battery 51.2V 300Ah",
      "model": "SK-51.2V300Ah",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 300,
        "has_bms": true,
        "cycle_life": 6000
      },
      "cost": 6600000,
      "warrantyMonths": 60,
      "description": "Battery type: LiFePO4, Nominal voltage: 51.2 V, Nominal capacity: 15360 Wh (25 °C, 0.2C), Cycle life: 6000 (25 °C, 0.2C), Cells: new",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "battery",
      "sku": "SAKO-LISUN-51.2V600AH",
      "name": "Lithium battery 51.2V 600Ah (Li-Sun)",
      "model": "Li-Sun 51.2V600AH",
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 600,
        "has_bms": true,
        "cycle_life": 8000
      },
      "cost": 13500000,
      "warrantyMonths": 60,
      "description": "Battery type: LiFePO4, Nominal voltage: 51.2 V, Nominal capacity: 30720 Wh (25 °C, 0.2C), Cycle life: 8000 (25 °C, 0.2C), Cells: new",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "pv_panel",
      "sku": "SAKO-PV-585W-BIFACIAL",
      "name": "Solar panel 585W bifacial",
      "model": "Bifacial 585W",
      "cost": 360000,
      "specValues": {
        "rated_power": 585,
        "cell_type": "Monocrystalline",
        "length": 2278,
        "width": 1134,
        "weight": 32
      },
      "description": "Type: PERC half-cell bifacial, Rating: 585 W / 45 V / 14.30 A, Cells: 144 half cells, Size: 2278 × 1134 × 30 mm, Weight: 32 kg",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "pv_panel",
      "sku": "SAKO-PV-585W-MONO",
      "name": "Solar panel 585W mono",
      "model": "MONO-585W PERC half cell",
      "cost": 350000,
      "specValues": {
        "rated_power": 585,
        "cell_type": "Monocrystalline",
        "length": 2279,
        "width": 1134,
        "weight": 28
      },
      "description": "Type: PERC half-cell mono, Rating: 585 W / 42 V / 13.09 A, Cells: 144 half cells, Size: 2279 × 1134 × 35 mm, Weight: 28 kg",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "pv_panel",
      "sku": "SAKO-PV-350W-BLACK",
      "name": "Solar panel 350W mono black",
      "model": "350W mono black",
      "cost": 200000,
      "specValues": {
        "rated_power": 350,
        "cell_type": "Monocrystalline"
      },
      "description": "Type: Mono black, Rating: 350 W / 48 V / 15 A",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "solar_lighting",
      "sku": "SAKO-081",
      "name": "LED floodlight 300W (mains)",
      "model": "SAKO-081",
      "cost": 200000,
      "specValues": {
        "light_type": "Floodlight",
        "power": 300,
        "notes": "Mains powered, AC 160-265 V"
      },
      "description": "Wattage: 300 W, Voltage: AC 160-265 V, LED chips: COB, Lamp size: 374 × 340 × 44 mm, Rating: IP66",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "accessory",
      "sku": "SAKO-WIFI-DONGLE",
      "name": "Wi-Fi dongle for ESUN inverters",
      "model": "WIFI DONGLE",
      "cost": 150000,
      "specValues": {
        "notes": "Remote Wi-Fi monitoring for ESUN 4.2K / 6.2K"
      },
      "description": "Use: Remote Wi-Fi monitoring, Fits: ESUN 4.2K and 6.2K inverters",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    },
    {
      "categoryKey": "protection",
      "sku": "SAKO-EBOX",
      "name": "Combiner box (EBOX)",
      "model": "EBOX",
      "cost": 360000,
      "specValues": {
        "device_type": "Distribution box",
        "current_type": "AC",
        "rated_current": 100
      },
      "description": "Ways: 18-way DB box, MCB: 100 A, Voltage protector: Yes, Surge protection (SPD): Yes, Change-over switch: Yes",
      "brand": "SAKO",
      "supplier": "Solaraire Ventures (SAKO Uganda)"
    }
  ],
  "images": [
    {
      "sku": "SAKO-ESUN-1KVA",
      "file": "sako-esun-1kva.jpg"
    },
    {
      "sku": "SAKO-ESUN-3KVA",
      "file": "sako-esun-3kva.jpg"
    },
    {
      "sku": "SAKO-ESUNB-4.2KVA",
      "file": "sako-esunb-4.2kva.jpg"
    },
    {
      "sku": "SAKO-ESUNB-6.2KVA",
      "file": "sako-esunb-6.2kva.jpg"
    },
    {
      "sku": "SAKO-SUNON-4.2KW",
      "file": "sako-sunon-4.2kw.jpg"
    },
    {
      "sku": "SAKO-SUNON-6.2KW",
      "file": "sako-sunon-6.2kw.jpg"
    },
    {
      "sku": "SAKO-SUNPOLOKING-4.2KW",
      "file": "sako-sunpoloking-4.2kw.jpg"
    },
    {
      "sku": "SAKO-SUNPOLOKING-6.2KVA",
      "file": "sako-sunpoloking-6.2kva.jpg"
    },
    {
      "sku": "SAKO-SUNPOLO-11K",
      "file": "sako-sunpolo-11k.jpg"
    },
    {
      "sku": "SAKO-ALPHA-300W-900WH",
      "file": "sako-alpha-300w-900wh.jpg"
    },
    {
      "sku": "SAKO-ALPHA-300W-1000WH",
      "file": "sako-alpha-300w-1000wh.jpg"
    },
    {
      "sku": "SAKO-ALPHA-1000W-2KWH",
      "file": "sako-alpha-1000w-2kwh.jpg"
    },
    {
      "sku": "SAKO-ALPHA-1000W-2KWH",
      "file": "sako-alpha-1000w-2kwh-2.jpg"
    },
    {
      "sku": "SAKO-ALPHA-3K-5.12KWH",
      "file": "sako-alpha-3k-5.12kwh.jpg"
    },
    {
      "sku": "SAKO-ALPHA-11K-15KWH",
      "file": "sako-alpha-11k-15kwh.jpg"
    },
    {
      "sku": "SAKO-LIMAX-12.8V100AH",
      "file": "sako-limax-12.8v100ah.jpg"
    },
    {
      "sku": "SAKO-LIMAX-12.8V200AH",
      "file": "sako-limax-12.8v200ah.jpg"
    },
    {
      "sku": "SAKO-LISUN-25.6V100AH",
      "file": "sako-lisun-25.6v100ah.jpg"
    },
    {
      "sku": "SAKO-LISUN-51.2V100AH",
      "file": "sako-lisun-51.2v100ah.jpg"
    },
    {
      "sku": "SAKO-LISUN-51.2V200AH",
      "file": "sako-lisun-51.2v200ah.jpg"
    },
    {
      "sku": "SAKO-SK-51.2V300AH",
      "file": "sako-sk-51.2v300ah.jpg"
    },
    {
      "sku": "SAKO-LISUN-51.2V600AH",
      "file": "sako-lisun-51.2v600ah.jpg"
    },
    {
      "sku": "SAKO-PV-585W-BIFACIAL",
      "file": "sako-pv-585w-bifacial.jpg"
    },
    {
      "sku": "SAKO-PV-585W-MONO",
      "file": "sako-pv-585w-mono.jpg"
    },
    {
      "sku": "SAKO-PV-350W-BLACK",
      "file": "sako-pv-350w-black.jpg"
    },
    {
      "sku": "SAKO-081",
      "file": "sako-081.jpg"
    },
    {
      "sku": "SAKO-WIFI-DONGLE",
      "file": "sako-wifi-dongle.jpg"
    },
    {
      "sku": "SAKO-EBOX",
      "file": "sako-ebox.jpg"
    }
  ]
};
