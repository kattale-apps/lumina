/**
 * SUMRY hybrid inverters (high and low frequency), lithium batteries, MPPT controllers, flood lights and
 * backup UPS from the SUMRY Uganda price list. Prices are the WHOLESALE (>5) column in UGX, the brand's
 * distribution price; the retail column is kept in each description. Photos are the list's own.
 */
import type { PriceList } from "./sako";

export const SUMRY: PriceList = {
  "key": "sumry",
  "brand": "SUMRY",
  "title": "SUMRY Uganda price list",
  "source": "SUMRY Uganda price list (wholesale >5 units), UGX",
  "logo": "sumry-logo.png",
  "distribution": true,
  "items": [
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-NML-1000-12",
      "name": "Hybrid inverter 1000W 12V (NML-1000W/12V)",
      "model": "NML-1000W/12V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 370000,
      "warrantyMonths": 12,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 1000,
        "phase": "Single-phase",
        "battery_voltage": 12
      },
      "description": "Type: Hybrid inverter (high frequency), Rated power: 1000 W, Battery: 12 V DC, Phase: Single-phase, Lithium battery activation: No, Series: NML"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-NML-2000-12",
      "name": "Hybrid inverter 2000W 12V (NML-2000W/12V)",
      "model": "NML-2000W/12V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 520000,
      "warrantyMonths": 12,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 2000,
        "phase": "Single-phase",
        "battery_voltage": 12
      },
      "description": "Type: Hybrid inverter (high frequency), Rated power: 2000 W, Battery: 12 V DC, Phase: Single-phase, Lithium battery activation: No, Series: NML"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-LS-2000-12",
      "name": "Hybrid inverter 2000W 12V (LS-2000W/12V)",
      "model": "LS-2000W/12V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 580000,
      "warrantyMonths": 12,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 2000,
        "phase": "Single-phase",
        "battery_voltage": 12
      },
      "description": "Type: Hybrid inverter (high frequency), Rated power: 2000 W, Battery: 12 V DC, Phase: Single-phase, Lithium battery activation: No, Series: LS"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-LS-3200-24",
      "name": "Hybrid inverter 3200W 24V (LS-3200W/24V)",
      "model": "LS-3200W/24V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 620000,
      "warrantyMonths": 12,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 3200,
        "phase": "Single-phase",
        "battery_voltage": 24
      },
      "description": "Type: Hybrid inverter (high frequency), Rated power: 3200 W, Battery: 24 V DC, Phase: Single-phase, Lithium battery activation: No, Series: LS"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-SML-3200-24",
      "name": "Hybrid inverter 3200W 24V (SML-3200W/24V)",
      "model": "SML-3200W/24V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 500000,
      "warrantyMonths": 12,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 3200,
        "phase": "Single-phase",
        "battery_voltage": 24
      },
      "description": "Type: Hybrid inverter (high frequency), Rated power: 3200 W, Battery: 24 V DC, Phase: Single-phase, Lithium battery activation: No, Series: SML"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-RS-2200-12",
      "name": "Hybrid inverter 2200W 12V (RS-2200W/12V)",
      "model": "RS-2200W/12V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 600000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 2200,
        "phase": "Single-phase",
        "battery_voltage": 12,
        "mppt_max_voltage": 500,
        "mppt_min_voltage": 45
      },
      "description": "Type: Hybrid inverter (high frequency), Rated power: 2200 W, Battery: 12 V DC, Phase: Single-phase, Solar charger: MPPT 40 A, PV voltage range: 45-500 V, Lithium battery activation: Yes, Communication port: Yes, Series: RS"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-RS-3200-24",
      "name": "Hybrid inverter 3200W 24V (RS-3200W/24V)",
      "model": "RS-3200W/24V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 650000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 3200,
        "phase": "Single-phase",
        "battery_voltage": 24,
        "mppt_max_voltage": 500,
        "mppt_min_voltage": 45
      },
      "description": "Type: Hybrid inverter (high frequency), Rated power: 3200 W, Battery: 24 V DC, Phase: Single-phase, Solar charger: MPPT 60 A, PV voltage range: 45-500 V, Lithium battery activation: Yes, Communication port: Yes, Series: RS"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-SPE-2500-24",
      "name": "Hybrid inverter 2500W 24V (SPE-2500W/24V)",
      "model": "SPE-2500W/24V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 550000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 2500,
        "phase": "Single-phase",
        "battery_voltage": 24,
        "mppt_max_voltage": 500,
        "mppt_min_voltage": 45
      },
      "description": "Type: Hybrid inverter (high frequency), Rated power: 2500 W, Battery: 24 V DC, Phase: Single-phase, Solar charger: MPPT 60 A, PV voltage range: 45-500 V, Lithium battery activation: Yes, Communication port: Yes, Series: SPE"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-SPE-4200-24",
      "name": "Hybrid inverter 4200W 24V (SPE-4200W/24V)",
      "model": "SPE-4200W/24V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 870000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 4200,
        "phase": "Single-phase",
        "battery_voltage": 24,
        "mppt_max_voltage": 500,
        "mppt_min_voltage": 45
      },
      "description": "Type: Hybrid inverter (high frequency), Rated power: 4200 W, Battery: 24 V DC, Phase: Single-phase, Solar charger: MPPT 80 A, PV voltage range: 45-500 V, Lithium battery activation: Yes, Communication port: Yes, Series: SPE"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-SPE-6200-48",
      "name": "Hybrid inverter 6200W 48V (SPE-6200W/48V)",
      "model": "SPE-6200W/48V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 1000000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 6200,
        "phase": "Single-phase",
        "battery_voltage": 48,
        "mppt_max_voltage": 500,
        "mppt_min_voltage": 45
      },
      "description": "Type: Hybrid inverter (high frequency), Rated power: 6200 W, Battery: 48 V DC, Phase: Single-phase, Solar charger: MPPT 110 A, PV voltage range: 45-500 V, Lithium battery activation: Yes, Communication port: Yes, Series: SPE"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-RS-10200-48",
      "name": "Hybrid inverter 10200W 48V (RS-10200W/48V)",
      "model": "RS-10200W/48V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 1800000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 10200,
        "phase": "Single-phase",
        "battery_voltage": 48,
        "mppt_max_voltage": 500,
        "mppt_min_voltage": 45
      },
      "description": "Type: Hybrid inverter (high frequency), Rated power: 10200 W, Battery: 48 V DC, Phase: Single-phase, Solar charger: MPPT 160 A, PV voltage range: 45-500 V, Lithium battery activation: Yes, Communication port: Yes, Series: RS"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-RS-13000-48",
      "name": "Hybrid inverter 13000W 48V (RS-13000W/48V)",
      "model": "RS-13000W/48V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 2100000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 13000,
        "phase": "Single-phase",
        "battery_voltage": 48
      },
      "description": "Type: Hybrid inverter (high frequency), Rated power: 13000 W, Battery: 48 V DC, Phase: Single-phase, Lithium battery activation: Yes, Communication port: Yes, Series: RS"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-SGE-12000-48-3P",
      "name": "Hybrid inverter 12000W 48V 3-phase (SGE-12000W/48V)",
      "model": "SGE-12000W/48V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 2150000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 12000,
        "phase": "Three-phase",
        "battery_voltage": 48
      },
      "description": "Type: Hybrid inverter (high frequency), Rated power: 12000 W, Battery: 48 V DC, Phase: Three-phase, Lithium battery activation: Yes, Communication port: Yes, Series: SGE"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-PS-1000-12",
      "name": "Hybrid inverter 1000W 12V (PS-1000W/12V)",
      "model": "PS-1000W/12V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 510000,
      "warrantyMonths": 36,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 1000,
        "phase": "Single-phase",
        "battery_voltage": 12,
        "mppt_max_voltage": 100,
        "mppt_count": 2
      },
      "description": "Type: Hybrid inverter (low frequency), Rated power: 1000 W, Battery: 12 V DC, Phase: Single-phase, Solar charger: Dual MPPT 40 A, PV voltage range: 0-100 V, Lithium battery activation: Yes, Communication port: No, Series: PS"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-PS-2000-24",
      "name": "Hybrid inverter 2000W 24V (PS-2000W/24V)",
      "model": "PS-2000W/24V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 750000,
      "warrantyMonths": 36,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 2000,
        "phase": "Single-phase",
        "battery_voltage": 24,
        "mppt_max_voltage": 150,
        "mppt_min_voltage": 30,
        "mppt_count": 2
      },
      "description": "Type: Hybrid inverter (low frequency), Rated power: 2000 W, Battery: 24 V DC, Phase: Single-phase, Solar charger: Dual MPPT 60 A, PV voltage range: 30-150 V, Lithium battery activation: Yes, Communication port: No, Series: PS"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-PS-3000-24",
      "name": "Hybrid inverter 3000W 24V (PS-3000W/24V)",
      "model": "PS-3000W/24V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 880000,
      "warrantyMonths": 36,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 3000,
        "phase": "Single-phase",
        "battery_voltage": 24,
        "mppt_max_voltage": 150,
        "mppt_min_voltage": 30,
        "mppt_count": 2
      },
      "description": "Type: Hybrid inverter (low frequency), Rated power: 3000 W, Battery: 24 V DC, Phase: Single-phase, Solar charger: Dual MPPT 60 A, PV voltage range: 30-150 V, Lithium battery activation: Yes, Communication port: No, Series: PS"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-PS-6000-48",
      "name": "Hybrid inverter 6000W 48V (PS-6000W/48V)",
      "model": "PS-6000W/48V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 1650000,
      "warrantyMonths": 36,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 6000,
        "phase": "Single-phase",
        "battery_voltage": 48,
        "mppt_max_voltage": 230,
        "mppt_min_voltage": 65,
        "mppt_count": 2
      },
      "description": "Type: Hybrid inverter (low frequency), Rated power: 6000 W, Battery: 48 V DC, Phase: Single-phase, Solar charger: Dual MPPT 60 A, PV voltage range: 65-230 V, Lithium battery activation: Yes, Communication port: No, Series: PS"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-PS-12000-48",
      "name": "Hybrid inverter 12000W 48V (PS-12000W/48V)",
      "model": "PS-12000W/48V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 3100000,
      "warrantyMonths": 36,
      "specValues": {
        "topology": "Hybrid",
        "rated_output_power": 12000,
        "phase": "Single-phase",
        "battery_voltage": 48,
        "mppt_max_voltage": 230,
        "mppt_min_voltage": 65,
        "mppt_count": 2
      },
      "description": "Type: Hybrid inverter (low frequency), Rated power: 12000 W, Battery: 48 V DC, Phase: Single-phase, Solar charger: Dual MPPT 100 A, PV voltage range: 65-230 V, Lithium battery activation: Yes, Communication port: No, Series: PS"
    },
    {
      "categoryKey": "battery",
      "sku": "SUMRY-EB-256V-100AH",
      "name": "2.5 kWh lithium battery 25.6V 100Ah (EB touch screen)",
      "model": "EB-25.6V-100AH",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 1450000,
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 25.6,
        "capacity_ah": 100,
        "usable_energy": 2.56,
        "has_bms": true
      },
      "description": "Chemistry: LiFePO4, Voltage: 25.6 V, Capacity: 100 Ah, Energy: 2.56 kWh, Display: Touch screen, Series: EB"
    },
    {
      "categoryKey": "battery",
      "sku": "SUMRY-EB-256V-200AH",
      "name": "5 kWh lithium battery 25.6V 200Ah (EB touch screen)",
      "model": "EB-25.6V-200AH",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 2500000,
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 25.6,
        "capacity_ah": 200,
        "usable_energy": 5.12,
        "has_bms": true
      },
      "description": "Chemistry: LiFePO4, Voltage: 25.6 V, Capacity: 200 Ah, Energy: 5.12 kWh, Display: Touch screen, Series: EB"
    },
    {
      "categoryKey": "battery",
      "sku": "SUMRY-EB-512V-200AH",
      "name": "10 kWh lithium battery 51.2V 200Ah (EB touch screen)",
      "model": "EB-51.2V-200AH",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 4600000,
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 200,
        "usable_energy": 10.24,
        "has_bms": true
      },
      "description": "Chemistry: LiFePO4, Voltage: 51.2 V, Capacity: 200 Ah, Energy: 10.24 kWh, Display: Touch screen, Series: EB"
    },
    {
      "categoryKey": "battery",
      "sku": "SUMRY-EB-512V-314AH",
      "name": "16 kWh lithium battery 51.2V 314Ah (EB touch screen)",
      "model": "EB-51.2V-314AH",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 6400000,
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 314,
        "usable_energy": 16.08,
        "has_bms": true
      },
      "description": "Chemistry: LiFePO4, Voltage: 51.2 V, Capacity: 314 Ah, Energy: 16.08 kWh, Display: Touch screen, Series: EB"
    },
    {
      "categoryKey": "battery",
      "sku": "SUMRY-EB-512V-335AH",
      "name": "17 kWh lithium battery 51.2V 335Ah (EB touch screen)",
      "model": "EB-51.2V-335AH",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 6600000,
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 335,
        "usable_energy": 17.15,
        "has_bms": true
      },
      "description": "Chemistry: LiFePO4, Voltage: 51.2 V, Capacity: 335 Ah, Energy: 17.15 kWh, Display: Touch screen, Series: EB"
    },
    {
      "categoryKey": "battery",
      "sku": "SUMRY-EB-512V-600AH",
      "name": "30 kWh lithium battery 51.2V 600Ah (EB touch screen)",
      "model": "EB-51.2V-600AH",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 11800000,
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 51.2,
        "capacity_ah": 600,
        "usable_energy": 30.72,
        "has_bms": true
      },
      "description": "Chemistry: LiFePO4, Voltage: 51.2 V, Capacity: 600 Ah, Energy: 30.72 kWh, Display: Touch screen, Series: EB"
    },
    {
      "categoryKey": "battery",
      "sku": "SUMRY-LFP-12V-60AH",
      "name": "Lithium battery 12.8V 60Ah",
      "model": "LiFePO4 12V 60AH",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 470000,
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 12.8,
        "capacity_ah": 60,
        "usable_energy": 0.77,
        "has_bms": true
      },
      "description": "Chemistry: LiFePO4, Voltage: 12.8 V, Capacity: 60 Ah, Energy: 0.77 kWh"
    },
    {
      "categoryKey": "battery",
      "sku": "SUMRY-LFP-12V-100AH",
      "name": "Lithium battery 12.8V 100Ah",
      "model": "LiFePO4 12V 100AH",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 670000,
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 12.8,
        "capacity_ah": 100,
        "usable_energy": 1.28,
        "has_bms": true
      },
      "description": "Chemistry: LiFePO4, Voltage: 12.8 V, Capacity: 100 Ah, Energy: 1.28 kWh"
    },
    {
      "categoryKey": "battery",
      "sku": "SUMRY-LFP-12V-150AH",
      "name": "Lithium battery 12.8V 150Ah",
      "model": "LiFePO4 12V 150AH",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 880000,
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 12.8,
        "capacity_ah": 150,
        "usable_energy": 1.92,
        "has_bms": true,
        "max_discharge_current": 100
      },
      "description": "Chemistry: LiFePO4, Voltage: 12.8 V, Capacity: 150 Ah, Energy: 1.92 kWh, BMS: 100 A"
    },
    {
      "categoryKey": "battery",
      "sku": "SUMRY-LFP-12V-200AH",
      "name": "Lithium battery 12.8V 200Ah",
      "model": "LiFePO4 12V 200AH",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 1200000,
      "warrantyMonths": 60,
      "specValues": {
        "chemistry": "LiFePO4",
        "nominal_voltage": 12.8,
        "capacity_ah": 200,
        "usable_energy": 2.56,
        "has_bms": true,
        "max_discharge_current": 150
      },
      "description": "Chemistry: LiFePO4, Voltage: 12.8 V, Capacity: 200 Ah, Energy: 2.56 kWh, BMS: 150 A"
    },
    {
      "categoryKey": "charge_controller",
      "sku": "SUMRY-MPPT-40A",
      "name": "MPPT charge controller 40A",
      "model": "MPPT 40A",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 180000,
      "warrantyMonths": 12,
      "specValues": {
        "technology": "MPPT",
        "max_charge_current": 40
      },
      "description": "Technology: MPPT, Charge current: 40 A"
    },
    {
      "categoryKey": "charge_controller",
      "sku": "SUMRY-MPPT-60A",
      "name": "MPPT charge controller 60A",
      "model": "MPPT 60A",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 280000,
      "warrantyMonths": 12,
      "specValues": {
        "technology": "MPPT",
        "max_charge_current": 60
      },
      "description": "Technology: MPPT, Charge current: 60 A"
    },
    {
      "categoryKey": "charge_controller",
      "sku": "SUMRY-MPPT-100A",
      "name": "MPPT charge controller 100A",
      "model": "MPPT 100A",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 500000,
      "warrantyMonths": 12,
      "specValues": {
        "technology": "MPPT",
        "max_charge_current": 100
      },
      "description": "Technology: MPPT, Charge current: 100 A"
    },
    {
      "categoryKey": "solar_lighting",
      "sku": "SUMRY-FLOOD-E4-100W",
      "name": "Solar flood light 100W (E4)",
      "model": "E4 100W",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 135000,
      "warrantyMonths": 12,
      "specValues": {
        "light_type": "Floodlight",
        "power": 100
      },
      "description": "Type: Floodlight, Rated power (as listed): 100 W, Model: E4"
    },
    {
      "categoryKey": "solar_lighting",
      "sku": "SUMRY-FLOOD-E6-200W",
      "name": "Solar flood light 200W (E6)",
      "model": "E6 200W",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 195000,
      "warrantyMonths": 12,
      "specValues": {
        "light_type": "Floodlight",
        "power": 200
      },
      "description": "Type: Floodlight, Rated power (as listed): 200 W, Model: E6"
    },
    {
      "categoryKey": "solar_lighting",
      "sku": "SUMRY-FLOOD-E8-300W",
      "name": "Solar flood light 300W (E8)",
      "model": "E8 300W",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 235000,
      "warrantyMonths": 12,
      "specValues": {
        "light_type": "Floodlight",
        "power": 300
      },
      "description": "Type: Floodlight, Rated power (as listed): 300 W, Model: E8"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-RP-1000-12",
      "name": "Backup UPS RP 1000W 12V",
      "model": "RP 1000W 12V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 400000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Off-grid",
        "rated_output_power": 1000,
        "phase": "Single-phase",
        "battery_voltage": 12
      },
      "description": "Type: Backup UPS (inverter charger, no solar input), Rated power: 1000 W, Battery: 12 V DC, Series: RP"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-RP-2000-12",
      "name": "Backup UPS RP 2000W 12V",
      "model": "RP 2000W 12V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 540000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Off-grid",
        "rated_output_power": 2000,
        "phase": "Single-phase",
        "battery_voltage": 12
      },
      "description": "Type: Backup UPS (inverter charger, no solar input), Rated power: 2000 W, Battery: 12 V DC, Series: RP"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-RP-2000-24",
      "name": "Backup UPS RP 2000W 24V",
      "model": "RP 2000W 24V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 540000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Off-grid",
        "rated_output_power": 2000,
        "phase": "Single-phase",
        "battery_voltage": 24
      },
      "description": "Type: Backup UPS (inverter charger, no solar input), Rated power: 2000 W, Battery: 24 V DC, Series: RP"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-RP-3000-12",
      "name": "Backup UPS RP 3000W 12V",
      "model": "RP 3000W 12V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 750000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Off-grid",
        "rated_output_power": 3000,
        "phase": "Single-phase",
        "battery_voltage": 12
      },
      "description": "Type: Backup UPS (inverter charger, no solar input), Rated power: 3000 W, Battery: 12 V DC, Series: RP"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-RP-3000-24",
      "name": "Backup UPS RP 3000W 24V",
      "model": "RP 3000W 24V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 750000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Off-grid",
        "rated_output_power": 3000,
        "phase": "Single-phase",
        "battery_voltage": 24
      },
      "description": "Type: Backup UPS (inverter charger, no solar input), Rated power: 3000 W, Battery: 24 V DC, Series: RP"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-LT-4000-24",
      "name": "Backup UPS LT 4000W 24V",
      "model": "LT 4000W 24V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 950000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Off-grid",
        "rated_output_power": 4000,
        "phase": "Single-phase",
        "battery_voltage": 24
      },
      "description": "Type: Backup UPS (inverter charger, no solar input), Rated power: 4000 W, Battery: 24 V DC, Series: LT, Retail price: not listed"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-LT-8000-96",
      "name": "Backup UPS LT 8000W 96V",
      "model": "LT 8000W 96V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 1350000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Off-grid",
        "rated_output_power": 8000,
        "phase": "Single-phase",
        "battery_voltage": 96
      },
      "description": "Type: Backup UPS (inverter charger, no solar input), Rated power: 8000 W, Battery: 96 V DC, Series: LT, Listed as: LT80000W96V (read as 8000 W), Retail price: not listed"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-LT-10000-96",
      "name": "Backup UPS LT 10000W 96V",
      "model": "LT 10000W 96V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 1650000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Off-grid",
        "rated_output_power": 10000,
        "phase": "Single-phase",
        "battery_voltage": 96
      },
      "description": "Type: Backup UPS (inverter charger, no solar input), Rated power: 10000 W, Battery: 96 V DC, Series: LT, Retail price: not listed"
    },
    {
      "categoryKey": "inverter",
      "sku": "SUMRY-LT-12000-96",
      "name": "Backup UPS LT 12000W 96V",
      "model": "LT 12000W 96V",
      "brand": "SUMRY",
      "supplier": "SUMRY Uganda (Guangdong Sumry Power, Uganda branch)",
      "cost": 1950000,
      "warrantyMonths": 24,
      "specValues": {
        "topology": "Off-grid",
        "rated_output_power": 12000,
        "phase": "Single-phase",
        "battery_voltage": 96
      },
      "description": "Type: Backup UPS (inverter charger, no solar input), Rated power: 12000 W, Battery: 96 V DC, Series: LT, Retail price: not listed"
    }
  ],
  "images": [
    {
      "sku": "SUMRY-NML-1000-12",
      "file": "sumry-16.jpg"
    },
    {
      "sku": "SUMRY-NML-2000-12",
      "file": "sumry-16.jpg"
    },
    {
      "sku": "SUMRY-LS-2000-12",
      "file": "sumry-18.jpg"
    },
    {
      "sku": "SUMRY-LS-3200-24",
      "file": "sumry-18.jpg"
    },
    {
      "sku": "SUMRY-SML-3200-24",
      "file": "sumry-18.jpg"
    },
    {
      "sku": "SUMRY-RS-2200-12",
      "file": "sumry-14l.jpg"
    },
    {
      "sku": "SUMRY-RS-3200-24",
      "file": "sumry-14r.jpg"
    },
    {
      "sku": "SUMRY-SPE-2500-24",
      "file": "sumry-17.jpg"
    },
    {
      "sku": "SUMRY-SPE-4200-24",
      "file": "sumry-17.jpg"
    },
    {
      "sku": "SUMRY-SPE-6200-48",
      "file": "sumry-17.jpg"
    },
    {
      "sku": "SUMRY-PS-1000-12",
      "file": "sumry-15.jpg"
    },
    {
      "sku": "SUMRY-PS-2000-24",
      "file": "sumry-15.jpg"
    },
    {
      "sku": "SUMRY-PS-3000-24",
      "file": "sumry-15.jpg"
    },
    {
      "sku": "SUMRY-PS-6000-48",
      "file": "sumry-15.jpg"
    },
    {
      "sku": "SUMRY-PS-12000-48",
      "file": "sumry-15.jpg"
    },
    {
      "sku": "SUMRY-EB-256V-100AH",
      "file": "sumry-19.jpg"
    },
    {
      "sku": "SUMRY-EB-256V-200AH",
      "file": "sumry-19.jpg"
    },
    {
      "sku": "SUMRY-EB-512V-200AH",
      "file": "sumry-19.jpg"
    },
    {
      "sku": "SUMRY-EB-512V-314AH",
      "file": "sumry-26.jpg"
    },
    {
      "sku": "SUMRY-EB-512V-335AH",
      "file": "sumry-26.jpg"
    },
    {
      "sku": "SUMRY-EB-512V-600AH",
      "file": "sumry-26.jpg"
    },
    {
      "sku": "SUMRY-LFP-12V-60AH",
      "file": "sumry-25.jpg"
    },
    {
      "sku": "SUMRY-LFP-12V-100AH",
      "file": "sumry-25.jpg"
    },
    {
      "sku": "SUMRY-LFP-12V-150AH",
      "file": "sumry-25.jpg"
    },
    {
      "sku": "SUMRY-LFP-12V-200AH",
      "file": "sumry-25.jpg"
    },
    {
      "sku": "SUMRY-MPPT-40A",
      "file": "sumry-22.jpg"
    },
    {
      "sku": "SUMRY-MPPT-60A",
      "file": "sumry-22.jpg"
    },
    {
      "sku": "SUMRY-MPPT-100A",
      "file": "sumry-22.jpg"
    },
    {
      "sku": "SUMRY-FLOOD-E4-100W",
      "file": "sumry-23.jpg"
    },
    {
      "sku": "SUMRY-FLOOD-E6-200W",
      "file": "sumry-23.jpg"
    },
    {
      "sku": "SUMRY-FLOOD-E8-300W",
      "file": "sumry-23.jpg"
    },
    {
      "sku": "SUMRY-RP-1000-12",
      "file": "sumry-24.jpg"
    },
    {
      "sku": "SUMRY-RP-2000-12",
      "file": "sumry-24.jpg"
    },
    {
      "sku": "SUMRY-RP-2000-24",
      "file": "sumry-24.jpg"
    },
    {
      "sku": "SUMRY-RP-3000-12",
      "file": "sumry-24.jpg"
    },
    {
      "sku": "SUMRY-RP-3000-24",
      "file": "sumry-24.jpg"
    },
    {
      "sku": "SUMRY-LT-4000-24",
      "file": "sumry-24.jpg"
    },
    {
      "sku": "SUMRY-LT-8000-96",
      "file": "sumry-24.jpg"
    },
    {
      "sku": "SUMRY-LT-10000-96",
      "file": "sumry-24.jpg"
    },
    {
      "sku": "SUMRY-LT-12000-96",
      "file": "sumry-24.jpg"
    }
  ]
};
