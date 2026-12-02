/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { linesFromDailyWh, PUBLIC_ASSUMPTIONS, summariseAppliances, summariseBill, windowsForHours } from "./lib/estimate";
import { APPLIANCE_GUIDE, searchGuide } from "./lib/applianceGuide";
import { buildCandidates, computeRequirements, DEFAULT_ASSUMPTIONS } from "./lib/sizing";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
type T = ReturnType<typeof convexTest>;

async function registerUser(t: T, email: string) {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email });
    await ctx.db.insert("userProfiles", {
      authSubject: userId, email, displayName: email.split("@")[0], status: "active",
      createdAt: Date.now(), updatedAt: Date.now()
    });
    return { subject: `${userId}|test-session` };
  });
}

const inverterSpecs = {
  topology: "Hybrid", rated_output_power: 3000, rated_output_apparent: 3000, surge_power: 6000,
  surge_duration: 5, phase: "Single-phase", output_voltage: 230, battery_voltage: 48, max_pv_input_power: 8000,
  max_pv_voltage: 450, mppt_min_voltage: 60, mppt_max_voltage: 400, max_pv_current: 27,
  mppt_count: 2, max_charge_current: 60
};
const batterySpecs = {
  chemistry: "LiFePO4", nominal_voltage: 48, capacity_ah: 100, max_discharge_current: 100,
  max_charge_current: 60, recommended_dod: 80, has_bms: true
};
const panelSpecs = {
  rated_power: 550, voc: 49.9, vmp: 41.8, isc: 14, imp: 13.2, voc_temp_coeff: -0.27, max_system_voltage: 1500
};

async function setup(withCatalogue = true) {
  const t = convexTest(schema, modules);
  const owner = await registerUser(t, "owner@acme.ug");
  const { tenantId } = await t.mutation(internal.admin.bootstrapTenant, {
    companyName: "Acme Solar", slug: "acme", adminEmail: "owner@acme.ug"
  });
  const people: Record<string, { subject: string }> = {};
  for (const [email, role] of [
    ["agent@acme.ug", "sales_agent"], ["other@acme.ug", "sales_agent"],
    ["mgr@acme.ug", "sales_manager"], ["tech@acme.ug", "technician"]
  ] as const) {
    people[email] = await registerUser(t, email);
    await t.mutation(internal.admin.grantMembership, { tenantSlug: "acme", email, role });
  }
  // Sales managers and agents see only their chosen brands; give them the brand these tests use.
  await t.run(async (ctx) => {
    for (const m of await ctx.db.query("memberships").collect()) {
      if (m.role === "sales_manager" || m.role === "sales_agent") await ctx.db.patch(m._id, { allowedBrands: ["brand"] });
    }
  });
  const asOwner = t.withIdentity({ subject: owner.subject });
  const as = (email: string) => t.withIdentity({ subject: people[email].subject });

  type SpecValues = Record<string, number | string | boolean>;
  let addProduct: (key: string, sku: string, cost: number, specValues: SpecValues) => Promise<void> = async () => {};
  if (withCatalogue) {
    await asOwner.mutation(api.catalogue.loadStandardCategories, { tenantId });
    const cats = (await asOwner.query(api.catalogue.listCategories, { tenantId })).categories;
    const make = async (key: string, sku: string, cost: number, specValues: Record<string, number | string | boolean>) => {
      const { productId } = await asOwner.mutation(api.products.createProduct, {
        tenantId, categoryId: cats.find((c) => c.key === key)!.id, name: sku, brand: "Brand", model: sku, sku, specValues
      });
      await asOwner.mutation(api.products.setCost, { productId, currency: "UGX", amount: cost });
    };
    addProduct = make;
    await make("inverter", "INV-3K", 2_000_000, inverterSpecs);
    await make("battery", "BAT-4.8", 3_000_000, batterySpecs);
    await make("pv_panel", "PV-550", 500_000, panelSpecs);
    await asOwner.mutation(api.margins.setMarginRule, { tenantId, scope: "default", marginPercent: 25, floorMarginPercent: 10 });
  }
  await asOwner.mutation(api.estimator.updateEstimatorSettings, {
    tenantId, enabled: true, tariffPerKwh: 800, contactPhone: "+256 700 000000"
  });
  return {
    t, tenantId, asOwner, agent: as("agent@acme.ug"), other: as("other@acme.ug"),
    mgr: as("mgr@acme.ug"), tech: as("tech@acme.ug"), people, addProduct
  };
}

const bill = { mode: "bill" as const, units: 300, days: 30, amount: 240_000 };
const applianceInput = {
  mode: "appliances" as const,
  items: [
    { name: "LED bulb", quantity: 5, hoursPerDay: 5 },
    { name: "Refrigerator (medium)", quantity: 1, hoursPerDay: 24 }
  ]
};
const person = { name: "Amina K", phone: "+256 700 111222", location: "Kampala, Ntinda" };

