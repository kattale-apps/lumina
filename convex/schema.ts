import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/** A part of a solar option a customer asked about, as stored with their request. */
export const requestComponent = v.object({
  role: v.string(),
  name: v.string(),
  brand: v.optional(v.string()),
  model: v.optional(v.string()),
  quantity: v.number(),
  detail: v.optional(v.string()),
  // Some of this part’s figures were safe estimates, pending technician verification.
  estimated: v.optional(v.boolean()),
  // The catalogue product, so staff can price the request.
  productId: v.optional(v.id("products"))
});

export const appRole = v.union(
  v.literal("super_admin"),
  v.literal("brand_manager"),
  // A distributor or supplier: holds stock of one or more brands in their own warehouses or shops
  // and offers it to the app at their own cost price. The super admin sets the shop price.
  v.literal("distributor"),
  // A reseller: supplies like a distributor (own brands, cost price, stock and warehouses, which the
  // super admin can assign orders to) and also buys from the app at the source price in the
  // Sourcing shop (convex/sourcing.ts). Their cost never sets the public shop price.
  v.literal("reseller"),
  // A stock financier: a friend of one reseller shop who buys stock that the shop sells for them
  // (Stock Finance, convex/stockFinanceAdmin.ts). Only the shop invites them; they see only their
  // own shop and units, never staff pages.
  v.literal("stock_financier"),
  v.literal("inventory_admin"),
  v.literal("sales_manager"),
  v.literal("technician"),
  v.literal("sales_agent")
);

export const specFieldType = v.union(
  v.literal("number"),
  v.literal("text"),
  v.literal("boolean"),
  v.literal("choice")
);

/**
 * One typed specification a product in a category can carry. `key` and
 * `type` never change once created, so stored product values stay valid.
 */
export const specField = v.object({
  key: v.string(),
  label: v.string(),
  type: specFieldType,
  // Explicit unit for number fields, e.g. "V", "A", "Wp", "kWh".
  unit: v.optional(v.string()),
  options: v.optional(v.array(v.string())),
  required: v.boolean(),
  // Compatibility and sizing checks need this value; missing means "cannot validate".
  critical: v.boolean(),
  retired: v.boolean()
});

export const customerType = v.union(
  v.literal("residential"),
  v.literal("commercial"),
  v.literal("institutional"),
  v.literal("agricultural"),
  v.literal("industrial")
);

/** One appliance line in an assessment. Power is in watts, schedule in whole hours of the day. */
export const assessmentLine = v.object({
  name: v.string(),
  applianceId: v.optional(v.id("appliances")),
  quantity: v.number(),
  powerW: v.number(),
  powerSource: v.union(v.literal("nameplate"), v.literal("measured"), v.literal("estimate")),
  powerFactor: v.optional(v.number()),
  surgeW: v.optional(v.number()),
  // Only where rated input is not continuous consumption; needs a justification.
  dutyFactor: v.optional(v.number()),
  dutyJustification: v.optional(v.string()),
  currentType: v.union(v.literal("ac"), v.literal("dc")),
  critical: v.boolean(),
  // Half-open hour windows [start, end) within one day, 0 to 24.
  windows: v.array(v.object({ start: v.number(), end: v.number() }))
});

export const assessmentInputs = v.object({
  systemType: v.union(
    v.literal("off_grid"),
    v.literal("hybrid"),
    v.literal("grid_tied"),
    v.literal("backup_only")
  ),
  backupHours: v.optional(v.number()),
  autonomyDays: v.optional(v.number()),
  criticalCircuits: v.optional(v.string()),
  // A commercial constraint only; it never substitutes for technical sizing.
  budget: v.optional(v.object({ currency: v.string(), amountMinor: v.number() })),
  notes: v.optional(v.string()),
  lines: v.array(assessmentLine)
});

export const quotationStatus = v.union(
  v.literal("draft"),
  v.literal("illustrative"),
  v.literal("submitted_for_technical_review"),
  v.literal("under_technical_review"),
  v.literal("revision_required"),
  v.literal("rejected"),
  v.literal("pending_commercial_approval"),
  v.literal("ready_for_official_issue"),
  v.literal("officially_issued"),
  v.literal("expired"),
  v.literal("withdrawn")
);

/**
 * One quoted line, with the price and product specification snapshot taken when
 * the revision was written. `floorUnitMinor` is a protected figure: it is never
 * sent to the browser.
 */
export const quotationLine = v.object({
  kind: v.union(v.literal("product"), v.literal("service")),
  productId: v.optional(v.id("products")),
  sku: v.optional(v.string()),
  description: v.string(),
  quantity: v.number(),
  unitListMinor: v.number(),
  unitPriceMinor: v.number(),
  floorUnitMinor: v.optional(v.number()),
  specSchemaVersion: v.optional(v.number()),
  specValues: v.optional(v.record(v.string(), v.union(v.number(), v.string(), v.boolean()))),
  warrantyMonths: v.optional(v.number())
});

/** A solar system that is already installed, as nameplate ratings typed in by an agent or the owner. */
/** The agent a public request's WhatsApp button goes to (agents take turns). */
export const whatsappRoute = v.object({
  number: v.string(),
  name: v.string(),
  userId: v.optional(v.id("userProfiles"))
});

/** WhatsApp follow-up of a public request, tracked in the app. */
const whatsappTracking = {
  whatsappTo: v.optional(whatsappRoute),
  // When the customer tapped "Send on WhatsApp".
  whatsappOpenedAt: v.optional(v.number()),
  // When a staff member recorded that they replied on WhatsApp, and who.
  whatsappRepliedAt: v.optional(v.number()),
  whatsappRepliedBy: v.optional(v.id("userProfiles"))
};

export const existingSystem = v.object({
  systemType: v.union(
    v.literal("off_grid"),
    v.literal("hybrid"),
    v.literal("grid_tied"),
    v.literal("backup_only")
  ),
  // Nominal battery bank voltage, e.g. 12, 24 or 48.
  systemVoltage: v.optional(v.number()),
  inverter: v.optional(
    v.object({
      ratedW: v.number(),
      surgeW: v.optional(v.number()),
      // True when the panels plug straight into the inverter.
      hasSolarInput: v.boolean(),
      maxPvPowerW: v.optional(v.number()),
      maxPvVoltage: v.optional(v.number()),
      mpptMinVoltage: v.optional(v.number()),
      maxPvCurrentA: v.optional(v.number()),
      maxChargeA: v.optional(v.number())
    })
  ),
  controller: v.optional(
    v.object({
      technology: v.union(v.literal("MPPT"), v.literal("PWM")),
      maxChargeA: v.number(),
      maxPvVoltage: v.optional(v.number()),
      maxPvPowerW: v.optional(v.number())
    })
  ),
  panels: v.optional(
    v.object({
      count: v.number(),
      wp: v.number(),
      voc: v.optional(v.number()),
      vmp: v.optional(v.number()),
      isc: v.optional(v.number()),
      perString: v.optional(v.number())
    })
  ),
  batteries: v.optional(
    v.object({
      count: v.number(),
      nominalV: v.number(),
      ah: v.number(),
      chemistry: v.union(v.literal("lithium"), v.literal("lead_acid"), v.literal("unknown")),
      ageYears: v.optional(v.number())
    })
  )
});

/** What the owner of an existing system wants from an upgrade. */
export const upgradeNeeds = v.object({
  goals: v.array(
    v.union(v.literal("battery"), v.literal("panels"), v.literal("inverter"), v.literal("swaps"), v.literal("repair"))
  ),
  dailyKwh: v.optional(v.number()),
  peakLoadW: v.optional(v.number()),
  backupHours: v.optional(v.number()),
  backupLoadW: v.optional(v.number()),
  // "repair": the parts that are faulty or no longer work as well, and the owner's description.
  faultyParts: v.optional(
    v.array(v.union(v.literal("battery"), v.literal("panels"), v.literal("inverter"), v.literal("controller")))
  ),
  faultNote: v.optional(v.string())
});

/** One lesson of a Sales Academy module. `body` is plain text with simple headings and bullets. */
export const academyLesson = v.object({
  key: v.string(),
  title: v.string(),
  body: v.string(),
  videoUrl: v.optional(v.string())
});

/** One quiz question. `correctIndex` never leaves the server for learners. */
export const academyQuestion = v.object({
  key: v.string(),
  prompt: v.string(),
  options: v.array(v.string()),
  correctIndex: v.number(),
  explanation: v.optional(v.string())
});

