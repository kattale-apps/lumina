"use client";

import { useState, type FormEvent } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";
import { Pager, pageFor } from "../../../components/Pager";
import { SearchSuggest } from "../../../components/SearchSuggest";
import { countInto, searchItems, searchWords, type Suggestion } from "@/lib/search";
import { ProductFiles } from "./ProductFiles";
import { LogoLoader } from "@/components/LogoLoader";

type Categories = NonNullable<ReturnType<typeof useQuery<typeof api.catalogue.listCategories>>>;
type Category = Categories["categories"][number];
type Product = NonNullable<ReturnType<typeof useQuery<typeof api.products.productDetails>>>["products"][number];

const PAGE_SIZE = 20;
type SpecValue = number | string | boolean;
type Notice = { ok: boolean; text: string } | null;

function NoticeText({ notice }: { notice: Notice }) {
  if (!notice) return null;
  return (
    <p className={notice.ok ? "form-success" : "auth-message"} role="status">
      {notice.text}
    </p>
  );
}

const DAY = 24 * 60 * 60 * 1000;

function shortDate(ms: number) {
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** Start of a yyyy-mm-dd day in local time (end of it when `end`), or null when empty. */
function dayBound(value: string, end = false) {
  if (!value) return null;
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d + (end ? 1 : 0)).getTime() - (end ? 1 : 0);
}

/** Text-box state for every spec; converted to typed values on submit. */
type SpecDraft = Record<string, string>;

function draftFromValues(category: Category, values: Record<string, SpecValue>): SpecDraft {
  const draft: SpecDraft = {};
  for (const field of category.specFields) {
    const value = values[field.key];
    if (value !== undefined) draft[field.key] = String(value);
  }
  return draft;
}

function valuesFromDraft(category: Category, draft: SpecDraft) {
  const values: Record<string, SpecValue> = {};
  for (const field of category.specFields) {
    const raw = (draft[field.key] ?? "").trim();
    if (raw === "") continue;
    if (field.type === "number") values[field.key] = Number(raw);
    else if (field.type === "boolean") values[field.key] = raw === "true";
    else values[field.key] = raw;
  }
  return values;
}