describe("estimate maths", () => {
  test("a bill gives daily units, the rate actually paid and the monthly cost", () => {
    const { summary } = summariseBill({ units: 300, days: 30, amountMinor: 240_000 }, 1000);
    expect(summary.dailyKwh).toBe(10);
    expect(summary.ratePerKwhMinor).toBe(800); // the customer's own rate beats the company tariff
    expect(summary.costPerDayMinor).toBe(8000);
    expect(summary.costPerMonthMinor).toBe(240_000);
  });

  test("a bill without an amount falls back to the company tariff", () => {
    const { summary } = summariseBill({ units: 150, days: 30 }, 800);
    expect(summary.dailyKwh).toBe(5);
    expect(summary.costPerDayMinor).toBe(4000);
  });

  test("appliance energy is quantity x watts x hours", () => {
    const { summary } = summariseAppliances(
      [{ name: "Lights", quantity: 5, powerW: 9, hoursPerDay: 5, currentType: "ac" }], 800
    );
    expect(summary.dailyKwh).toBe(0.23); // 225 Wh
    expect(summary.costPerDayMinor).toBe(180);
  });

  test("part-hours and long hours keep their energy", () => {
    const { summary } = summariseAppliances(
      [{ name: "Router", quantity: 1, powerW: 12, hoursPerDay: 24, currentType: "ac" },
       { name: "Iron", quantity: 1, powerW: 1000, hoursPerDay: 0.5, currentType: "ac" }], null
    );
    expect(summary.dailyKwh).toBe(0.79); // 288 Wh + 500 Wh
    expect(summary.costPerDayMinor).toBeNull();
    expect(windowsForHours(24)).toEqual([{ start: 0, end: 24 }]);
  });
});

describe("appliance guide", () => {
  test("search finds appliances by the words people type", () => {
    expect(searchGuide("fridge")[0].key).toBe("fridge");
    expect(searchGuide("tv")[0].key).toBe("tv");
    expect(searchGuide("borehole")[0].key).toBe("borehole_pump");
    expect(searchGuide("")).toEqual([]);
  });

  test("every guide entry has a valid default size and sane numbers", () => {
    for (const g of APPLIANCE_GUIDE) {
      expect(g.sizes[g.defaultSize]).toBeDefined();
      for (const s of g.sizes) expect(s.powerW).toBeGreaterThan(0);
      expect(g.defaultHours).toBeGreaterThan(0);
      expect(g.defaultHours).toBeLessThanOrEqual(24);
      if (g.duty !== undefined) expect(g.duty).toBeGreaterThan(0);
    }
  });

  test("a fridge on 24 hours counts only its running share", () => {
    const { summary } = summariseAppliances(
      [{ name: "Fridge", quantity: 1, powerW: 150, hoursPerDay: 24, currentType: "ac", duty: 0.4 }], null
    );
    expect(summary.dailyKwh).toBe(1.44);
  });
});