export default defineSchema({
  ...authTables,

  // Two-step sign-in (data protection impact assessment, action 7): a super admin's or brand
  // manager's session works only after a one-time code sent to their login is confirmed.
  twoStepChecks: defineTable({
    sessionId: v.id("authSessions"),
    userId: v.id("userProfiles"),
    login: v.string(),
    // SHA-256 of the code with the session id; the code itself is never stored.
    codeHash: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
    attempts: v.number(),
    verifiedAt: v.optional(v.number()),
    createdAt: v.number()
  }).index("by_session", ["sessionId"]),

  tenants: defineTable({
    name: v.string(),
    slug: v.string(),
    defaultCurrency: v.string(),
    supportedCurrencies: v.array(v.string()),
    status: v.union(v.literal("active"), v.literal("suspended")),
    // Added to the brand manager's distribution price to give resellers their source price
    // (convex/sourcing.ts). Unset means 5%. Separate from the public shop's margin rules.
    sourceMarginPercent: v.optional(v.number()),
    createdAt: v.number(),
    createdBy: v.string()
  })
    .index("by_slug", ["slug"])
    .index("by_status", ["status"]),

  userProfiles: defineTable({
    // Stable Convex Auth user ID, not the session-specific JWT subject.
    authSubject: v.string(),
    email: v.optional(v.string()),
    displayName: v.string(),
    status: v.union(v.literal("active"), v.literal("disabled")),
    // Filled in by the person on their profile page.
    phone: v.optional(v.string()),
    // A face photo, cropped square; also printed on Academy certificates.
    photoStorageId: v.optional(v.id("_storage")),
    // Set once the person has saved their own profile, so sign-in never overwrites their name.
    profileUpdatedAt: v.optional(v.number()),
    // Language chosen for the public pages and the Academy (a code from convex/lib/languages.ts).
    language: v.optional(v.string()),
    // Set on a new account until the code sent to its email or phone is typed (convex/lib/accountSetup.ts).
    pendingVerification: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number()
  })
    .index("by_auth_subject", ["authSubject"])
    .index("by_photo", ["photoStorageId"])
    .index("by_email", ["email"])
    .index("by_pending", ["pendingVerification"]),

  // Sign-up and password reset codes sent, per email or number, for the send limit (convex/verification.ts).
  codeSends: defineTable({
    identifier: v.string(),
    sentAt: v.number()
  }).index("by_identifier", ["identifier", "sentAt"]),

  // Staff invited by email before they have an account. Signing up with that email gives the access.
  staffInvites: defineTable({
    tenantId: v.id("tenants"),
    email: v.string(),
    role: appRole,
    // Who the new member will report to (set when a brand manager invites someone to their team).
    managerUserId: v.optional(v.id("userProfiles")),
    createdAt: v.number(),
    createdBy: v.string(),
    acceptedAt: v.optional(v.number())
  })
    .index("by_email", ["email"])
    .index("by_tenant", ["tenantId"]),

  memberships: defineTable({
    tenantId: v.id("tenants"),
    userId: v.id("userProfiles"),
    role: appRole,
    status: v.union(v.literal("active"), v.literal("invited"), v.literal("suspended")),
    // Who they report to: a sales agent to a sales manager or brand manager; a sales manager or
    // technician in a brand team to their brand manager. That manager sees their work.
    managerUserId: v.optional(v.id("userProfiles")),
    // The product brands they may see, as brand keys (lower case). A brand manager sees exactly
    // these (none until chosen); a team member is narrowed within their brand manager's brands.
    // Unset outside a brand team: Lumina only for sales staff (an agent follows their manager).
    allowedBrands: v.optional(v.array(v.string())),
    // Sales staff in a brand team whom their brand manager lets edit their brands' products.
    canEditCatalogue: v.optional(v.boolean()),
    // A finance agent (set only by the super admin): handles Stock Finance wallet withdrawals,
    // and marks top-ups and stock purchases received until payment providers are connected.
    financeAgent: v.optional(v.boolean()),
    // A stock financier their shop has paused: they keep what they own but cannot buy more.
    financierPaused: v.optional(v.boolean()),
    createdAt: v.number(),
    createdBy: v.string()
  })
    .index("by_user", ["userId"])
    .index("by_tenant", ["tenantId"])
    .index("by_user_tenant", ["userId", "tenantId"])
    .index("by_tenant_role", ["tenantId", "role"])
    .index("by_tenant_manager", ["tenantId", "managerUserId"]),

  productCategories: defineTable({
    tenantId: v.id("tenants"),
    // Stable identifier, e.g. "pv_panel". Unique within the company.
    key: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    status: v.union(v.literal("active"), v.literal("archived")),
    specFields: v.array(specField),
    // Bumped on every specification change so snapshots can cite the definition used.
    schemaVersion: v.number(),
    createdAt: v.number(),
    createdBy: v.string(),
    updatedAt: v.number()
  })
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_key", ["tenantId", "key"]),

  products: defineTable({
    tenantId: v.id("tenants"),
    categoryId: v.id("productCategories"),
    name: v.string(),
    brand: v.string(),
    // Who the company buys it from, when that differs from the brand (e.g. Deye bought from Battery World).
    supplier: v.optional(v.string()),
    model: v.string(),
    // Stock-keeping unit, unique within the company.
    sku: v.string(),
    warrantyMonths: v.optional(v.number()),
    description: v.optional(v.string()),
    specValues: v.record(v.string(), v.union(v.number(), v.string(), v.boolean())),
    // Version of the category specification these values were entered against.
    specSchemaVersion: v.number(),
    status: v.union(v.literal("active"), v.literal("archived")),
    // Deleted by a brand manager: off sale and gone from every brand view; only admins still see it.
    discontinued: v.optional(v.object({ at: v.number(), byUserId: v.id("userProfiles"), byName: v.string() })),
    // A selling price set by an administrator; when present it replaces cost plus margin.
    fixedPrice: v.optional(v.object({ amountMinor: v.number(), currency: v.string(), setAt: v.number(), setBy: v.string() })),
    createdAt: v.number(),
    createdBy: v.string(),
    updatedAt: v.number()
  })
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_sku", ["tenantId", "sku"])
    .index("by_category", ["categoryId"]),

  // Append-only, effective-dated base costs. Admin-visible only.
  costRecords: defineTable({
    tenantId: v.id("tenants"),
    productId: v.id("products"),
    currency: v.string(),
    amountMinor: v.number(),
    effectiveFrom: v.number(),
    // Where the price came from, e.g. a supplier price list or "Bulk update +5%".
    source: v.optional(v.string()),
    createdAt: v.number(),
    createdBy: v.string()
  }).index("by_product_effective", ["productId", "effectiveFrom"]),

  // Cost-plus-margin rules. The most specific rule wins: product, category, then default.
  marginRules: defineTable({
    tenantId: v.id("tenants"),
    scope: v.union(v.literal("default"), v.literal("category"), v.literal("product")),
    categoryId: v.optional(v.id("productCategories")),
    productId: v.optional(v.id("products")),
    // Target margin added on top of cost, in basis points (1% = 100).
    marginBps: v.number(),
    // Lowest margin any discount may reach. Enforced server-side when quoting.
    floorMarginBps: v.number(),
    updatedAt: v.number(),
    updatedBy: v.string()
  })
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_scope", ["tenantId", "scope"])
    .index("by_category", ["categoryId"])
    .index("by_product", ["productId"]),

  // Current quantity per product per warehouse. Only changed together with a movement.
  stockBalances: defineTable({
    tenantId: v.id("tenants"),
    productId: v.id("products"),
    warehouseId: v.id("warehouses"),
    onHand: v.number(),
    // A supplier ticked In stock here without giving how many: in stock, pieces not counted.
    uncounted: v.optional(v.boolean()),
    updatedAt: v.number()
  })
    .index("by_tenant", ["tenantId"])
    .index("by_product_warehouse", ["productId", "warehouseId"]),

  // Append-only stock ledger. Quantities are signed whole units.
  stockMovements: defineTable({
    tenantId: v.id("tenants"),
    productId: v.id("products"),
    warehouseId: v.id("warehouses"),
    type: v.union(
      v.literal("receipt"),
      v.literal("issue"),
      v.literal("adjustment"),
      v.literal("transfer_out"),
      v.literal("transfer_in")
    ),
    quantity: v.number(),
    balanceAfter: v.number(),
    reference: v.optional(v.string()),
    reason: v.optional(v.string()),
    // Pairs the two legs of a transfer.
    transferId: v.optional(v.string()),
    // Client-generated key so a retried submission cannot post twice.
    idempotencyKey: v.optional(v.string()),
    createdAt: v.number(),
    createdBy: v.string(),
    actorUserId: v.id("userProfiles")
  })
    .index("by_tenant_time", ["tenantId", "createdAt"])
    .index("by_product_time", ["productId", "createdAt"])
    .index("by_tenant_key", ["tenantId", "idempotencyKey"]),

  // Explicit, expiring holds. Quotations never deduct stock; they reserve it.
  stockReservations: defineTable({
    tenantId: v.id("tenants"),
    productId: v.id("products"),
    warehouseId: v.id("warehouses"),
    quantity: v.number(),
    expiresAt: v.number(),
    status: v.union(v.literal("active"), v.literal("released"), v.literal("fulfilled")),
    reference: v.optional(v.string()),
    createdAt: v.number(),
    createdBy: v.string(),
    resolvedAt: v.optional(v.number())
  })
    .index("by_tenant_status", ["tenantId", "status"])
    .index("by_product_warehouse", ["productId", "warehouseId", "status"]),

  // Product images and datasheets, held in Convex file storage.
  productFiles: defineTable({
    tenantId: v.id("tenants"),
    productId: v.id("products"),
    storageId: v.id("_storage"),
    kind: v.union(v.literal("image"), v.literal("datasheet")),
    fileName: v.string(),
    contentType: v.string(),
    size: v.number(),
    // Photos: their size in pixels, read at upload (older photos have none).
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    createdAt: v.number(),
    createdBy: v.string()
  })
    .index("by_product", ["productId"])
    .index("by_storage", ["storageId"]),

  customers: defineTable({
    tenantId: v.id("tenants"),
    name: v.string(),
    phone: v.string(),
    email: v.optional(v.string()),
    type: customerType,
    notes: v.optional(v.string()),
    status: v.union(v.literal("active"), v.literal("archived")),
    // The agent who owns the relationship; agents see only their own customers.
    ownerUserId: v.id("userProfiles"),
    createdAt: v.number(),
    createdBy: v.string(),
    updatedAt: v.number()
  })
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_owner", ["tenantId", "ownerUserId"]),

  customerSites: defineTable({
    tenantId: v.id("tenants"),
    customerId: v.id("customers"),
    name: v.string(),
    address: v.string(),
    region: v.string(),
    // Stored only when the customer has consented to location capture.
    gps: v.optional(v.object({ lat: v.number(), lng: v.number() })),
    gpsConsent: v.boolean(),
    gridAvailability: v.union(
      v.literal("none"),
      v.literal("unreliable"),
      v.literal("reliable")
    ),
    existingSystem: v.optional(v.string()),
    status: v.union(v.literal("active"), v.literal("archived")),
    createdAt: v.number(),
    createdBy: v.string(),
    updatedAt: v.number()
  })
    .index("by_customer", ["customerId"])
    .index("by_tenant", ["tenantId"]),

  // Company appliance library. Values are starting estimates, never measurements.
  appliances: defineTable({
    tenantId: v.id("tenants"),
    name: v.string(),
    category: v.string(),
    powerW: v.number(),
    surgeW: v.optional(v.number()),
    powerFactor: v.optional(v.number()),
    typicalHoursPerDay: v.number(),
    currentType: v.union(v.literal("ac"), v.literal("dc")),
    status: v.union(v.literal("active"), v.literal("archived")),
    createdAt: v.number(),
    createdBy: v.string(),
    updatedAt: v.number()
  })
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_name", ["tenantId", "name"]),

  assessments: defineTable({
    tenantId: v.id("tenants"),
    customerId: v.id("customers"),
    siteId: v.id("customerSites"),
    ownerUserId: v.id("userProfiles"),
    status: v.union(v.literal("draft"), v.literal("completed")),
    // Number of the latest saved revision. Revisions are append-only.
    currentRevision: v.number(),
    createdAt: v.number(),
    createdBy: v.string(),
    updatedAt: v.number()
  })
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_owner", ["tenantId", "ownerUserId"])
    .index("by_customer", ["customerId"]),

  // Immutable snapshot of the inputs at each save, with the engine version and results used.
  assessmentRevisions: defineTable({
    tenantId: v.id("tenants"),
    assessmentId: v.id("assessments"),
    revision: v.number(),
    inputs: assessmentInputs,
    results: v.any(),
    engineVersion: v.string(),
    createdAt: v.number(),
    createdBy: v.string()
  }).index("by_assessment", ["assessmentId", "revision"]),

  // Append-only record of one sizing run: everything needed to reproduce and audit it.
  sizingRuns: defineTable({
    tenantId: v.id("tenants"),
    assessmentId: v.id("assessments"),
    assessmentRevision: v.number(),
    assumptions: v.object({
      peakSunHours: v.number(),
      solarResourceSource: v.string(),
      performanceRatio: v.number(),
      defaultDod: v.number(),
      dischargeEfficiency: v.number(),
      roundTripEfficiency: v.number(),
      inverterEfficiency: v.number(),
      inverterHeadroom: v.number(),
      minCellTempC: v.number(),
      maxCellTempC: v.number(),
      gridTiedOffset: v.number()
    }),
    engineVersion: v.string(),
    requirements: v.any(),
    outcome: v.any(),
    // Specification values of every product considered, as they were at run time.
    productSnapshots: v.any(),
    createdAt: v.number(),
    createdBy: v.string(),
    actorUserId: v.id("userProfiles")
  }).index("by_assessment", ["assessmentId", "createdAt"]),

  // A technician's recorded decision on a check that needed review.
  sizingResolutions: defineTable({
    tenantId: v.id("tenants"),
    runId: v.id("sizingRuns"),
    candidateIndex: v.number(),
    checkId: v.string(),
    note: v.string(),
    createdAt: v.number(),
    createdBy: v.string(),
    actorUserId: v.id("userProfiles")
  }).index("by_run", ["runId"]),

  quotations: defineTable({
    tenantId: v.id("tenants"),
    customerId: v.id("customers"),
    siteId: v.id("customerSites"),
    // The technical basis is either a sizing configuration (these three) or an upgrade study.
    assessmentId: v.optional(v.id("assessments")),
    sizingRunId: v.optional(v.id("sizingRuns")),
    candidateIndex: v.optional(v.number()),
    upgradeStudyId: v.optional(v.id("upgradeStudies")),
    // The upgrade options the quotation was built from, by key.
    upgradeOptionKeys: v.optional(v.array(v.string())),
    ownerUserId: v.id("userProfiles"),
    status: quotationStatus,
    currentRevision: v.number(),
    // Set once, at official issue.
    officialNumber: v.optional(v.string()),
    issuedRevision: v.optional(v.number()),
    issuedAt: v.optional(v.number()),
    validUntil: v.optional(v.number()),
    reservationIds: v.optional(v.array(v.id("stockReservations"))),
    createdAt: v.number(),
    createdBy: v.string(),
    updatedAt: v.number()
  })
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_owner", ["tenantId", "ownerUserId"])
    .index("by_tenant_status", ["tenantId", "status"])
    .index("by_tenant_number", ["tenantId", "officialNumber"]),

  // Immutable. A change to products, quantities, prices or terms is a new revision.
  quotationRevisions: defineTable({
    tenantId: v.id("tenants"),
    quotationId: v.id("quotations"),
    revision: v.number(),
    currency: v.string(),
    lines: v.array(quotationLine),
    taxBps: v.number(),
    validityDays: v.number(),
    // Free-text terms are unusual terms, which need a manager's approval.
    customTerms: v.optional(v.string()),
    subtotalMinor: v.number(),
    taxMinor: v.number(),
    totalMinor: v.number(),
    // Any line priced below its floor price, or custom terms.
    requiresCommercialApproval: v.boolean(),
    reason: v.optional(v.string()),
    // The sizing run revision this price list was built against.
    assessmentRevision: v.number(),
    createdAt: v.number(),
    createdBy: v.string(),
    illustrativePdf: v.optional(v.id("_storage")),
    officialPdf: v.optional(v.id("_storage"))
  }).index("by_quotation", ["quotationId", "revision"]),

  technicalReviews: defineTable({
    tenantId: v.id("tenants"),
    quotationId: v.id("quotations"),
    revision: v.number(),
    outcome: v.union(v.literal("approved"), v.literal("revision_required"), v.literal("rejected")),
    checklist: v.array(v.object({ key: v.string(), confirmed: v.boolean() })),
    reason: v.optional(v.string()),
    reviewerUserId: v.id("userProfiles"),
    createdAt: v.number()
  }).index("by_quotation", ["quotationId", "revision"]),

  commercialApprovals: defineTable({
    tenantId: v.id("tenants"),
    quotationId: v.id("quotations"),
    revision: v.number(),
    outcome: v.union(v.literal("approved"), v.literal("rejected")),
    reason: v.string(),
    approverUserId: v.id("userProfiles"),
    createdAt: v.number()
  }).index("by_quotation", ["quotationId", "revision"]),

  // One row per operation a device sent while it was offline. Makes retries safe:
  // an operation id that was already processed returns its stored outcome.
  offlineOperations: defineTable({
    tenantId: v.id("tenants"),
    opId: v.string(),
    userId: v.id("userProfiles"),
    type: v.string(),
    status: v.union(v.literal("applied"), v.literal("conflict"), v.literal("rejected")),
    // Device-generated id of the record this operation created, if any.
    entityClientId: v.optional(v.string()),
    entityId: v.optional(v.string()),
    message: v.optional(v.string()),
    revision: v.optional(v.number()),
    conflictId: v.optional(v.id("syncConflicts")),
    createdAt: v.number()
  })
    .index("by_tenant_op", ["tenantId", "opId"])
    .index("by_tenant_client", ["tenantId", "entityClientId"]),

  // An offline edit that could not be applied because the assessment moved on.
  // The device's version is kept here until a person chooses what to do with it.
  syncConflicts: defineTable({
    tenantId: v.id("tenants"),
    opId: v.string(),
    assessmentId: v.id("assessments"),
    ownerUserId: v.id("userProfiles"),
    baseRevision: v.number(),
    serverRevision: v.number(),
    reason: v.string(),
    clientInputs: v.any(),
    status: v.union(v.literal("open"), v.literal("kept_server"), v.literal("applied_mine")),
    createdAt: v.number(),
    resolvedAt: v.optional(v.number()),
    resolvedBy: v.optional(v.string())
  })
    .index("by_tenant_status", ["tenantId", "status"])
    .index("by_assessment", ["assessmentId"]),

  // An upgrade study of a customer's existing system. Append-only: a change is a new study.
  upgradeStudies: defineTable({
    tenantId: v.id("tenants"),
    customerId: v.id("customers"),
    siteId: v.id("customerSites"),
    ownerUserId: v.id("userProfiles"),
    system: existingSystem,
    needs: upgradeNeeds,
    assumptions: v.object({
      peakSunHours: v.number(),
      solarResourceSource: v.string(),
      performanceRatio: v.number(),
      defaultDod: v.number(),
      dischargeEfficiency: v.number(),
      roundTripEfficiency: v.number(),
      inverterEfficiency: v.number(),
      inverterHeadroom: v.number(),
      minCellTempC: v.number(),
      maxCellTempC: v.number(),
      gridTiedOffset: v.number()
    }),
    engineVersion: v.string(),
    report: v.any(),
    // Specification values of every product offered, as they were when the study ran.
    productSnapshots: v.any(),
    sourceRequestId: v.optional(v.id("quoteRequests")),
    // A technician's record that the reported ratings were checked against the real equipment.
    verification: v.optional(
      v.object({
        note: v.string(),
        verifiedAt: v.number(),
        verifiedByUserId: v.id("userProfiles"),
        verifierName: v.string()
      })
    ),
    createdAt: v.number(),
    createdBy: v.string(),
    actorUserId: v.id("userProfiles")
  })
    .index("by_tenant_time", ["tenantId", "createdAt"])
    .index("by_customer", ["customerId", "createdAt"]),

  // Sales Academy: a company's edited copy of one module. A module with no row uses the built-in text.
  academyModules: defineTable({
    tenantId: v.id("tenants"),
    key: v.string(),
    title: v.string(),
    summary: v.string(),
    lessons: v.array(academyLesson),
    questions: v.array(academyQuestion),
    passPercent: v.number(),
    // Raised on every content change, so an attempt records what it was taken against.
    version: v.number(),
    updatedAt: v.number(),
    updatedBy: v.string()
  }).index("by_tenant_key", ["tenantId", "key"]),

  // One quiz attempt. Append-only.
  academyAttempts: defineTable({
    tenantId: v.id("tenants"),
    userId: v.id("userProfiles"),
    moduleKey: v.string(),
    moduleVersion: v.number(),
    answers: v.array(v.number()),
    correct: v.number(),
    total: v.number(),
    scorePercent: v.number(),
    passed: v.boolean(),
    createdAt: v.number()
  })
    .index("by_user_module", ["tenantId", "userId", "moduleKey"])
    .index("by_tenant", ["tenantId"]),

  // Issued once, when a staff member has passed every module.
  academyCertificates: defineTable({
    tenantId: v.id("tenants"),
    userId: v.id("userProfiles"),
    number: v.string(),
    holderName: v.string(),
    companyName: v.string(),
    modules: v.array(
      v.object({ key: v.string(), title: v.string(), scorePercent: v.number(), passedAt: v.number() })
    ),
    issuedAt: v.number(),
    // Random code in the certificate's QR link, so certificates cannot be found by guessing numbers.
    verifyCode: v.optional(v.string())
  })
    .index("by_tenant_user", ["tenantId", "userId"])
    .index("by_tenant", ["tenantId"])
    .index("by_verify_code", ["verifyCode"]),

  numberSequences: defineTable({
    tenantId: v.id("tenants"),
    key: v.string(),
    next: v.number()
  }).index("by_tenant_key", ["tenantId", "key"]),

  // Phase 6: what happened to an issued quotation. One outcome per quotation.
  dealOutcomes: defineTable({
    tenantId: v.id("tenants"),
    quotationId: v.id("quotations"),
    customerId: v.id("customers"),
    ownerUserId: v.id("userProfiles"),
    outcome: v.union(v.literal("won"), v.literal("lost")),
    reason: v.optional(v.string()),
    revision: v.number(),
    currency: v.string(),
    subtotalMinor: v.number(),
    totalMinor: v.number(),
    decidedAt: v.number(),
    decidedBy: v.string()
  })
    .index("by_quotation", ["quotationId"])
    .index("by_tenant_time", ["tenantId", "decidedAt"])
    .index("by_tenant_owner", ["tenantId", "ownerUserId"]),

// Switches on the public power check for one company and holds its tariff.
  publicEstimatorSettings: defineTable({
    tenantId: v.id("tenants"),
    enabled: v.boolean(),
    // Cost of one kWh of grid electricity, in minor units of the company currency.
    tariffMinorPerKwh: v.number(),
    contactPhone: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    // Where public requests for a recommendation can also be sent on WhatsApp, international digits.
    whatsappNumber: v.optional(v.string()),
    // Customer care / support WhatsApp, shown on the home page and public pages for general help.
    // Empty: those pages use whatsappNumber.
    supportWhatsappNumber: v.optional(v.string()),
    // Sales agents' WhatsApp numbers. Public requests go to each in turn; empty: whatsappNumber.
    whatsappAgents: v.optional(v.array(whatsappRoute)),
    // Which agent is next (counts up; next = whatsappTurn mod the number of agents).
    whatsappTurn: v.optional(v.number()),
    // Whether the public may create accounts. Off: only invited staff can sign up.
    publicSignUp: v.optional(v.boolean()),
    updatedAt: v.number(),
    updatedBy: v.string()
  })
    .index("by_tenant", ["tenantId"])
    .index("by_enabled", ["enabled"]),

  // A quote request from someone who is not staff. It holds no prices.
  quoteRequests: defineTable({
    tenantId: v.id("tenants"),
    name: v.string(),
    phone: v.string(),
    email: v.optional(v.string()),
    location: v.string(),
    gridAvailability: v.union(v.literal("none"), v.literal("unreliable"), v.literal("reliable")),
    inputMode: v.union(v.literal("bill"), v.literal("appliances"), v.literal("existing_system")),
    dailyKwh: v.number(),
    costPerMonthMinor: v.optional(v.number()),
    systemType: v.union(
      v.literal("off_grid"),
      v.literal("hybrid"),
      v.literal("grid_tied"),
      v.literal("backup_only")
    ),
    backupHours: v.optional(v.number()),
    autonomyDays: v.optional(v.number()),
    optionKey: v.string(),
    optionTitle: v.string(),
    components: v.array(requestComponent),
    // More options the customer added to the same request (decided 2026-12-02: they can ask
    // about several at once). The first choice is optionKey, optionTitle and components.
    moreOptions: v.optional(
      v.array(v.object({ key: v.string(), title: v.string(), components: v.array(requestComponent), partsPriceMinor: v.optional(v.number()) }))
    ),
    // The load lines the estimate used, so a conversion starts from the same numbers.
    lines: v.array(assessmentLine),
    status: v.union(
      v.literal("new"),
      v.literal("assigned"),
      v.literal("converted"),
      v.literal("closed")
    ),
    assignedToUserId: v.optional(v.id("userProfiles")),
    customerId: v.optional(v.id("customers")),
    assessmentId: v.optional(v.id("assessments")),
    // Set for "existing_system" requests: the system the person described and what they want from it.
    upgrade: v.optional(v.object({ system: existingSystem, needs: upgradeNeeds })),
    upgradeStudyId: v.optional(v.id("upgradeStudies")),
    // Set for "What can my money buy?" requests: the budget for equipment (installation not included),
    // and the appliances the chosen system leaves out to fit it.
    budget: v.optional(v.object({ amountMinor: v.number(), leavesOut: v.array(v.string()) })),
    ...whatsappTracking,
    // Where the power is needed (home, business, industry), when the person said.
    category: v.optional(
      v.union(v.literal("residential"), v.literal("commercial_small"), v.literal("commercial_medium"), v.literal("industrial"))
    ),
    // The customer account the recommendation goes to: set when sent signed in, or claimed after signing up.
    customerAccountId: v.optional(v.id("customerAccounts")),
    // Secret handed to an anonymous requester so the request can be attached to the account they create next.
    claimToken: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number()
  })
    .index("by_tenant_time", ["tenantId", "createdAt"])
    .index("by_tenant_phone_time", ["tenantId", "phone", "createdAt"])
    .index("by_tenant_assignee", ["tenantId", "assignedToUserId"])
    .index("by_claim_token", ["claimToken"])
    .index("by_customer_account", ["customerAccountId", "createdAt"]),

  // A technician's answer to a quote request: a message and up to three system options.
  requestResponses: defineTable({
    tenantId: v.id("tenants"),
    requestId: v.id("quoteRequests"),
    status: v.union(v.literal("draft"), v.literal("sent")),
    message: v.string(),
    options: v.array(
      v.object({
        // Stable id chosen by the editor, so photos stay with their option.
        key: v.string(),
        title: v.string(),
        description: v.string(),
        // productId links a part to the catalogue; parts from outside it have none.
        components: v.array(v.object({ name: v.string(), quantity: v.number(), productId: v.optional(v.id("products")) })),
        priceMinor: v.optional(v.number())
      })
    ),
    // The option the customer said they want, by key.
    chosenOptionKey: v.optional(v.string()),
    chosenAt: v.optional(v.number()),
    preparedByUserId: v.id("userProfiles"),
    sentAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number()
  })
    .index("by_request", ["requestId"])
    .index("by_tenant_chosen", ["tenantId", "chosenAt"])
    .index("by_tenant_preparer", ["tenantId", "preparedByUserId", "createdAt"]),

  // A super administrator's correction to one piece of translated screen text.
  uiTranslations: defineTable({
    tenantId: v.id("tenants"),
    lang: v.string(),
    key: v.string(),
    text: v.string(),
    updatedAt: v.number(),
    updatedBy: v.id("userProfiles")
  }).index("by_tenant_lang_key", ["tenantId", "lang", "key"]),

  // Whether a language has been checked by a native speaker (until then pages say "Draft translation").
  languageStatus: defineTable({
    tenantId: v.id("tenants"),
    lang: v.string(),
    reviewed: v.boolean(),
    updatedAt: v.number()
  }).index("by_tenant_lang", ["tenantId", "lang"]),

  // A translation of one Academy module, matched to the English by lesson and question keys.
  academyTranslations: defineTable({
    tenantId: v.id("tenants"),
    moduleKey: v.string(),
    lang: v.string(),
    // The English module version it was translated from; an English edit after that makes it stale.
    sourceVersion: v.number(),
    title: v.string(),
    summary: v.string(),
    lessons: v.array(v.object({ key: v.string(), title: v.string(), body: v.string() })),
    questions: v.array(
      v.object({ key: v.string(), prompt: v.string(), options: v.array(v.string()), explanation: v.optional(v.string()) })
    ),
    updatedAt: v.number(),
    updatedBy: v.id("userProfiles")
  }).index("by_tenant_module_lang", ["tenantId", "moduleKey", "lang"]),

  // A phone with the Android app that checks in the background for new messages.
  // Only a hash of its secret key is kept.
  appDevices: defineTable({
    userId: v.id("userProfiles"),
    keyHash: v.string(),
    createdAt: v.number()
  })
    .index("by_key_hash", ["keyHash"])
    .index("by_user", ["userId"]),

  // When someone last opened their messages: customers their recommendations, staff the quote requests.
  inboxSeen: defineTable({
    userId: v.id("userProfiles"),
    kind: v.union(v.literal("customer"), v.literal("staff")),
    seenAt: v.number()
  }).index("by_user_kind", ["userId", "kind"]),

  // Photos a technician attaches to one option of a response.
  responseImages: defineTable({
    tenantId: v.id("tenants"),
    requestId: v.id("quoteRequests"),
    optionKey: v.string(),
    storageId: v.id("_storage"),
    contentType: v.string(),
    size: v.number(),
    createdAt: v.number()
  })
    .index("by_request", ["requestId"])
    .index("by_storage", ["storageId"]),


  // A customer who signed up to browse the catalogue and place orders. Not staff.
  // Short-lived links for PDFs some devices cannot save from the page (see pdfLinks.ts).
  pdfLinks: defineTable({
    storageId: v.id("_storage"),
    filename: v.string(),
    // Random secret in the link, so links cannot be guessed.
    token: v.string(),
    createdAt: v.number(),
    expiresAt: v.number()
  }).index("by_created", ["createdAt"]),

  // "Request an item": parts a member of the public asked for, by type and size.
  itemRequests: defineTable({
    tenantId: v.id("tenants"),
    customerAccountId: v.optional(v.id("customerAccounts")),
    name: v.string(),
    phone: v.string(),
    email: v.optional(v.string()),
    location: v.string(),
    note: v.optional(v.string()),
    items: v.array(
      v.object({
        // Keys from convex/lib/itemTypes.ts.
        type: v.string(),
        subtype: v.optional(v.string()),
        specs: v.array(v.object({ key: v.string(), value: v.string(), unit: v.string() })),
        description: v.optional(v.string()),
        productName: v.optional(v.string()),
        quantity: v.number()
      })
    ),
    status: v.union(v.literal("new"), v.literal("contacted"), v.literal("closed")),
    handledByUserId: v.optional(v.id("userProfiles")),
    // When a staff member first marked it contacted (answered).
    answeredAt: v.optional(v.number()),
    ...whatsappTracking,
    createdAt: v.number(),
    updatedAt: v.number()
  })
    .index("by_tenant_time", ["tenantId", "createdAt"])
    .index("by_tenant_phone_time", ["tenantId", "phone", "createdAt"]),

  // Proforma invoices and receipts made by sales staff, kept for the record books.
  salesDocuments: defineTable({
    tenantId: v.id("tenants"),
    kind: v.union(v.literal("proforma"), v.literal("receipt")),
    // Per company and kind: PF-0001, RC-0001…
    seq: v.number(),
    number: v.string(),
    // The selling company as printed on the document.
    sellerName: v.string(),
    buyer: v.object({ name: v.string(), location: v.string(), contact: v.string() }),
    // Digits of the buyer's phone, for the customer record book.
    buyerPhoneKey: v.string(),
    items: v.array(
      v.object({
        description: v.string(),
        quantity: v.number(),
        unitPriceMinor: v.number(),
        productId: v.optional(v.id("products"))
      })
    ),
    currency: v.string(),
    totalMinor: v.number(),
    notes: v.optional(v.string()),
    // Receipts: how it was paid.
    paymentMethod: v.optional(v.string()),
    createdByUserId: v.id("userProfiles"),
    createdAt: v.number()
  })
    .index("by_tenant_time", ["tenantId", "createdAt"])
    .index("by_tenant_creator", ["tenantId", "createdByUserId", "createdAt"])
    .index("by_tenant_kind_seq", ["tenantId", "kind", "seq"])
    .index("by_tenant_buyer", ["tenantId", "buyerPhoneKey", "createdAt"]),

  // Photos of payment proofs (mobile money, bank slips) on an invoice or receipt. A customer paying in
  // instalments has several, each with the amount and date paid.
  paymentProofs: defineTable({
    tenantId: v.id("tenants"),
    documentId: v.id("salesDocuments"),
    storageId: v.id("_storage"),
    amountMinor: v.optional(v.number()),
    paidAt: v.optional(v.number()),
    note: v.optional(v.string()),
    addedByUserId: v.id("userProfiles"),
    createdAt: v.number()
  })
    .index("by_document", ["documentId", "createdAt"])
    .index("by_storage", ["storageId"]),

  // Every public check run (energy, upgrade, budget), and whether a request followed.
  publicChecks: defineTable({
    tenantId: v.id("tenants"),
    kind: v.union(v.literal("energy"), v.literal("upgrade"), v.literal("budget")),
    // Plain-language summary, e.g. "4 appliances, 2.3 kWh a day, grid often goes off".
    summary: v.string(),
    // Set when the person then sent a request.
    requestId: v.optional(v.id("quoteRequests")),
    // Signed-in staff or customer who ran it, if any.
    userId: v.optional(v.id("userProfiles")),
    createdAt: v.number()
  }).index("by_tenant_time", ["tenantId", "createdAt"]),

  // Nameplate photos from the energy and upgrade checks (see requestPhotos.ts).
  requestPhotos: defineTable({
    storageId: v.id("_storage"),
    // Secret given to the uploading page; needed to attach the photo to a request.
    token: v.string(),
    // Set when the request is sent.
    tenantId: v.optional(v.id("tenants")),
    requestId: v.optional(v.id("quoteRequests")),
    // What it shows: part ("appliance", "inverter", "panels"…) and a label ("Fridge").
    part: v.string(),
    label: v.string(),
    // Ratings read from the photo later (model, watts, volts…), when that is added.
    extracted: v.optional(v.record(v.string(), v.union(v.string(), v.number()))),
    createdAt: v.number(),
    attachedAt: v.optional(v.number())
  })
    .index("by_request", ["requestId"])
    .index("by_created", ["createdAt"]),

  customerAccounts: defineTable({
    tenantId: v.id("tenants"),
    userId: v.id("userProfiles"),
    name: v.string(),
    // Missing for someone who signed up with an email: asked for (and saved) with their first
    // order or request (convex/lib/requester.ts).
    phone: v.optional(v.string()),
    createdAt: v.number()
  })
    .index("by_user", ["userId"])
    .index("by_tenant", ["tenantId"]),

  // An order placed by a customer. Prices are the list prices at the time; staff confirm the final order.
  shopOrders: defineTable({
    tenantId: v.id("tenants"),
    // Empty for a guest order placed without an account.
    customerAccountId: v.optional(v.id("customerAccounts")),
    customerName: v.string(),
    customerPhone: v.string(),
    deliveryLocation: v.string(),
    note: v.optional(v.string()),
    currency: v.string(),
    items: v.array(
      v.object({
        productId: v.id("products"),
        name: v.string(),
        brand: v.string(),
        model: v.string(),
        sku: v.string(),
        quantity: v.number(),
        unitPriceMinor: v.number(),
        // Where the super admin chose to supply this line from: a supplier (brand manager or
        // distributor) or the company's own stock (no supplier), with the cost at that moment.
        source: v.optional(v.object({
          supplierUserId: v.optional(v.id("userProfiles")),
          warehouseId: v.optional(v.id("warehouses")),
          costMinor: v.optional(v.number()),
          currency: v.optional(v.string()),
          chosenAt: v.number(),
          chosenBy: v.string()
        })),
        // Who the super admin gave this item to (any role). They see only their own items, with
        // the order number and cost price, never the shop price or the rest of the order.
        handlerUserId: v.optional(v.id("userProfiles")),
        assignedAt: v.optional(v.number()),
        // How far the handler has got with it.
        progress: v.optional(v.union(v.literal("ready"), v.literal("delivered"))),
        progressAt: v.optional(v.number())
      })
    ),
    totalMinor: v.number(),
    status: v.union(v.literal("new"), v.literal("confirmed"), v.literal("cancelled")),
    // Who placed it when signed in: the customer themself, or a member of staff for a customer.
    placedByUserId: v.optional(v.id("userProfiles")),
    // Staff handling it: each claims the lines of their own brands, so a brand team coordinates
    // and an order with several brands is shared between their teams.
    // (Older orders only: the super admin now assigns each order instead.)
    claims: v.optional(v.array(v.object({ userId: v.id("userProfiles"), brands: v.array(v.string()), at: v.number() }))),
    // Order number shown to everyone handling it, e.g. "SO-2026-00012" (unset on the oldest orders).
    number: v.optional(v.string()),
    // "source": a reseller buying at the source price in the Sourcing shop (convex/sourcing.ts).
    kind: v.optional(v.literal("source")),
    resellerUserId: v.optional(v.id("userProfiles")),
    // Source orders are paid up front (MicroPay) before anything is assigned for fulfilment. Until
    // MicroPay is connected, the super admin marks the payment received.
    payment: v.optional(v.object({
      status: v.union(v.literal("awaiting"), v.literal("paid")),
      paidAt: v.optional(v.number()),
      paidBy: v.optional(v.string()),
      reference: v.optional(v.string())
    })),
    // The payment plan chosen at checkout (convex/payments.ts), when checkout had payment options.
    paymentPlanId: v.optional(v.id("paymentPlans")),
    createdAt: v.number(),
    updatedAt: v.number()
  })
    .index("by_tenant_time", ["tenantId", "createdAt"])
    .index("by_reseller_time", ["resellerUserId", "createdAt"])
    .index("by_customer_time", ["customerAccountId", "createdAt"])
    .index("by_tenant_phone_time", ["tenantId", "customerPhone", "createdAt"]),
  // A brand's logo, shown on its shop buttons and store. Set by the super admin or the brand's manager.
  brandLogos: defineTable({
    tenantId: v.id("tenants"),
    // Brand key (trimmed, single-spaced, lower case), so "DEYE" and "Deye" share one logo.
    key: v.string(),
    storageId: v.id("_storage"),
    contentType: v.string(),
    // Which logo bundled with the app this is (see BUNDLED_LOGOS in priceLists.ts); absent when uploaded.
    source: v.optional(v.string()),
    updatedAt: v.number(),
    updatedBy: v.string()
  })
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_key", ["tenantId", "key"]),

  // Brands the super admin has taken out of the public shop. Every other brand is shown, so a new
  // brand appears without extra steps. Its products stay in the catalogue for staff and quotes.
  shopHiddenBrands: defineTable({
    tenantId: v.id("tenants"),
    // Brand key (trimmed, single-spaced, lower case), as for brandLogos.
    key: v.string(),
    hiddenAt: v.number(),
    hiddenBy: v.string()
  })
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_key", ["tenantId", "key"]),

  // A brand team's technicians' WhatsApp numbers, set by its brand manager. Customers' product
  // problems with the team's brands go to each technician in turn.
  brandSupport: defineTable({
    tenantId: v.id("tenants"),
    // The brand manager whose team (and brands) this is.
    ownerUserId: v.id("userProfiles"),
    // Only numbers the super admin has activated receive customers' problems. A number a brand
    // manager adds or changes waits for activation; numbers the super admin enters start active.
    technicians: v.array(v.object({
      name: v.string(),
      number: v.string(),
      userId: v.optional(v.id("userProfiles")),
      active: v.optional(v.boolean()),
      activatedAt: v.optional(v.number())
    })),
    // Which technician is next (counts up; next = turn mod the number of technicians).
    turn: v.number(),
    updatedAt: v.number(),
    updatedBy: v.string()
  })
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_owner", ["tenantId", "ownerUserId"]),

  // A problem a customer reported with a product they ordered, sent to the brand's technician.
  productIssues: defineTable({
    tenantId: v.id("tenants"),
    customerAccountId: v.id("customerAccounts"),
    orderId: v.id("shopOrders"),
    productId: v.id("products"),
    productName: v.string(),
    brand: v.string(),
    model: v.string(),
    description: v.string(),
    status: v.union(v.literal("open"), v.literal("in_progress"), v.literal("resolved")),
    // Who it was sent to on WhatsApp: a brand technician, or customer care when the brand has none.
    sentTo: v.optional(v.object({ name: v.string(), number: v.string(), userId: v.optional(v.id("userProfiles")) })),
    staffNote: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    updatedBy: v.optional(v.string())
  })
    .index("by_tenant_time", ["tenantId", "createdAt"])
    .index("by_customer_time", ["customerAccountId", "createdAt"]),

  operationsSettings: defineTable({
    tenantId: v.id("tenants"),
    // Commission as basis points of the pre-tax value of a won deal. 0 = none.
    commissionBps: v.number(),
    // Referral commission as basis points of a referred customer's order total at shop prices.
    // Set by the super admin; unset or 0 = none (convex/referrals.ts).
    referralBps: v.optional(v.number()),
    updatedAt: v.number(),
    updatedBy: v.string()
  }).index("by_tenant", ["tenantId"]),

  // Referral codes for sign-up links (solarswitchapp.com/sign-up?ref=GN482): initials and three
  // digits. Only certified staff (accounts the super admin gave access) have one: it is their
  // certificate number. Customers they referred share the same link; it still pays them.
  referralCodes: defineTable({
    tenantId: v.id("tenants"),
    code: v.string(),
    // The member of staff it belongs to, who earns from sign-ups through it. Read it with codeUser()
    // (convex/lib/referral.ts): codes made on 2026-12-06 before this field have the next three instead.
    userId: v.optional(v.id("userProfiles")),
    // Older codes: who shared it, who earns from it, and whether it was a customer's copy of a
    // staff member's link (customers no longer get codes). The link still credits creditUserId.
    ownerUserId: v.optional(v.id("userProfiles")),
    creditUserId: v.optional(v.id("userProfiles")),
    kind: v.optional(v.union(v.literal("staff"), v.literal("customer"))),
    status: v.union(v.literal("active"), v.literal("revoked")),
    createdAt: v.number()
  })
    .index("by_code", ["code"])
    .index("by_tenant_user", ["tenantId", "userId"])
    .index("by_tenant_owner", ["tenantId", "ownerUserId"]),

  // Who joined through whose link. One per person, for life; the first link used wins.
  referrals: defineTable({
    tenantId: v.id("tenants"),
    referredUserId: v.id("userProfiles"),
    // Earns the commission on the referred person's orders.
    referrerUserId: v.id("userProfiles"),
    // Older referrals only: the customer whose copy of the link was used. No longer recorded.
    sharedByUserId: v.optional(v.id("userProfiles")),
    codeId: v.id("referralCodes"),
    createdAt: v.number()
  })
    .index("by_referred", ["referredUserId"])
    .index("by_tenant_referrer", ["tenantId", "referrerUserId", "createdAt"])
    .index("by_tenant_time", ["tenantId", "createdAt"]),

  // Earned on each confirmed shop order of a referred customer (later: on payment at checkout).
  referralCommissions: defineTable({
    tenantId: v.id("tenants"),
    orderId: v.id("shopOrders"),
    referralId: v.id("referrals"),
    referrerUserId: v.id("userProfiles"),
    referredUserId: v.id("userProfiles"),
    currency: v.string(),
    // The order total at shop prices.
    baseMinor: v.number(),
    // Copied here so a later rate change never rewrites history.
    rateBps: v.number(),
    amountMinor: v.number(),
    status: v.union(v.literal("accrued"), v.literal("approved"), v.literal("paid"), v.literal("cancelled")),
    // Cancelled because the order stopped being confirmed (not by a person): confirming it again restores it.
    cancelledByOrder: v.optional(v.boolean()),
    // Already paid when the order was cancelled: the super admin should recover it.
    paidOnCancelledOrder: v.optional(v.boolean()),
    createdAt: v.number(),
    approvedAt: v.optional(v.number()),
    approvedBy: v.optional(v.string()),
    paidAt: v.optional(v.number()),
    paidBy: v.optional(v.string()),
    paymentReference: v.optional(v.string()),
    cancelReason: v.optional(v.string())
  })
    .index("by_order", ["orderId"])
    .index("by_tenant_time", ["tenantId", "createdAt"])
    .index("by_tenant_referrer", ["tenantId", "referrerUserId", "createdAt"]),

  commissions: defineTable({
    tenantId: v.id("tenants"),
    dealId: v.id("dealOutcomes"),
    quotationId: v.id("quotations"),
    agentUserId: v.id("userProfiles"),
    currency: v.string(),
    baseMinor: v.number(),
    // The rate is copied here so later policy changes never rewrite history.
    rateBps: v.number(),
    amountMinor: v.number(),
    status: v.union(
      v.literal("accrued"),
      v.literal("approved"),
      v.literal("paid"),
      v.literal("cancelled")
    ),
    createdAt: v.number(),
    approvedAt: v.optional(v.number()),
    approvedBy: v.optional(v.string()),
    paidAt: v.optional(v.number()),
    paidBy: v.optional(v.string()),
    paymentReference: v.optional(v.string()),
    cancelReason: v.optional(v.string())
  })
    .index("by_tenant_status", ["tenantId", "status"])
    .index("by_tenant_agent", ["tenantId", "agentUserId"])
    .index("by_deal", ["dealId"]),

  installations: defineTable({
    tenantId: v.id("tenants"),
    quotationId: v.id("quotations"),
    customerId: v.id("customers"),
    siteId: v.id("customerSites"),
    ownerUserId: v.id("userProfiles"),
    technicianUserId: v.optional(v.id("userProfiles")),
    status: v.union(
      v.literal("pending"),
      v.literal("scheduled"),
      v.literal("in_progress"),
      v.literal("completed"),
      v.literal("cancelled")
    ),
    scheduledFor: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    notes: v.optional(v.string()),
    cancelReason: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number()
  })
    .index("by_tenant_status", ["tenantId", "status"])
    .index("by_quotation", ["quotationId"])
    .index("by_tenant_technician", ["tenantId", "technicianUserId"]),

  // Written when an installation is completed, from the quoted warranty months.
  warranties: defineTable({
    tenantId: v.id("tenants"),
    installationId: v.id("installations"),
    quotationId: v.id("quotations"),
    customerId: v.id("customers"),
    productId: v.optional(v.id("products")),
    sku: v.optional(v.string()),
    description: v.string(),
    quantity: v.number(),
    months: v.number(),
    startsAt: v.number(),
    endsAt: v.number()
  })
    .index("by_tenant_end", ["tenantId", "endsAt"])
    .index("by_customer", ["customerId"])
    .index("by_installation", ["installationId"]),

  warehouses: defineTable({
    tenantId: v.id("tenants"),
    name: v.string(),
    // Short stable identifier unique within the company, e.g. "KLA-MAIN".
    code: v.string(),
    location: v.optional(v.string()),
    // A supplier's own warehouse or shop (a brand manager or distributor), whose stock they keep.
    // Unset for the company's own warehouses. Company stock pages and quotations use only those.
    ownerUserId: v.optional(v.id("userProfiles")),
    kind: v.optional(v.union(v.literal("warehouse"), v.literal("shop"))),
    status: v.union(v.literal("active"), v.literal("inactive")),
    createdAt: v.number(),
    createdBy: v.string(),
    updatedAt: v.number()
  })
    .index("by_tenant", ["tenantId"])
    .index("by_tenant_code", ["tenantId", "code"])
    .index("by_tenant_owner", ["tenantId", "ownerUserId"]),

  // A supplier's cost price for a product: what they charge the app. Each supplier sees only their
  // own; the super admin compares them all when setting the shop price and choosing who supplies
  // an order. Changes are kept in the audit log.
  supplierCosts: defineTable({
    tenantId: v.id("tenants"),
    productId: v.id("products"),
    supplierUserId: v.id("userProfiles"),
    currency: v.string(),
    amountMinor: v.number(),
    updatedAt: v.number(),
    updatedBy: v.string()
  })
    .index("by_product", ["productId"])
    .index("by_product_supplier", ["productId", "supplierUserId"])
    .index("by_tenant_supplier", ["tenantId", "supplierUserId"]),

  // How a product's price moves: one row each time its unit cost or shop price changes (and a first
  // row with the price as it stood before the first change). convex/lib/priceHistory.ts.
  priceHistory: defineTable({
    tenantId: v.id("tenants"),
    productId: v.id("products"),
    at: v.number(),
    // The shop price then (none: not priced).
    amountMinor: v.optional(v.number()),
    currency: v.optional(v.string()),
    fixed: v.boolean(),
    // The unit cost it was built on, and whose it was.
    costMinor: v.optional(v.number()),
    costSource: v.optional(v.union(v.literal("supplier"), v.literal("company"))),
    supplierUserId: v.optional(v.id("userProfiles")),
    marginBps: v.optional(v.number()),
    // What changed it, in words ("LVTOPSUN cost set", "Margin rule for Inverters"), and who.
    cause: v.string(),
    byUserId: v.optional(v.id("userProfiles"))
  }).index("by_product_time", ["productId", "at"]),

  // Website and app visitors before (and after) they sign in: a random id kept in the browser.
  // Linked to their account when they sign in or sign up. convex/visits.ts.
  visitors: defineTable({
    tenantId: v.id("tenants"),
    visitorId: v.string(),
    userId: v.optional(v.id("userProfiles")),
    device: v.optional(v.string()),
    firstSeen: v.number(),
    lastSeen: v.number(),
    linkedAt: v.optional(v.number())
  })
    .index("by_visitor", ["visitorId"])
    .index("by_user", ["userId"])
    .index("by_last_seen", ["lastSeen"]),
  // What a visitor did: opened a page, viewed a product, added to the order, ran an estimate...
  visitorEvents: defineTable({
    tenantId: v.id("tenants"),
    visitorId: v.string(),
    userId: v.optional(v.id("userProfiles")),
    kind: v.string(),
    path: v.optional(v.string()),
    productId: v.optional(v.id("products")),
    label: v.optional(v.string()),
    at: v.number()
  })
    .index("by_tenant_time", ["tenantId", "at"])
    .index("by_visitor_time", ["visitorId", "at"])
    .index("by_time", ["at"]),

  auditEvents: defineTable({
    tenantId: v.id("tenants"),
    actorUserId: v.optional(v.id("userProfiles")),
    actorSubject: v.string(),
    action: v.string(),
    entityType: v.string(),
    entityId: v.string(),
    occurredAt: v.number(),
    summary: v.string(),
    metadata: v.optional(v.any())
  })
    .index("by_tenant_time", ["tenantId", "occurredAt"])
    .index("by_entity", ["entityType", "entityId"])
    .index("by_actor_time", ["actorSubject", "occurredAt"]),

  // ---------------------------------------------------------------- checkout payments
  // A way to pay at checkout, set up by the super admin under one of the four payment categories.
  // The provider behind it is a connector in code (convex/lib/paymentConnectors.ts); a new
  // financier or gateway of a kind already connected is a new option here, with no code.
  paymentOptions: defineTable({
    tenantId: v.id("tenants"),
    category: v.union(v.literal("full"), v.literal("instalments"), v.literal("payg"), v.literal("wallet")),
    connector: v.string(),
    // "sandbox": test money only. The dev site only ever uses sandbox.
    mode: v.union(v.literal("sandbox"), v.literal("live")),
    enabled: v.boolean(),
    name: v.string(),
    description: v.optional(v.string()),
    // The provider's name and how to reach it (for a financier: who applications go to).
    providerName: v.optional(v.string()),
    providerContact: v.optional(v.string()),
    sortOrder: v.number(),
    // Orders this option accepts, by total (minor units).
    minTotalMinor: v.optional(v.number()),
    maxTotalMinor: v.optional(v.number()),
    // Added to what the customer pays: a % of the order and/or a fixed amount.
    feePercent: v.optional(v.number()),
    feeFixedMinor: v.optional(v.number()),
    // Taken from a refund of savings or a cancelled plan.
    refundFeeMinor: v.optional(v.number()),
    // Long-term plans (instalments, wallet): the minimum deposit the customer must pay, when set
    // (otherwise the customer chooses), the longest plan, and when the item is reserved.
    minDepositPercent: v.optional(v.number()),
    maxMonths: v.optional(v.number()),
    reservePercent: v.optional(v.number()),
    priceHoldDays: v.optional(v.number()),
    // Who may use it: signed-in customers only (long-term plans always), or guests too.
    accountsOnly: v.boolean(),
    // The option's terms; each change makes a new version, and a plan keeps the one accepted.
    termsVersion: v.number(),
    terms: v.string(),
    // Extra information collected at checkout for this option.
    questions: v.array(v.object({
      key: v.string(),
      label: v.string(),
      type: v.union(
        v.literal("text"), v.literal("number"), v.literal("date"), v.literal("phone"),
        v.literal("nationalId"), v.literal("choice"), v.literal("address"), v.literal("consent")
      ),
      required: v.boolean(),
      options: v.optional(v.array(v.string())),
      help: v.optional(v.string())
    })),
    createdAt: v.number(),
    updatedAt: v.number(),
    updatedBy: v.optional(v.string())
  })
    .index("by_tenant_category", ["tenantId", "category"]),

  // How one order is being paid: the option chosen, the terms accepted, the answers given, and
  // where it stands. Amounts paid live in paymentLedger, never on the plan.
  paymentPlans: defineTable({
    tenantId: v.id("tenants"),
    orderId: v.id("shopOrders"),
    optionId: v.id("paymentOptions"),
    category: v.union(v.literal("full"), v.literal("instalments"), v.literal("payg"), v.literal("wallet")),
    connector: v.string(),
    mode: v.union(v.literal("sandbox"), v.literal("live")),
    optionName: v.string(),
    customerAccountId: v.optional(v.id("customerAccounts")),
    currency: v.string(),
    orderTotalMinor: v.number(),
    feeMinor: v.number(),
    // What the customer pays in all (order + fee); a financier's plan: what it finances.
    amountMinor: v.number(),
    status: v.union(
      v.literal("awaiting_payment"),
      v.literal("awaiting_decision"),
      v.literal("approved"),
      v.literal("declined"),
      v.literal("paid"),
      v.literal("failed"),
      v.literal("cancelled")
    ),
    termsVersion: v.number(),
    // The terms exactly as accepted, so a later change never rewrites them.
    termsText: v.string(),
    termsAcceptedAt: v.number(),
    answers: v.array(v.object({ key: v.string(), label: v.string(), value: v.string() })),
    // A financier's decision, entered by the super admin (general financier option).
    decision: v.optional(v.object({
      outcome: v.union(v.literal("approved"), v.literal("declined")),
      note: v.optional(v.string()),
      by: v.string(),
      at: v.number()
    })),
    // Lets the customer (or a guest) open the plan's payment page without an account.
    accessKey: v.string(),
    createdAt: v.number(),
    updatedAt: v.number()
  })
    .index("by_tenant_time", ["tenantId", "createdAt"])
    .index("by_order", ["orderId"])
    .index("by_customer_time", ["customerAccountId", "createdAt"]),

  // Every amount in or out of a payment plan, one row each, never edited once settled: payments,
  // refunds, fees and financier payouts, with the provider's reference.
  paymentLedger: defineTable({
    tenantId: v.id("tenants"),
    planId: v.id("paymentPlans"),
    orderId: v.id("shopOrders"),
    kind: v.union(v.literal("payment"), v.literal("refund"), v.literal("fee"), v.literal("payout")),
    amountMinor: v.number(),
    currency: v.string(),
    status: v.union(v.literal("pending"), v.literal("succeeded"), v.literal("failed")),
    connector: v.string(),
    mode: v.union(v.literal("sandbox"), v.literal("live")),
    reference: v.string(),
    providerReference: v.optional(v.string()),
    note: v.optional(v.string()),
    createdAt: v.number(),
    settledAt: v.optional(v.number())
  })
    .index("by_plan_time", ["planId", "createdAt"])
    .index("by_tenant_time", ["tenantId", "createdAt"])
    .index("by_reference", ["reference"]),

  // ---------------------------------------------------------------- Stock Finance
  // Company-wide Stock Finance settings, edited only by the super admin. No row: the defaults in
  // convex/lib/stockFinance.ts apply. Rates are basis points (100 = 1%).
  stockFinanceSettings: defineTable({
    tenantId: v.id("tenants"),
    startingCap: v.number(),
    maxCap: v.number(),
    daysPerLevel: v.number(),
    serviceFeeBps: v.number(),
    warehousingFeeBps: v.number(),
    inviteLimit: v.number(),
    returnWindowDays: v.number(),
    recallNoticeHours: v.number(),
    minTopUpMinor: v.number(),
    // Unset: no limit on unspent top-ups in a wallet.
    topUpCapMinor: v.optional(v.number()),
    withdrawalWorkingDays: v.number(),
    updatedAt: v.number(),
    updatedBy: v.string()
  }).index("by_tenant", ["tenantId"]),

  // Stock Finance per reseller shop. Off unless the super admin switched it on: a shop with no row,
  // or enabled false, sees nothing of it. Fee rates and invite limit can differ for one shop.
  stockFinanceShops: defineTable({
    tenantId: v.id("tenants"),
    shopUserId: v.id("userProfiles"),
    enabled: v.boolean(),
    serviceFeeBps: v.optional(v.number()),
    warehousingFeeBps: v.optional(v.number()),
    inviteLimit: v.optional(v.number()),
    reason: v.optional(v.string()),
    changedAt: v.number(),
    changedBy: v.string()
  }).index("by_tenant_shop", ["tenantId", "shopUserId"]),

  // The terms between a shop and one of its financiers. Each change is a new version that the
  // financier accepts; a purchase keeps the version in force when it was made.
  financingAgreements: defineTable({
    tenantId: v.id("tenants"),
    shopUserId: v.id("userProfiles"),
    financierUserId: v.id("userProfiles"),
    version: v.number(),
    split: v.union(
      // The financier's share of each unit's margin (5000 = half).
      v.object({ kind: v.literal("percent"), financierBps: v.number() }),
      // A fixed amount per unit sold, never more than the margin.
      v.object({ kind: v.literal("fixed"), financierMinor: v.number() })
    ),
    // Products the financier may buy; unset = any product the shop can source.
    allowedProductIds: v.optional(v.array(v.id("products"))),
    termsText: v.string(),
    acceptedAt: v.optional(v.number()),
    createdAt: v.number(),
    createdBy: v.string()
  }).index("by_financier_version", ["financierUserId", "version"]),

  // A purchase of stock for a shop: by one of its financiers, or by the shop owner, made through a
  // Sourcing shop order delivered to Solar Switch's warehouse.
  stockPurchases: defineTable({
    tenantId: v.id("tenants"),
    shopUserId: v.id("userProfiles"),
    buyerUserId: v.id("userProfiles"),
    buyerKind: v.union(v.literal("financier"), v.literal("shop")),
    productId: v.id("products"),
    productName: v.string(),
    units: v.number(),
    unitPriceMinor: v.number(),
    currency: v.string(),
    totalMinor: v.number(),
    agreementId: v.optional(v.id("financingAgreements")),
    reference: v.string(),
    // The Sourcing shop order that buys the units from the supplier. Its payment is the purchase's
    // payment: 100% at checkout, or from the buyer's wallet.
    orderId: v.id("shopOrders"),
    paidFrom: v.union(v.literal("checkout"), v.literal("wallet")),
    createdAt: v.number()
  })
    .index("by_tenant_time", ["tenantId", "createdAt"])
    .index("by_buyer_time", ["buyerUserId", "createdAt"])
    .index("by_order", ["orderId"]),

  // One row per physical unit bought through Stock Finance. Units leave the shop oldest first by
  // receivedAt. A unit taken for an order line keeps the order until it is settled or released.
  financedUnits: defineTable({
    tenantId: v.id("tenants"),
    shopUserId: v.id("userProfiles"),
    productId: v.id("products"),
    ownerUserId: v.id("userProfiles"),
    ownerKind: v.union(v.literal("financier"), v.literal("shop")),
    purchaseId: v.id("stockPurchases"),
    agreementId: v.optional(v.id("financingAgreements")),
    unitPriceMinor: v.number(),
    currency: v.string(),
    // The owner's lowest acceptable sale; a unit is skipped for any sale below it.
    floorPriceMinor: v.number(),
    serialNo: v.optional(v.string()),
    warehouseId: v.optional(v.id("warehouses")),
    receivedAt: v.optional(v.number()),
    status: v.union(
      v.literal("ordered"),
      v.literal("in_stock"),
      v.literal("dispatched"),
      v.literal("delivered"),
      v.literal("settled"),
      v.literal("recall_requested"),
      v.literal("recalled"),
      v.literal("damaged"),
      v.literal("cancelled")
    ),
    orderId: v.optional(v.id("shopOrders")),
    saleAmountMinor: v.optional(v.number()),
    dispatchedAt: v.optional(v.number()),
    deliveredAt: v.optional(v.number()),
    lastCountedAt: v.optional(v.number()),
    recallRequestedAt: v.optional(v.number()),
    closedAt: v.optional(v.number())
  })
    .index("by_shop_product_status", ["shopUserId", "productId", "status", "receivedAt"])
    .index("by_owner", ["ownerUserId"])
    .index("by_purchase", ["purchaseId"])
    .index("by_order", ["orderId"])
    .index("by_tenant_status", ["tenantId", "status"])
    .index("by_tenant_serial", ["tenantId", "serialNo"])
    .index("by_status_delivered", ["status", "deliveredAt"]),

  // Photos of a financed unit, taken in the app: on arrival, at stock counts, at dispatch, at a
  // recall handover and of any damage. Never deleted.
  unitPhotos: defineTable({
    tenantId: v.id("tenants"),
    unitId: v.id("financedUnits"),
    kind: v.union(v.literal("arrival"), v.literal("count"), v.literal("dispatch"), v.literal("recall"), v.literal("damage")),
    storageId: v.id("_storage"),
    note: v.optional(v.string()),
    takenAt: v.number(),
    takenBy: v.id("userProfiles"),
    lat: v.optional(v.number()),
    lng: v.optional(v.number())
  }).index("by_unit", ["unitId", "takenAt"]),

  // A financier's place on the cap ladder for one product in their shop.
  financierCaps: defineTable({
    tenantId: v.id("tenants"),
    financierUserId: v.id("userProfiles"),
    productId: v.id("products"),
    level: v.number(),
    levelSince: v.number(),
    // Units paid out since reaching this level.
    paidOutAtLevel: v.number(),
    // The shop owner's own lower limit, if set.
    ownerLimit: v.optional(v.number()),
    frozen: v.boolean()
  })
    .index("by_financier_product", ["financierUserId", "productId"])
    .index("by_tenant", ["tenantId"]),

  // How one sold unit was settled: the fees, the margin and who got what. One per unit.
  unitSettlements: defineTable({
    tenantId: v.id("tenants"),
    unitId: v.id("financedUnits"),
    orderId: v.id("shopOrders"),
    shopUserId: v.id("userProfiles"),
    ownerUserId: v.id("userProfiles"),
    saleMinor: v.number(),
    serviceFeeMinor: v.number(),
    warehousingFeeMinor: v.number(),
    unitPriceMinor: v.number(),
    marginMinor: v.number(),
    cashbackMinor: v.number(),
    ownerEarningsMinor: v.number(),
    shopEarningsMinor: v.number(),
    serviceFeeBps: v.number(),
    warehousingFeeBps: v.number(),
    split: v.optional(v.string()),
    txnId: v.string(),
    createdAt: v.number()
  })
    .index("by_unit", ["unitId"])
    .index("by_tenant_time", ["tenantId", "createdAt"]),

  // ---------------------------------------------------------------- wallets
  // A wallet (kind "user", one per person) or the company's clearing account, which stands for the
  // money held for wallets. Balances are never stored: they are summed from walletEntries.
  walletAccounts: defineTable({
    tenantId: v.id("tenants"),
    kind: v.union(v.literal("user"), v.literal("clearing")),
    ownerUserId: v.optional(v.id("userProfiles")),
    currency: v.string(),
    createdAt: v.number()
  })
    .index("by_tenant_kind_owner", ["tenantId", "kind", "ownerUserId"])
    .index("by_owner", ["ownerUserId"]),

  // Append-only. Every transaction (txnId) sums to zero; credits are positive.
  walletEntries: defineTable({
    tenantId: v.id("tenants"),
    txnId: v.string(),
    accountId: v.id("walletAccounts"),
    amountMinor: v.number(),
    bucket: v.union(v.literal("saved"), v.literal("cashback"), v.literal("earnings"), v.literal("company")),
    kind: v.string(),
    refTable: v.string(),
    refId: v.string(),
    note: v.optional(v.string()),
    createdAt: v.number()
  })
    .index("by_account_time", ["accountId", "createdAt"])
    .index("by_txn", ["txnId"]),

  // Money paid into a wallet (any account has one). Until payment providers are connected a
  // finance agent marks it received.
  walletTopUps: defineTable({
    tenantId: v.id("tenants"),
    accountId: v.id("walletAccounts"),
    ownerUserId: v.id("userProfiles"),
    amountMinor: v.number(),
    currency: v.string(),
    reference: v.string(),
    status: v.union(v.literal("awaiting"), v.literal("received"), v.literal("failed")),
    providerReference: v.optional(v.string()),
    note: v.optional(v.string()),
    markedBy: v.optional(v.string()),
    markedAt: v.optional(v.number()),
    createdAt: v.number()
  })
    .index("by_tenant_status", ["tenantId", "status"])
    .index("by_owner_time", ["ownerUserId", "createdAt"]),

  // A withdrawal: requested in the app, reviewed by a finance agent, confirmed by its owner with a
  // code sent to the email or phone they sign in with, then paid by the agent. The amount leaves the wallet at the request and returns if it is
  // rejected or not confirmed in time.
  walletWithdrawals: defineTable({
    tenantId: v.id("tenants"),
    accountId: v.id("walletAccounts"),
    ownerUserId: v.id("userProfiles"),
    amountMinor: v.number(),
    currency: v.string(),
    destination: v.string(),
    reference: v.string(),
    status: v.union(
      v.literal("requested"),
      v.literal("awaiting_confirmation"),
      v.literal("confirmed"),
      v.literal("paid"),
      v.literal("rejected"),
      v.literal("expired"),
      v.literal("cancelled")
    ),
    expectedBy: v.number(),
    txnId: v.string(),
    agentUserId: v.optional(v.id("userProfiles")),
    // A one-time code sent to the email or phone the owner signs in with; they type it in the app.
    confirmCodeHash: v.optional(v.string()),
    confirmCodeExpiresAt: v.optional(v.number()),
    confirmAttempts: v.optional(v.number()),
    confirmSentAt: v.optional(v.number()),
    confirmSentTo: v.optional(v.string()),
    confirmSendError: v.optional(v.string()),
    confirmedAt: v.optional(v.number()),
    paidAt: v.optional(v.number()),
    paymentReference: v.optional(v.string()),
    rejectReason: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number()
  })
    .index("by_tenant_status", ["tenantId", "status"])
    .index("by_owner_time", ["ownerUserId", "createdAt"])
});