function SpecInputs({
  category,
  draft,
  onChange,
  idPrefix
}: {
  category: Category;
  draft: SpecDraft;
  onChange: (draft: SpecDraft) => void;
  idPrefix: string;
}) {
  const set = (key: string, value: string) => onChange({ ...draft, [key]: value });
  const fields = category.specFields.filter(
    (f) => !f.retired || draft[f.key] !== undefined
  );

  if (fields.length === 0) return <p className="hint">This category has no specifications defined.</p>;

  return (
    <fieldset className="spec-fieldset">
      <legend>Specifications</legend>
      {fields.map((field) => {
        const id = `${idPrefix}-${field.key}`;
        const label = (
          <label htmlFor={id}>
            {field.label}
            {field.unit ? ` (${field.unit})` : ""}
            {field.critical ? <span className="spec-flag"> · compatibility</span> : null}
          </label>
        );
        const value = draft[field.key] ?? "";
        if (field.type === "number") {
          return (
            <div key={field.key} className="spec-input">
              {label}
              <input id={id} type="number" step="any" inputMode="decimal" value={value} onChange={(e) => set(field.key, e.target.value)} />
            </div>
          );
        }
        if (field.type === "boolean") {
          return (
            <div key={field.key} className="spec-input">
              {label}
              <select id={id} value={value} onChange={(e) => set(field.key, e.target.value)}>
                <option value="">Not stated</option>
                <option value="true">Yes</option>
                <option value="false">No</option>
              </select>
            </div>
          );
        }
        if (field.type === "choice") {
          return (
            <div key={field.key} className="spec-input">
              {label}
              <select id={id} value={value} onChange={(e) => set(field.key, e.target.value)}>
                <option value="">Not stated</option>
                {(field.options ?? []).map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
          );
        }
        return (
          <div key={field.key} className="spec-input">
            {label}
            <input id={id} maxLength={200} value={value} onChange={(e) => set(field.key, e.target.value)} />
          </div>
        );
      })}
    </fieldset>
  );
}

function ProductForm({
  tenantId,
  categories,
  product,
  onDone
}: {
  tenantId: Id<"tenants">;
  categories: Category[];
  product?: Product;
  onDone?: () => void;
}) {
  const create = useMutation(api.products.createProduct);
  const update = useMutation(api.products.updateProduct);
  const editing = product !== undefined;
  const usable = categories.filter((c) => c.status === "active" || c.id === product?.categoryId);

  const [categoryId, setCategoryId] = useState<string>(product?.categoryId ?? usable[0]?.id ?? "");
  const category = categories.find((c) => c.id === categoryId);
  const [name, setName] = useState(product?.name ?? "");
  const [brand, setBrand] = useState(product?.brand ?? "");
  const [supplier, setSupplier] = useState(product?.supplier ?? "");
  const [model, setModel] = useState(product?.model ?? "");
  const [sku, setSku] = useState(product?.sku ?? "");
  const [warranty, setWarranty] = useState(product?.warrantyMonths?.toString() ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [draft, setDraft] = useState<SpecDraft>(
    product && category ? draftFromValues(category, product.specValues) : {}
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const prefix = product?.id ?? "new";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!category) return;
    setBusy(true);
    setNotice(null);
    try {
      const common = {
        name,
        brand,
        supplier,
        model,
        sku,
        warrantyMonths: warranty.trim() === "" ? undefined : Number(warranty),
        description,
        specValues: valuesFromDraft(category, draft)
      };
      if (product) {
        await update({ productId: product.id as Id<"products">, ...common, status: product.status });
        setNotice({ ok: true, text: "Product saved." });
        onDone?.();
      } else {
        const added = await create({
          tenantId,
          categoryId: category.id as Id<"productCategories">,
          ...common
        });
        const what = `${added.name} (SKU ${added.sku}) added.`;
        setNotice({
          ok: true,
          text: added.missingCritical.length
            ? `${what} It cannot be checked for compatibility until these are filled: ${added.missingCritical.join(", ")}.`
            : what
        });
        setName("");
        setBrand("");
        setSupplier("");
        setModel("");
        setSku("");
        setWarranty("");
        setDescription("");
        setDraft({});
      }
    } catch (error) {
      setNotice({ ok: false, text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  if (!category) {
    return <p className="muted">Load the standard categories in the Catalogue first.</p>;
  }

  return (
    <form className="panel-form product-form" onSubmit={submit}>
      {editing ? null : <h2>Add a product</h2>}
      <p className="hint">Every field is optional: save what you have and fill the rest later.</p>

      <label htmlFor={`${prefix}-category`}>Category</label>
      <select
        id={`${prefix}-category`}
        value={categoryId}
        disabled={editing}
        onChange={(e) => {
          setCategoryId(e.target.value);
          setDraft({});
        }}
      >
        {usable.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>

      <label htmlFor={`${prefix}-name`}>Product name</label>
      <input id={`${prefix}-name`} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      <label htmlFor={`${prefix}-brand`}>Brand</label>
      <input id={`${prefix}-brand`} maxLength={60} value={brand} onChange={(e) => setBrand(e.target.value)} />
      <label htmlFor={`${prefix}-supplier`}>Supplier (optional)</label>
      <input
        id={`${prefix}-supplier`}
        maxLength={60}
        placeholder="Who you buy it from, if not the brand"
        value={supplier}
        onChange={(e) => setSupplier(e.target.value)}
      />
      <label htmlFor={`${prefix}-model`}>Model</label>
      <input id={`${prefix}-model`} maxLength={60} value={model} onChange={(e) => setModel(e.target.value)} />
      <label htmlFor={`${prefix}-sku`}>SKU</label>
      <input
        id={`${prefix}-sku`}
        placeholder={editing ? "" : "Left blank: made from the brand and model"}
        maxLength={40}
        autoCapitalize="characters"
        value={sku}
        onChange={(e) => setSku(e.target.value.toUpperCase())}
      />
      <label htmlFor={`${prefix}-warranty`}>Warranty (months)</label>
      <input id={`${prefix}-warranty`} type="number" min={0} max={600} step={1} inputMode="numeric" value={warranty} onChange={(e) => setWarranty(e.target.value)} />
      <label htmlFor={`${prefix}-desc`}>Description (optional)</label>
      <input id={`${prefix}-desc`} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />

      <SpecInputs category={category} draft={draft} onChange={setDraft} idPrefix={prefix} />

      <NoticeText notice={notice} />
      <button className="button" type="submit" disabled={busy}>
        {busy ? "Saving…" : editing ? "Save product" : "Add product"}
      </button>
    </form>
  );
}

function ProductMarginForm({ product, tenantId }: { product: Product; tenantId: Id<"tenants"> }) {
  const setRule = useMutation(api.margins.setMarginRule);
  const [margin, setMargin] = useState("");
  const [floor, setFloor] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await setRule({
        tenantId,
        scope: "product",
        productId: product.id as Id<"products">,
        marginPercent: Number(margin),
        floorMarginPercent: Number(floor)
      });
      setNotice({ ok: true, text: "Product margin rule saved." });
    } catch (error) {
      setNotice({ ok: false, text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  // The shop price the typed margin would give, worked out as the server does (rounded to the unit).
  const cost = product.pricing?.cost ?? null;
  const typed = Number(margin);
  const preview =
    cost && margin.trim() !== "" && Number.isFinite(typed) && typed >= 0
      ? Math.floor((cost.amountMinor * (10_000 + Math.round(typed * 100)) + 5_000) / 10_000) / 10 ** cost.exponent
      : null;
  return (
    <form className="inline-form" onSubmit={submit}>
      {preview !== null && cost ? (
        <p className="margin-preview">
          {cost.currency} {Number(cost.amount).toLocaleString()} + {typed}% = <strong>shop price {cost.currency} {preview.toLocaleString(undefined, { maximumFractionDigits: cost.exponent })}</strong>
        </p>
      ) : null}
      <label className="visually-hidden" htmlFor={`pm-${product.id}`}>Product margin (%)</label>
      <input id={`pm-${product.id}`} type="number" required min={0} max={1000} step="0.01" inputMode="decimal" placeholder="Margin %" value={margin} onChange={(e) => setMargin(e.target.value)} />
      <label className="visually-hidden" htmlFor={`pf-${product.id}`}>Product floor margin (%)</label>
      <input id={`pf-${product.id}`} type="number" required min={0} max={1000} step="0.01" inputMode="decimal" placeholder="Floor %" value={floor} onChange={(e) => setFloor(e.target.value)} />
      <button className="button button-secondary button-small" type="submit" disabled={busy}>
        {busy ? "Saving…" : "Save margin for this product"}
      </button>
      <NoticeText notice={notice} />
    </form>
  );
}

/** Each change to the product's unit cost or shop price: when, what, who. Loaded when opened. */
function PriceHistory({ productId }: { productId: Id<"products"> }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="price-history" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="link-summary">Price history</summary>
      {open ? <PriceHistoryRows productId={productId} /> : null}
    </details>
  );
}

function PriceHistoryRows({ productId }: { productId: Id<"products"> }) {
  const rows = useQuery(api.products.priceHistory, { productId });
  if (!rows) return <LogoLoader message="Loading products…" />;
  if (rows.length === 0) return <p className="muted">No changes recorded yet. Changes are recorded from 9 December 2026.</p>;
  return (
    <div className="table-scroll">
      <table className="estimate-table">
        <thead>
          <tr><th>When</th><th>Shop price</th><th>Cost price</th><th>Margin</th><th>What changed</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{new Date(r.at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
              <td>{r.shopPrice ? `${r.currency} ${Number(r.shopPrice).toLocaleString()}${r.fixed ? " (fixed)" : ""}` : "Not set"}</td>
              <td>
                {r.cost ? `${r.currency ?? ""} ${Number(r.cost).toLocaleString()}` : "—"}
                {r.costFrom ? <span className="cost-when">{r.costFrom === "supplier" ? r.supplier ?? "Supplier" : "Earlier price list"}</span> : null}
              </td>
              <td>{r.marginPercent !== null ? `${r.marginPercent}%` : "—"}</td>
              <td>{r.cause}{r.by ? <span className="cost-when">by {r.by}</span> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProductCard({
  product,
  tenantId,
  categories,
  canManage
}: {
  product: Product;
  tenantId: Id<"tenants">;
  categories: Category[];
  canManage: boolean;
}) {
  const update = useMutation(api.products.updateProduct);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const category = categories.find((c) => c.id === product.categoryId);

  const specRows = (category?.specFields ?? [])
    .filter((f) => product.specValues[f.key] !== undefined)
    .map((f) => {
      const value = product.specValues[f.key];
      const shown = typeof value === "boolean" ? (value ? "Yes" : "No") : String(value);
      return { key: f.key, label: f.label, shown: f.unit ? `${shown} ${f.unit}` : shown };
    })
    .concat(product.ratings.map((r) => ({ key: r.label, label: r.label, shown: r.value })));

  async function toggleArchive() {
    setError("");
    try {
      await update({
        productId: product.id as Id<"products">,
        name: product.name,
        brand: product.brand,
        supplier: product.supplier,
        model: product.model,
        sku: product.sku,
        warrantyMonths: product.warrantyMonths ?? undefined,
        description: product.description,
        specValues: product.specValues,
        status: product.status === "active" ? "archived" : "active"
      });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <li className={`product-card${product.status === "archived" ? " field-retired" : ""}`}>
      <div className="field-head">
        <div>
          <span className="record-title">{product.name}</span>
          <span className="record-meta">
            {product.brand} {product.model} · <span className="record-code">{product.sku}</span>
          </span>
          {product.supplier && product.supplier !== product.brand ? (
            <span className="record-meta">Supplier: {product.supplier}</span>
          ) : null}
          <span className="record-meta">{product.categoryName}</span>
          <span className="record-meta">
            Added {shortDate(product.addedAt)}
            {product.pricing?.cost
              ? ` · Price updated ${shortDate(product.pricing.cost.since)}${product.pricing.cost.source ? ` (${product.pricing.cost.source})` : ""}`
              : ""}
          </span>
          <span className="pill-row">
            {product.brandInactive ? <span className="pill pill-warn">Inactive brand</span> : null}
            {product.discontinued ? (
              <span className="pill pill-warn">
                Discontinued by brand manager ({product.discontinued.byName}, {shortDate(product.discontinued.at)})
              </span>
            ) : product.status === "archived" ? <span className="pill pill-warn">Archived</span> : null}
            {product.missingCritical.length > 0 ? (
              <span className="pill pill-warn">Cannot validate: missing specs</span>
            ) : null}
            {product.specsOutOfDate ? <span className="pill pill-warn">Specs out of date</span> : null}
          </span>
        </div>
        <div className="price-block">
          {product.listPrice ? (
            <>
              <span className="price">
                {product.listPrice.currency} {Number(product.listPrice.amount).toLocaleString()}
              </span>
              <span className="record-meta">List price</span>
            </>
          ) : (
            <span className="record-meta">Price not set</span>
          )}
        </div>
      </div>

      {product.missingCritical.length > 0 ? (
        <p className="hint">Missing for compatibility checks: {product.missingCritical.join(", ")}.</p>
      ) : null}

      {specRows.length > 0 ? (
        <details>
          <summary className="link-summary">Specifications ({specRows.length})</summary>
          <dl className="spec-list">
            {specRows.map((row) => (
              <div key={row.key}>
                <dt>{row.label}</dt>
                <dd>{row.shown}</dd>
              </div>
            ))}
            {product.warrantyMonths !== null ? (
              <div>
                <dt>Warranty</dt>
                <dd>{product.warrantyMonths} months</dd>
              </div>
            ) : null}
          </dl>
        </details>
      ) : null}

      <details>

        <summary className="link-summary">Images &amp; datasheets</summary>

        <ProductFiles product={product} tenantId={tenantId} canManage={canManage} />

      </details>


      {canManage && product.pricing ? (
        <div className="pricing-box">
          <p className="hint">Restricted to pricing administrators.</p>
          <dl className="spec-list">
            <div>
              <dt>Cost price</dt>
              <dd>
                {product.pricing.cost
                  ? `${product.pricing.cost.currency} ${Number(product.pricing.cost.amount).toLocaleString()}`
                  : "Not set"}
                {product.pricing.cost ? (
                  <span className="cost-when">
                    {product.pricing.cost.from === "supplier"
                      ? `Cheapest supplier cost · ${product.pricing.cost.supplierName ?? "supplier"}, entered ${shortDate(product.pricing.cost.since)}`
                      : `From the earlier price list, until a brand manager or distributor gives a cost`}
                  </span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt>Margin</dt>
              <dd>
                {product.pricing.marginPercent !== null
                  ? `${product.pricing.marginPercent}% (${product.pricing.ruleSource} rule)`
                  : "No margin rule"}
              </dd>
            </div>
            <div>
              <dt>Shop price</dt>
              <dd>
                {product.listPrice ? <strong>{product.listPrice.currency} {Number(product.listPrice.amount).toLocaleString()}</strong> : "Not set"}
                <span className="cost-when">
                  {product.pricing.fixedPrice
                    ? "Fixed shop price (set on Supplier prices)"
                    : product.pricing.cost && product.pricing.marginPercent !== null
                      ? `Cost price + ${product.pricing.marginPercent}% margin`
                      : "Needs a cost price from a brand manager or distributor"}
                </span>
              </dd>
            </div>
            <div>
              <dt>Floor price</dt>
              <dd>
                {product.pricing.floorPrice
                  ? `${product.pricing.floorPrice.currency} ${Number(product.pricing.floorPrice.amount).toLocaleString()} (floor ${product.pricing.floorMarginPercent}%)`
                  : "—"}
              </dd>
            </div>
          </dl>
          <ProductMarginForm product={product} tenantId={tenantId} />
          <PriceHistory productId={product.id as Id<"products">} />
        </div>
      ) : null}

      {error ? (
        <p className="auth-message" role="alert">
          {error}
        </p>
      ) : null}

      {canManage ? (
        <div className="record-actions">
          <button type="button" className="button button-secondary button-small" onClick={() => setEditing((o) => !o)}>
            {editing ? "Close editor" : "Edit"}
          </button>
          <button type="button" className="button button-secondary button-small" onClick={toggleArchive}>
            {product.status === "active" ? "Archive" : "Restore"}
          </button>
        </div>
      ) : null}
      {editing ? (
        <ProductForm
          tenantId={tenantId}
          categories={categories}
          product={product}
          onDone={() => setEditing(false)}
        />
      ) : null}
    </li>
  );
}

function Products({ tenantId }: { tenantId: Id<"tenants"> }) {
  const [filter, setFilter] = useState("");
  const [brand, setBrand] = useState("");
  const [supplier, setSupplier] = useState("");
  const [search, setSearch] = useState("");
  const [addedFrom, setAddedFrom] = useState("");
  const [addedTo, setAddedTo] = useState("");
  const [priceAge, setPriceAge] = useState("");
  const [sort, setSort] = useState("name");
  // Products a brand manager deleted stay out of the list unless asked for.
  const [show, setShow] = useState<"current" | "discontinued">("current");
  const [paging, setPaging] = useState({ key: "", page: 1 });
  const catalogue = useQuery(api.catalogue.listCategories, { tenantId });
  const company = useQuery(api.settings.getCompany, { tenantId });
  const data = useQuery(api.products.productIndex, { tenantId });
  const all = data?.products ?? [];

  const brands = [...new Set(all.map((p) => p.brand))].sort();
  const suppliers = [...new Set(all.map((p) => p.supplier).filter(Boolean))].sort();
  const term = search.trim().toLowerCase();
  const words = searchWords(search);
  const searchOptions: Suggestion[] = [
    ...countInto("category", all.map((p) => ({ value: p.categoryId, label: p.categoryName }))),
    ...countInto("brand", all.map((p) => ({ value: p.brand }))),
    ...countInto("supplier", all.map((p) => ({ value: p.supplier }))),
    ...countInto("product", all.map((p) => ({ value: p.name })))
  ];
  const from = dayBound(addedFrom);
  const to = dayBound(addedTo, true);
  const now = Date.now();
  const textOf = (p: (typeof all)[number]) => `${p.name} ${p.brand} ${p.model} ${p.sku} ${p.categoryName} ${p.supplier} ${p.searchText}`;
  // Exact words first; misspellings only when they find nothing.
  const shown = searchItems(all, textOf, words)
    .filter((p) => {
      if ((show === "discontinued") !== Boolean(p.discontinued)) return false;
      if (filter && p.categoryId !== filter) return false;
      if (brand && p.brand !== brand) return false;
      if (supplier && p.supplier !== supplier) return false;
      if (from !== null && p.addedAt < from) return false;
      if (to !== null && p.addedAt > to) return false;
      const since = p.pricing?.cost?.since ?? null;
      if (priceAge === "never") return since === null;
      if (priceAge) return since !== null && now - since > Number(priceAge) * DAY;
      return true;
    })
    .sort((a, b) => {
      if (sort === "newest") return b.addedAt - a.addedAt;
      if (sort === "stale") return (a.pricing?.cost?.since ?? 0) - (b.pricing?.cost?.since ?? 0);
      return a.name.localeCompare(b.name);
    });
  const filtered = Boolean(filter || brand || supplier || term || from || to || priceAge);
  const filterKey = [show, filter, brand, supplier, term, addedFrom, addedTo, priceAge, sort].join("|");
  const discontinuedCount = all.filter((p) => p.discontinued).length;
  const pageCount = Math.ceil(shown.length / PAGE_SIZE);
  const page = pageFor(paging, filterKey, pageCount);
  const pageIds = shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((p) => p.id);
  const details = useQuery(api.products.productDetails, data ? { tenantId, ids: pageIds } : "skip");
  // Keep the cards that are already on screen while the next page loads.
  const [lastCards, setLastCards] = useState<Product[]>([]);
  if (details && details.products !== lastCards && details.products.map((p) => p.id).join() === pageIds.join()) setLastCards(details.products);
  const cards = details?.products ?? lastCards;

  if (!catalogue || !company || !data) return <p className="muted">Loading products…</p>;

  function goTo(next: number) {
    setPaging({ key: filterKey, page: next });
    document.getElementById("products-heading")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <>
      {data.canManage ? (
        <ProductForm tenantId={tenantId} categories={catalogue.categories} />
      ) : null}

      <section aria-labelledby="products-heading" className="workspace-section">
        <h2 id="products-heading">
          Products ({shown.length === all.length ? all.length : `${shown.length} of ${all.length}`})
        </h2>
        <div className="filter-row">
          <label htmlFor="category-filter">Category</label>
          <select id="category-filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">All categories</option>
            {catalogue.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <label htmlFor="brand-filter">Brand</label>
          <select id="brand-filter" value={brand} onChange={(e) => setBrand(e.target.value)}>
            <option value="">All brands</option>
            {brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          {suppliers.length > 0 ? (
            <>
              <label htmlFor="supplier-filter">Supplier</label>
              <select id="supplier-filter" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
                <option value="">All suppliers</option>
                {suppliers.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </>
          ) : null}
          <SearchSuggest
            id="product-search"
            label="Search products"
            placeholder="Search: e.g. solar panel, Deye, 48V"
            value={search}
            onChange={setSearch}
            suggestions={searchOptions}
            kindLabels={{ category: "Category", brand: "Brand", supplier: "Supplier", product: "Product" }}
            onPick={(s) => {
              // A category, brand or supplier becomes that filter; a product name searches for it.
              if (s.kind === "category") { setSearch(""); setFilter(s.value); }
              else if (s.kind === "brand") { setSearch(""); setBrand(s.value); }
              else if (s.kind === "supplier") { setSearch(""); setSupplier(s.value); }
              else setSearch(s.value);
            }}
          />
        </div>
        <div className="filter-row">
          <label htmlFor="added-from">Added from</label>
          <input id="added-from" type="date" value={addedFrom} onChange={(e) => setAddedFrom(e.target.value)} />
          <label htmlFor="added-to">to</label>
          <input id="added-to" type="date" value={addedTo} onChange={(e) => setAddedTo(e.target.value)} />
          {data.canManage ? (
            <>
              <label htmlFor="price-age">Price last changed</label>
              <select id="price-age" value={priceAge} onChange={(e) => setPriceAge(e.target.value)}>
                <option value="">Any time</option>
                <option value="30">Over 30 days ago</option>
                <option value="60">Over 60 days ago</option>
                <option value="90">Over 90 days ago</option>
                <option value="never">Never priced</option>
              </select>
            </>
          ) : null}
          {data.canManage && discontinuedCount > 0 ? (
            <>
              <label htmlFor="product-show">Show</label>
              <select id="product-show" value={show} onChange={(e) => setShow(e.target.value as "current" | "discontinued")}>
                <option value="current">Current products</option>
                <option value="discontinued">Discontinued by brand managers ({discontinuedCount})</option>
              </select>
            </>
          ) : null}
          <label htmlFor="product-sort">Sort</label>
          <select id="product-sort" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="name">Name</option>
            <option value="newest">Newest added</option>
            {data.canManage ? <option value="stale">Oldest price first</option> : null}
          </select>
          {filtered ? (
            <button
              type="button"
              className="button button-secondary button-small"
              onClick={() => {
                setFilter("");
                setBrand("");
                setSupplier("");
                setSearch("");
                setAddedFrom("");
                setAddedTo("");
                setPriceAge("");
              }}
            >
              Clear filters
            </button>
          ) : null}
        </div>
        {shown.length === 0 ? (
          <p className="muted">
            {all.length === 0 ? `No products yet.${data.canManage ? " Add your first one above." : ""}` : "No products match these filters."}
          </p>
        ) : (
          <>
          {data.truncated ? <p className="hint">Showing the first 3,000 products only.</p> : null}
          <ul className="record-list" aria-busy={!details}>
            {cards.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                tenantId={tenantId}
                categories={catalogue.categories}
                canManage={data.canManage}
              />
            ))}
          </ul>
          <Pager page={page} pageCount={pageCount} onPage={goTo} />
          </>
        )}
      </section>
    </>
  );
}

/**
 * Price lists that come with the app, for brands without a brand manager yet: one tap loads the
 * products, specs, photos, logo and prices (as the earlier price-list cost). Loading again is safe.
 */
function PriceLists({ tenantId }: { tenantId: Id<"tenants"> }) {
  const lists = useQuery(api.priceLists.bundled, { tenantId });
  const logos = useQuery(api.priceLists.bundledLogos, { tenantId });
  const load = useAction(api.priceLists.loadBundled);
  const loadLogo = useAction(api.priceLists.loadLogo);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  if (!lists || lists.length === 0) return null;
  // A list waits while some of its products are missing or (for a list whose prices replace the
  // brand's) while some prices in the catalogue are not the list's yet.
  const waiting = lists.filter((l) => l.present < l.products || l.pricesToUpdate > 0 || l.brandToUpdate > 0 || (l.replacesBrand && l.toReplace > 0));
  const loaded = lists.filter((l) => l.present >= l.products && l.pricesToUpdate === 0 && l.brandToUpdate === 0 && !(l.replacesBrand && l.toReplace > 0));

  async function run(l: NonNullable<typeof lists>[number], photosOnly: boolean) {
    setBusy(l.key);
    setNotice(null);
    try {
      const r = await load({ tenantId, key: l.key, origin: window.location.origin, photosOnly });
      setNotice({
        ok: true,
        text: photosOnly
          ? `${l.brand}: ${r.photos} new photo${r.photos === 1 ? "" : "s"} added${r.logo ? " and the logo updated" : ""}.` +
            (r.discontinued ? ` ${r.discontinued} older ${l.brand} product${r.discontinued === 1 ? "" : "s"} taken off sale.` : "") +
            (r.distribution ? ` ${r.distribution} distribution price${r.distribution === 1 ? "" : "s"} set for the ${l.brand} brand manager.` : "")
          : `${l.brand}: ${r.created} products added, ${r.updated} updated, ${r.costsSet} prices set, ${r.photos} photos${r.logo ? " and the logo" : ""} added.` +
            (r.discontinued ? ` ${r.discontinued} older ${l.brand} product${r.discontinued === 1 ? "" : "s"} taken off sale (marked discontinued; an admin can restore them).` : "") +
            (r.distribution ? ` ${r.distribution} distribution price${r.distribution === 1 ? "" : "s"} set for the ${l.brand} brand manager.` : "")
      });
    } catch (e) {
      setNotice({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="workspace-section pricing-box">
      {logos?.length ? <h2>Brand logos ready to add</h2> : null}
      {logos?.map((l) => (
        <div key={l.id} className="record-card">
          <div>
            <span className="record-title">{l.brand} logo</span>
            <span className="record-meta">
              {l.products ? `For the ${l.products} ${l.brand} product${l.products === 1 ? "" : "s"} in the catalogue` : `No ${l.brand} products in the catalogue yet`}
              {l.hasLogo ? " · replaces the current logo" : ""}
            </span>
          </div>
          <div className="record-actions">
            <button
              type="button"
              className="button"
              disabled={busy !== ""}
              onClick={async () => {
                setBusy(l.id);
                setNotice(null);
                try {
                  const r = await loadLogo({ tenantId, id: l.id, origin: window.location.origin });
                  setNotice({ ok: true, text: `${r.brand}: logo added. The shop shows it now.` });
                } catch (e) {
                  setNotice({ ok: false, text: errorMessage(e) });
                } finally {
                  setBusy("");
                }
              }}
            >
              {busy === l.id ? "Adding…" : `Add ${l.brand} logo`}
            </button>
          </div>
        </div>
      ))}
      {waiting.length ? <h2>Price lists ready to load</h2> : null}
      {waiting.map((l) => (
        <div key={l.key} className="record-card">
          <div>
            <span className="record-title">{l.title}</span>
            <span className="record-meta">
              {l.products} {l.brand} products with specs, {l.photos} photos{l.hasLogo ? ` and the ${l.brand} logo` : ""}
              {l.present ? ` · ${l.present} already in the catalogue` : ""}
              {l.matched ? ` (${l.matched} matched by model to ${l.brand} products already there, which are updated, not added again)` : ""}
              {l.pricesToUpdate ? ` · ${l.pricesToUpdate} with a price to update` : ""}
              {l.brandToUpdate ? ` · ${l.brandToUpdate} to be saved under the brand name ${l.brand}` : ""}.{" "}
              {l.replacesBrand
                ? `Replaces the ${l.brand} range: ${
                    l.toReplace
                      ? `the ${l.toReplace} ${l.brand} product${l.toReplace === 1 ? "" : "s"} not in this list go off sale (marked discontinued; an admin can restore them)`
                      : `no other ${l.brand} products to take off sale`
                  }. `
                : ""}
              {l.updatesDistribution
                ? `Prices are the new distribution price: they go in as the cost price${
                    l.managers ? ` and replace the ${l.brand} brand manager's distribution price` : ` and become the ${l.brand} brand manager's price once one is set up and the list is loaded again`
                  }.`
                : l.distribution
                ? `Prices are the distribution price: they go in as the cost price${
                    l.managers ? ` and as the ${l.brand} brand manager's price` : `; once a ${l.brand} brand manager is set up, tap Update on the loaded list to give them these prices`
                  }.`
                : `Prices go in as the cost price until a ${l.brand} brand manager gives their own.`}
            </span>
          </div>
          <div className="record-actions">
            <button type="button" className="button" disabled={busy !== ""} onClick={() => void run(l, false)}>
              {busy === l.key
                ? "Loading…"
                : l.replacesBrand && l.toReplace
                  ? `Load and replace ${l.brand}`
                  : l.present >= l.products
                    ? l.pricesToUpdate ? `Update ${l.brand} prices` : `Update ${l.brand} products`
                    : `Load ${l.brand}`}
            </button>
          </div>
        </div>
      ))}
      {loaded.length ? (
        <details open={loaded.some((l) => l.photosMissing > 0 || (l.replacesBrand && l.toReplace > 0)) || undefined}>
          <summary><strong>Loaded price lists</strong> ({loaded.length})</summary>
          <p className="hint">Updating adds new photos and the brand logo only; product details and prices stay as they are.</p>
          {loaded.map((l) => (
            <div key={l.key} className="record-card">
              <div>
                <span className="record-title">{l.title}</span>
                <span className="record-meta">
                  All {l.products} {l.brand} products are in the catalogue
                  {l.photosMissing ? ` · ${l.photosMissing} new photo${l.photosMissing === 1 ? "" : "s"} to add` : " · photos up to date"}
                  {l.replacesBrand && l.toReplace ? ` · ${l.toReplace} older ${l.brand} product${l.toReplace === 1 ? "" : "s"} still on sale (Update takes them off)` : ""}
                  {l.distribution && l.managers ? ` · Update gives the ${l.brand} brand manager these distribution prices where they have none` : ""}
                </span>
              </div>
              <div className="record-actions">
                <button type="button" className={l.photosMissing ? "button" : "button button-secondary"} disabled={busy !== ""} onClick={() => void run(l, true)}>
                  {busy === l.key ? "Updating…" : `Update ${l.brand} photos and logo`}
                </button>
              </div>
            </div>
          ))}
        </details>
      ) : null}
      <NoticeText notice={notice} />
    </section>
  );
}

export default function ProductsPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Products">
        {(company) => (
          <>
            {company.role === "super_admin" ? <PriceLists tenantId={company.tenantId} /> : null}
            <Products tenantId={company.tenantId} />
          </>
        )}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