describe("public power check", () => {
  test("is closed until a company switches it on", async () => {
    const t = convexTest(schema, modules);
    expect(await t.query(api.estimator.publicConfig, {})).toEqual({ enabled: false });
    await expect(t.query(api.estimator.recommend, { input: bill, grid: "reliable" })).rejects.toThrow(/not available/);
  });

  test("anyone can read the config and get options without signing in", async () => {
    const { t } = await setup();
    const config = await t.query(api.estimator.publicConfig, {});
    expect(config).toMatchObject({ enabled: true, companyName: "Acme Solar", currency: "UGX", exponent: 0, tariffMinorPerKwh: 800 });
    if (!config.enabled) throw new Error("expected enabled");
    expect(config.appliances.length).toBeGreaterThan(10);

    const result = await t.query(api.estimator.recommend, { input: applianceInput, grid: "unreliable" });
    expect(result.summary.dailyKwh).toBeGreaterThan(0);
    expect(result.summary.costPerMonthMinor).toBeGreaterThan(0);
    expect(result.options.length).toBeGreaterThan(0);
    const first = result.options[0];
    expect(first.components.map((c) => c.role)).toContain("Inverter");
    expect(first.components.every((c) => c.quantity >= 1)).toBe(true);
  });

  test("options show the parts at shop prices, never cost or margin", async () => {
    const { t } = await setup();
    const result = await t.query(api.estimator.recommend, { input: bill, grid: "unreliable" });
    expect(result.options.length).toBeGreaterThan(0);
    // Decided 2026-12-02 (shop prices are public since 2026-12-01): each option totals its parts at
    // the shop price. Cost 2,000,000 + 25% margin = 2,500,000 for the inverter, and so on.
    const hybrid = result.options[0];
    expect(hybrid).toMatchObject({ key: "hybrid_bypass", partsPriceComplete: true });
    const expected = hybrid.components.reduce(
      (sum, c) => sum + c.quantity * { "Solar panels": 625_000, Inverter: 2_500_000, Battery: 3_750_000, "Charge controller": 0 }[c.role],
      0
    );
    expect(hybrid.partsPriceMinor).toBe(expected);
    const optionsJson = JSON.stringify(result.options).toLowerCase();
    for (const word of ["margin", "floor", "costrecord", "listminor", "2000000", "3000000"]) {
      expect(optionsJson).not.toContain(word);
    }
    await t.mutation(api.estimator.submitRequest, { input: bill, grid: "unreliable", optionKey: result.options[0].key, ...person });
    const rows = await t.run((ctx) => ctx.db.query("quoteRequests").collect());
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0].components).toLowerCase()).not.toMatch(/price|margin|floor/);
  });

  test("asks a technician to recommend a system when no option is shown", async () => {
    const { t, tenantId, tech, agent } = await setup(false);
    const result = await t.query(api.estimator.recommend, { input: bill, grid: "none" });
    expect(result.options).toEqual([]);
    await t.mutation(api.estimator.submitRequest, { input: bill, grid: "none", optionKey: "recommendation", ...person });
    const [row] = await t.run((ctx) => ctx.db.query("quoteRequests").collect());
    // With no grid the technician starts from the recommended hybrid system.
    expect(row).toMatchObject({ optionKey: "recommendation", systemType: "hybrid", components: [], status: "new" });

    // Technicians see it to design a system, but do not convert or assign it.
    const forTech = await tech.query(api.leads.listLeads, { tenantId });
    expect(forTech.leads[0]).toMatchObject({ isRecommendation: true });
    expect(forTech).toMatchObject({ canAct: false, canAssign: false });
    await expect(tech.mutation(api.leads.convertLead, { leadId: row._id })).rejects.toThrow();
    // An unassigned agent still sees only their own requests.
    expect((await agent.query(api.leads.listLeads, { tenantId })).leads).toHaveLength(1);
    await expect(
      t.mutation(api.estimator.submitRequest, { input: bill, grid: "none", optionKey: "made_up", ...person })
    ).rejects.toThrow(/Choose one/);
  });

  test("shows no options rather than failing when the catalogue is empty", async () => {
    const { t } = await setup(false);
    const result = await t.query(api.estimator.recommend, { input: bill, grid: "reliable" });
    expect(result.options).toEqual([]);
    expect(result.unavailable.length).toBeGreaterThan(0);
  });

  test("uses the chosen size, the customer's own watts, and accepts appliances not on the list", async () => {
    const { t } = await setup();
    const run = (items: object[]) =>
      t.query(api.estimator.recommend, { input: { mode: "appliances", items: items as never, ratePerKwh: 1000 }, grid: "reliable" });
    // 55 in TV is 120 W typical: 120 W x 4 h = 0.48 kWh.
    const sized = await run([{ name: "Television", guideKey: "tv", size: "55 in", quantity: 1, hoursPerDay: 4 }]);
    expect(sized.summary.dailyKwh).toBe(0.48);
    // The label says 90 W: 90 W x 4 h = 0.36 kWh.
    const own = await run([{ name: "Television", guideKey: "tv", size: "55 in", powerW: 90, quantity: 1, hoursPerDay: 4 }]);
    expect(own.summary.dailyKwh).toBe(0.36);
    // Two TVs of different sizes are fine, and so is something we have never heard of.
    const mixed = await run([
      { name: "Television", guideKey: "tv", size: "32 in", quantity: 1, hoursPerDay: 2 },
      { name: "Television", guideKey: "tv", size: "65 in", quantity: 1, hoursPerDay: 2 },
      { name: "Popcorn machine", powerW: 500, quantity: 1, hoursPerDay: 2 }
    ]);
    expect(mixed.summary.dailyKwh).toBe(1.42); // 0.1 + 0.32 + 1.0
  });

  test("asks for watts on unknown appliances and rejects bad numbers", async () => {
    const { t } = await setup();
    const call = (input: object) => t.query(api.estimator.recommend, { input: input as never, grid: "reliable" });
    await expect(call({ mode: "appliances", items: [{ name: "Death ray", quantity: 1, hoursPerDay: 1 }] })).rejects.toThrow(/watts/);
    await expect(call({ mode: "appliances", items: [{ name: "Death ray", quantity: 1, hoursPerDay: 1, powerW: 999_999 }] })).rejects.toThrow(/power/);
    await expect(call({ mode: "appliances", items: [] })).rejects.toThrow(/at least one/);
    await expect(call({ mode: "appliances", items: [{ name: "LED bulb", quantity: 0, hoursPerDay: 1 }] })).rejects.toThrow(/how many/);
    await expect(call({ mode: "appliances", items: [{ name: "LED bulb", quantity: 1, hoursPerDay: 30 }] })).rejects.toThrow(/hours/);
    await expect(call({ mode: "bill", units: -5, days: 30 })).rejects.toThrow(/Units/);
    await expect(call({ mode: "bill", units: 100, days: 0 })).rejects.toThrow(/days/);
  });

  test("a request needs a valid phone and a real option, and is recomputed on the server", async () => {
    const { t } = await setup();
    const result = await t.query(api.estimator.recommend, { input: bill, grid: "unreliable" });
    const key = result.options[0].key;
    await expect(t.mutation(api.estimator.submitRequest, { input: bill, grid: "unreliable", optionKey: key, ...person, phone: "abc" })).rejects.toThrow(/phone/);
    await expect(t.mutation(api.estimator.submitRequest, { input: bill, grid: "unreliable", optionKey: "free_solar", ...person })).rejects.toThrow(/option/);
    // An option that exists in general but is not offered for this grid answer is refused.
    await expect(t.mutation(api.estimator.submitRequest, { input: bill, grid: "none", optionKey: "bill_saver", ...person })).rejects.toThrow(/not available/);
    const ok = await t.mutation(api.estimator.submitRequest, { input: bill, grid: "unreliable", optionKey: key, ...person });
    expect(ok.ok).toBe(true);
  });

  test("abuse limits: the honeypot is ignored and a phone is capped per day", async () => {
    const { t } = await setup();
    const result = await t.query(api.estimator.recommend, { input: bill, grid: "unreliable" });
    const key = result.options[0].key;
    const submit = () => t.mutation(api.estimator.submitRequest, { input: bill, grid: "unreliable", optionKey: key, ...person });
    await t.mutation(api.estimator.submitRequest, { input: bill, grid: "unreliable", optionKey: key, ...person, website: "http://spam" });
    expect(await t.run((ctx) => ctx.db.query("quoteRequests").collect())).toHaveLength(0);
    await submit(); await submit(); await submit();
    await expect(submit()).rejects.toThrow(/already have your requests/);
    expect(await t.run((ctx) => ctx.db.query("quoteRequests").collect())).toHaveLength(3);
  });

  test("only the company owner changes settings", async () => {
    const { t, tenantId, mgr, agent } = await setup();
    const args = { tenantId, enabled: true, tariffPerKwh: 900 };
    await expect(mgr.mutation(api.estimator.updateEstimatorSettings, args)).rejects.toThrow(/role/);
    await expect(agent.query(api.estimator.getEstimatorSettings, { tenantId })).rejects.toThrow(/role/);
    expect((await mgr.query(api.estimator.getEstimatorSettings, { tenantId })).tariffMinorPerKwh).toBe(800);
    const stranger = t.withIdentity({ subject: (await registerUser(t, "x@x.ug")).subject });
    await expect(stranger.mutation(api.estimator.updateEstimatorSettings, args)).rejects.toThrow();
  });

  test("a WhatsApp number for requests is stored in international form and shown to the public check", async () => {
    const { t, tenantId, asOwner } = await setup();
    await expect(asOwner.mutation(api.estimator.updateEstimatorSettings, { tenantId, enabled: true, tariffPerKwh: 800, whatsappNumber: "12345" }))
      .rejects.toThrow(/country code/);
    await asOwner.mutation(api.estimator.updateEstimatorSettings, { tenantId, enabled: true, tariffPerKwh: 800, whatsappNumber: "0782 872796" });
    expect((await asOwner.query(api.estimator.getEstimatorSettings, { tenantId })).whatsappNumber).toBe("256782872796");
    const config = await t.query(api.estimator.publicConfig, {});
    expect(config.enabled && config.whatsappNumber).toBe("256782872796");
    expect((await t.query(api.upgrades.publicConfig, {})) ).toMatchObject({ whatsappNumber: "256782872796" });
    // Clearing it switches WhatsApp off.
    await asOwner.mutation(api.estimator.updateEstimatorSettings, { tenantId, enabled: true, tariffPerKwh: 800, whatsappNumber: "" });
    const off = await t.query(api.estimator.publicConfig, {});
    expect(off.enabled && off.whatsappNumber).toBeNull();
  });

  test("customer care WhatsApp: its own number, else the requests number, else hidden", async () => {
    const { t, tenantId, asOwner } = await setup();
    const base = { tenantId, enabled: true, tariffPerKwh: 800 };
    await asOwner.mutation(api.estimator.updateEstimatorSettings, { ...base, whatsappNumber: "" });
    expect(await t.query(api.estimator.customerCare, {})).toBeNull();

    // Without its own number, customer care uses the requests number.
    await asOwner.mutation(api.estimator.updateEstimatorSettings, { ...base, whatsappNumber: "0782 872796" });
    expect(await t.query(api.estimator.customerCare, {})).toEqual({ companyName: expect.any(String), whatsapp: "256782872796" });

    await expect(asOwner.mutation(api.estimator.updateEstimatorSettings, { ...base, supportWhatsappNumber: "123" }))
      .rejects.toThrow(/customer care WhatsApp/);
    await asOwner.mutation(api.estimator.updateEstimatorSettings, { ...base, whatsappNumber: "0782 872796", supportWhatsappNumber: "+256 700 111222" });
    expect((await t.query(api.estimator.customerCare, {}))?.whatsapp).toBe("256700111222");
    expect((await asOwner.query(api.estimator.getEstimatorSettings, { tenantId })).supportWhatsappNumber).toBe("256700111222");

    // Saving without the field (older screens) keeps it; an empty value clears it.
    await asOwner.mutation(api.estimator.updateEstimatorSettings, { ...base, whatsappNumber: "0782 872796" });
    expect((await t.query(api.estimator.customerCare, {}))?.whatsapp).toBe("256700111222");
    await asOwner.mutation(api.estimator.updateEstimatorSettings, { ...base, whatsappNumber: "0782 872796", supportWhatsappNumber: "" });
    expect((await t.query(api.estimator.customerCare, {}))?.whatsapp).toBe("256782872796");

    // Closed public side: nothing to show.
    await asOwner.mutation(api.estimator.updateEstimatorSettings, { ...base, enabled: false });
    expect(await t.query(api.estimator.customerCare, {})).toBeNull();
  });
});

describe("recommendations follow the need", () => {
  const smallBill = { mode: "bill" as const, units: 30, days: 30 };
  const bigBill = { mode: "bill" as const, units: 600, days: 30 };
  const part = (o: { components: { role: string; model?: string; quantity: number }[] }, role: string) =>
    o.components.find((c) => c.role === role);

  test("a small home gets the smallest inverter that fits, not whichever sorts first by code", async () => {
    const { t, addProduct } = await setup();
    // "INV-12K" sorts before "INV-3K" alphabetically, which used to make it everyone's answer.
    await addProduct("inverter", "INV-12K", 6_000_000, {
      ...inverterSpecs, rated_output_power: 12000, rated_output_apparent: 12000, surge_power: 24000
    });
    const small = await t.query(api.estimator.recommend, { input: smallBill, grid: "reliable" });
    expect(small.options.length).toBeGreaterThan(0);
    for (const o of small.options) expect(part(o, "Inverter")?.model).toBe("INV-3K");
  });

  test("panel counts grow with the energy used", async () => {
    const { t } = await setup();
    const small = (await t.query(api.estimator.recommend, { input: smallBill, grid: "unreliable" })).options[0];
    const big = (await t.query(api.estimator.recommend, { input: bigBill, grid: "unreliable" })).options[0];
    expect(part(big, "Solar panels")!.quantity).toBeGreaterThan(part(small, "Solar panels")!.quantity);
    expect(big.arrayKw!).toBeGreaterThan(small.arrayKw!);
  });

  test("an unreliable grid never gets a battery-free option; each option says what happens in a power cut", async () => {
    const { t } = await setup();
    const result = await t.query(api.estimator.recommend, { input: bigBill, grid: "unreliable" });
    const keys = result.options.map((o) => o.key);
    expect(keys).not.toContain("bill_saver");
    for (const o of result.options) {
      expect(o.duringOutage).not.toMatch(/switches off/i);
      expect(part(o, "Battery")).toBeDefined();
    }
    const backup = result.options.find((o) => o.key === "backup_power");
    expect(backup).toBeDefined();
    expect(backup!.cutsBill).toBe(false);
    expect(part(backup!, "Solar panels")).toBeUndefined();
  });

  test("the hybrid with daytime bypass is recommended everywhere; solar without a battery never is", async () => {
    const { t } = await setup();
    // Decided 2026-12-02: solar without a battery is no longer offered.
    for (const grid of ["reliable", "unreliable", "none"] as const) {
      const result = await t.query(api.estimator.recommend, { input: bill, grid });
      expect(result.options.map((o) => o.key)).not.toContain("bill_saver");
      expect(result.options[0]).toMatchObject({ recommended: true });
      expect(part(result.options[0], "Battery")).toBeDefined();
      expect(result.options.filter((o) => o.recommended)).toHaveLength(1);
    }
    // A bill is split half by day, half at night: 10 units a day put 5 kWh through the battery
    // (2 × 4.8 kWh at 80% depth), while the panels carry the day directly.
    const grid = (await t.query(api.estimator.recommend, { input: bill, grid: "reliable" })).options[0];
    expect(grid).toMatchObject({ key: "hybrid_bypass", batteryKwh: 9.6 });
    // With no grid or generator behind it, the hybrid holds a full day: a bigger battery.
    const offGrid = (await t.query(api.estimator.recommend, { input: bill, grid: "none" })).options[0];
    expect(offGrid.key).toBe("hybrid_offgrid");
    expect(offGrid.batteryKwh!).toBeGreaterThan(grid.batteryKwh!);
  });

  test("a charge controller (MPPT) system is shown beside the hybrid, with a bigger battery and a higher price", async () => {
    const { t, addProduct } = await setup();
    await addProduct("inverter", "OFF-3K", 1_500_000, {
      topology: "Off-grid", rated_output_power: 3000, rated_output_apparent: 3000, surge_power: 6000, surge_duration: 5,
      phase: "Single-phase", output_voltage: 230, battery_voltage: 48, max_charge_current: 60
    });
    await addProduct("charge_controller", "MPPT-60", 400_000, { technology: "MPPT", max_charge_current: 60, battery_voltage: 48 });
    const result = await t.query(api.estimator.recommend, { input: bill, grid: "reliable" });
    expect(result.options.map((o) => o.key)).toEqual(["hybrid_bypass", "mppt_system"]);
    const [hybrid, mppt] = result.options;
    // No bypass: the battery holds the whole day (3 × 4.8 kWh), on an off-grid inverter with MPPT controllers.
    expect(mppt.batteryKwh).toBe(14.4);
    expect(part(mppt, "Inverter")!.model).toBe("OFF-3K");
    expect(part(mppt, "Charge controller")).toMatchObject({ model: "MPPT-60", quantity: 2 });
    expect(part(hybrid, "Charge controller")).toBeUndefined();
    expect(part(mppt, "Solar panels")!.quantity).toBeGreaterThanOrEqual(part(hybrid, "Solar panels")!.quantity);
    expect(mppt.partsPriceMinor!).toBeGreaterThan(hybrid.partsPriceMinor!);
    expect(mppt.recommended).toBe(false);
  });

  test("fully priced designs lead: a battery in stock, then one unit before two, then the cheapest; 51.2 V lithium fits 48 V", async () => {
    const { t, addProduct, asOwner, tenantId } = await setup();
    // Lithium batteries are rated by their cells: 51.2 V runs on a 48 V bus. This one is cheaper per kWh.
    await addProduct("battery", "LI-5.12", 1_000_000, { ...batterySpecs, nominal_voltage: 51.2, capacity_ah: 100 });
    // A lead-acid battery, cheaper still, is never used by the energy check (decided 2026-12-02).
    await addProduct("battery", "GEL-2.4", 100_000, { ...batterySpecs, chemistry: "Gel lead-acid", nominal_voltage: 48, capacity_ah: 50 });
    // Two of these are cheapest for the night (5 kWh at 80% depth needs 6.6 kWh)…
    const hybrid = (await t.query(api.estimator.recommend, { input: bill, grid: "reliable" })).options[0];
    expect(part(hybrid, "Battery")).toMatchObject({ model: "LI-5.12", quantity: 2 });
    expect(hybrid.partsPriceComplete).toBe(true);
    // …but one battery that holds it all comes first, even at a higher price (decided 2026-12-02).
    await addProduct("battery", "LI-10", 3_000_000, { ...batterySpecs, nominal_voltage: 51.2, capacity_ah: 200, max_discharge_current: 200 });
    const single = (await t.query(api.estimator.recommend, { input: bill, grid: "reliable" })).options[0];
    expect(part(single, "Battery")).toMatchObject({ model: "LI-10", quantity: 1 });

    // Stock decides first (decided 2026-12-02): the single battery is out of stock, so two of a
    // battery that is in stock lead; once the single battery arrives it leads again.
    const idOf = (sku: string) => t.run(async (ctx) => (await ctx.db.query("products").withIndex("by_tenant_sku", (q) => q.eq("tenantId", tenantId).eq("sku", sku)).unique())!._id);
    const { warehouseId } = await asOwner.mutation(api.settings.createWarehouse, { tenantId, name: "Main", code: "MAIN" });
    await asOwner.mutation(api.stock.receiveStock, { tenantId, productId: await idOf("LI-5.12"), warehouseId, quantity: 3 });
    const inStock = (await t.query(api.estimator.recommend, { input: bill, grid: "reliable" })).options[0];
    expect(part(inStock, "Battery")).toMatchObject({ model: "LI-5.12", quantity: 2 });
    await asOwner.mutation(api.stock.receiveStock, { tenantId, productId: await idOf("LI-10"), warehouseId, quantity: 1 });
    const arrived = (await t.query(api.estimator.recommend, { input: bill, grid: "reliable" })).options[0];
    expect(part(arrived, "Battery")).toMatchObject({ model: "LI-10", quantity: 1 });
  });

  test("one request can ask about several options; the response starts from them with catalogue prices", async () => {
    const { t, asOwner, addProduct } = await setup();
    await addProduct("inverter", "OFF-3K", 1_500_000, {
      topology: "Off-grid", rated_output_power: 3000, rated_output_apparent: 3000, surge_power: 6000, surge_duration: 5,
      phase: "Single-phase", output_voltage: 230, battery_voltage: 48, max_charge_current: 60
    });
    await addProduct("charge_controller", "MPPT-60", 400_000, { technology: "MPPT", max_charge_current: 60, battery_voltage: 48 });
    const result = await t.query(api.estimator.recommend, { input: bill, grid: "reliable" });
    expect(result.options.map((o) => o.key)).toEqual(["hybrid_bypass", "mppt_system"]);
    // Decided 2026-12-02: the customer adds each option they like and sends once.
    await t.mutation(api.estimator.submitRequest, {
      input: bill, grid: "reliable", optionKey: "hybrid_bypass", optionKeys: ["hybrid_bypass", "mppt_system", "recommendation"], ...person
    });
    const [row] = await t.run((ctx) => ctx.db.query("quoteRequests").collect());
    expect(row.optionKey).toBe("hybrid_bypass");
    expect(row.moreOptions!.map((o) => o.key)).toEqual(["mppt_system", "recommendation"]);
    expect(row.moreOptions![0].partsPriceMinor).toBe(result.options[1].partsPriceMinor);
    // The response starts from what they chose: catalogue parts with their total at list price.
    const starting = await asOwner.query(api.responses.startingOptions, { leadId: row._id });
    expect(starting.map((o) => [o.source, o.priceMinor])).toEqual([
      ["customer", result.options[0].partsPriceMinor],
      ["customer", result.options[1].partsPriceMinor]
    ]);
    expect(starting[0].components.every((c) => c.productId !== null)).toBe(true);
    await expect(t.mutation(api.estimator.submitRequest, {
      input: bill, grid: "reliable", optionKey: "hybrid_bypass", optionKeys: ["hybrid_bypass", "made_up"], ...person, phone: "+256 700 999999"
    })).rejects.toThrow(/Choose one/);
  });

  test("a 'recommend for me' request starts the response from the app's recommended design", async () => {
    const { t, asOwner } = await setup();
    const result = await t.query(api.estimator.recommend, { input: bill, grid: "unreliable" });
    await t.mutation(api.estimator.submitRequest, { input: bill, grid: "unreliable", optionKey: "recommendation", ...person });
    const [row] = await t.run((ctx) => ctx.db.query("quoteRequests").collect());
    const [first, ...rest] = await asOwner.query(api.responses.startingOptions, { leadId: row._id });
    expect(rest).toEqual([]);
    expect(first).toMatchObject({ source: "app", priceMinor: result.options[0].partsPriceMinor });
    expect(first.title).not.toMatch(/recommended/i);
    expect(first.components.map((c) => c.quantity)).toEqual(result.options[0].components.map((c) => c.quantity));
  });

  test("two goals that need identical hardware are shown once", async () => {
    const { t } = await setup();
    const result = await t.query(api.estimator.recommend, { input: smallBill, grid: "unreliable" });
    const signatures = result.options.map((o) => o.components.map((c) => `${c.role}:${c.model}:${c.quantity}`).join("|"));
    expect(new Set(signatures).size).toBe(signatures.length);
  });
});

describe("signed-in customer quote requests", () => {
  test("uses the customer account name and phone without asking for identity fields", async () => {
    const c = await setup();
    const customer = await registerUser(c.t, "amina@example.com");
    const customerProfile = await c.t.run(async (ctx) => {
      const authSubject = customer.subject.split("|")[0];
      return await ctx.db.query("userProfiles").withIndex("by_auth_subject", (q) => q.eq("authSubject", authSubject)).unique();
    });
    if (!customerProfile) throw new Error("missing profile");
    await c.t.run(async (ctx) => {
      await ctx.db.insert("customerAccounts", {
        tenantId: c.tenantId, userId: customerProfile._id, name: "Amina Customer", phone: "+256 700 111222", createdAt: Date.now()
      });
    });
    const signedIn = c.t.withIdentity({ subject: customer.subject });
    const result = await signedIn.query(api.estimator.recommend, { input: bill, grid: "unreliable" });
    await signedIn.mutation(api.estimator.submitRequest, {
      input: bill, grid: "unreliable", optionKey: result.options[0].key, location: "Kampala, Ntinda"
    });
    const rows = await c.t.run((ctx) => ctx.db.query("quoteRequests").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "Amina Customer", phone: "+256 700 111222", email: "amina@example.com",
      location: "Kampala, Ntinda", customerAccountId: expect.anything()
    });
  });
});

describe("staff leads", () => {
  async function withLead() {
    const c = await setup();
    const result = await c.t.query(api.estimator.recommend, { input: applianceInput, grid: "unreliable" });
    await c.t.mutation(api.estimator.submitRequest, {
      input: applianceInput, grid: "unreliable", optionKey: result.options[0].key, ...person
    });
    return c;
  }

  test("everyone sees every request; only managers assign them", async () => {
    const { mgr, agent, other, tenantId } = await withLead();
    const all = await mgr.query(api.leads.listLeads, { tenantId });
    expect(all.canAssign).toBe(true);
    expect(all.leads).toHaveLength(1);
    expect(all.leads[0]).toMatchObject({ name: "Amina K", status: "new", location: "Kampala, Ntinda" });
    // Every role sees every request, so whoever is free can answer it.
    expect((await agent.query(api.leads.listLeads, { tenantId })).leads).toHaveLength(1);

    const agentUser = (await mgr.query(api.leads.listAssignees, { tenantId })).find((a) => a.name === "agent")!;
    await mgr.mutation(api.leads.assignLead, { leadId: all.leads[0].id, assigneeUserId: agentUser.userId as never });
    expect((await agent.query(api.leads.listLeads, { tenantId })).leads[0].assignedToMe).toBe(true);
    expect((await other.query(api.leads.listLeads, { tenantId })).leads).toHaveLength(1);
    await expect(
      agent.mutation(api.leads.assignLead, { leadId: all.leads[0].id, assigneeUserId: agentUser.userId as never })
    ).rejects.toThrow(/role/);
  });

  test("converting creates a customer, site and completed assessment that can be sized", async () => {
    const { mgr, agent, other, tenantId } = await withLead();
    const lead = (await mgr.query(api.leads.listLeads, { tenantId })).leads[0];
    const agentUser = (await mgr.query(api.leads.listAssignees, { tenantId })).find((a) => a.name === "agent")!;
    await mgr.mutation(api.leads.assignLead, { leadId: lead.id, assigneeUserId: agentUser.userId as never });

    await expect(other.mutation(api.leads.convertLead, { leadId: lead.id })).rejects.toThrow(/not found/);
    const { assessmentId, customerId } = await agent.mutation(api.leads.convertLead, { leadId: lead.id });
    await expect(agent.mutation(api.leads.convertLead, { leadId: lead.id })).rejects.toThrow(/already converted/);

    // The agent owns the new customer and the staff sizing flow works from it unchanged.
    const customers = await agent.query(api.customers.listCustomers, { tenantId });
    expect(JSON.stringify(customers)).toContain(customerId);
    const { status } = await agent.mutation(api.sizing.runSizing, {
      assessmentId, assumptions: { ...DEFAULT_ASSUMPTIONS, solarResourceSource: "Survey" }
    });
    expect(["ok", "no_candidates", "blocked"]).toContain(status);
    expect((await mgr.query(api.leads.listLeads, { tenantId })).leads[0]).toMatchObject({ status: "converted" });
  });

  test("a request can be closed and then cannot be assigned", async () => {
    const { mgr, tenantId } = await withLead();
    const lead = (await mgr.query(api.leads.listLeads, { tenantId })).leads[0];
    await mgr.mutation(api.leads.closeLead, { leadId: lead.id });
    const agentUser = (await mgr.query(api.leads.listAssignees, { tenantId })).find((a) => a.name === "agent")!;
    await expect(
      mgr.mutation(api.leads.assignLead, { leadId: lead.id, assigneeUserId: agentUser.userId as never })
    ).rejects.toThrow(/finished/);
  });
});

describe("charging and battery rules (decided 2026-12-02)", () => {
  test("parts in stock come first: a dearer inverter in stock beats a cheaper one that is not", async () => {
    const { t, asOwner, addProduct, tenantId } = await setup();
    await addProduct("inverter", "INV-STOCKED", 2_400_000, inverterSpecs);
    const idOf = (sku: string) => t.run(async (ctx) => (await ctx.db.query("products").withIndex("by_tenant_sku", (q) => q.eq("tenantId", tenantId).eq("sku", sku)).unique())!._id);
    const pick = async () => (await t.query(api.estimator.recommend, { input: bill, grid: "reliable" })).options[0].components.find((c) => c.role === "Inverter")!.model;
    expect(await pick()).toBe("INV-3K");
    const { warehouseId } = await asOwner.mutation(api.settings.createWarehouse, { tenantId, name: "Main", code: "MAIN" });
    await asOwner.mutation(api.stock.receiveStock, { tenantId, productId: await idOf("INV-STOCKED"), warehouseId, quantity: 2 });
    expect(await pick()).toBe("INV-STOCKED");
  });

  test("a lithium battery without a usable % counts as 80% (lead-acid stays at 50%)", () => {
    const item = (id: string, categoryKey: string, specValues: Record<string, number | string | boolean>) =>
      ({ id, sku: id, name: id, categoryKey, specSchemaVersion: 1, specValues });
    const { recommended_dod: _dod, ...noDod } = batterySpecs;
    const catalogue = [
      item("INV", "inverter", inverterSpecs),
      item("PV", "pv_panel", panelSpecs),
      item("LI", "battery", noDod),
      item("GEL", "battery", { ...noDod, chemistry: "Gel lead-acid" })
    ];
    const inputs = { systemType: "hybrid" as const, batteryShareOfDay: 0.5, lines: linesFromDailyWh(10_000) };
    const req = computeRequirements(inputs, PUBLIC_ASSUMPTIONS);
    const batteriesFor = (id: string) =>
      buildCandidates(inputs, req, PUBLIC_ASSUMPTIONS, catalogue.filter((c) => c.categoryKey !== "battery" || c.id === id)).candidates[0];
    // 5 kWh from the battery: 6.6 kWh of lithium at 80% (2 × 4.8 kWh), 10.5 kWh of lead-acid at 50% (3 × 4.8 kWh).
    const li = batteriesFor("LI");
    expect(li.counts.batteries).toBe(2);
    expect(li.checks.find((c) => c.id === "battery_dod")!.detail).toMatch(/80% was assumed for lithium/);
    expect(batteriesFor("GEL").counts.batteries).toBe(3);
  });

  test("the hybrid battery is half the charge controller system's, and the panels refill 80% of it in 2.5 h (3 h for MPPT)", async () => {
    const { t, addProduct } = await setup();
    await addProduct("inverter", "OFF-3K", 1_500_000, {
      topology: "Off-grid", rated_output_power: 3000, rated_output_apparent: 3000, surge_power: 6000, surge_duration: 5,
      phase: "Single-phase", output_voltage: 230, battery_voltage: 48, max_charge_current: 60
    });
    await addProduct("charge_controller", "MPPT-60", 400_000, { technology: "MPPT", max_charge_current: 60, battery_voltage: 48 });
    const [hybrid, mppt] = (await t.query(api.estimator.recommend, { input: bill, grid: "reliable" })).options;
    expect([hybrid.key, mppt.key]).toEqual(["hybrid_bypass", "mppt_system"]);
    expect(hybrid.chargeHours!).toBeLessThanOrEqual(2.5);
    expect(mppt.chargeHours!).toBeLessThanOrEqual(3);
    // 80% of the battery, panels at 75% of their rating: the panel count is rounded up to meet it.
    const panelsWp = (o: typeof hybrid) => o.arrayKw! * 1000;
    expect((0.8 * hybrid.batteryKwh! * 1000) / (panelsWp(hybrid) * 0.75)).toBeLessThanOrEqual(2.5);
    // Half the day's use for the hybrid against the whole day for MPPT: the sizing requirement halves.
    const sizing = (systemType: "hybrid" | "off_grid", extra: object) =>
      computeRequirements({ systemType, lines: linesFromDailyWh(10_000), ...extra }, PUBLIC_ASSUMPTIONS).batteryDeliveredWh;
    expect(sizing("hybrid", { batteryShareOfDay: 0.5 })).toBeCloseTo(sizing("off_grid", { autonomyDays: 1, chargeController: true })! / 2, 0);
  });
});
