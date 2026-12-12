"use client";

import { useMemo, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { extractSpecs, type SpecSuggestion } from "../../../../convex/lib/specExtract";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";
import { ProductFiles } from "../products/ProductFiles";
import { BulkUpload } from "./BulkUpload";
import { firstNumber } from "../../../lib/firstNumber";

type Data = FunctionReturnType<typeof api.brandCatalogue.myProducts>;
type Product = Data["products"][number];
type Category = Data["categories"][number];
type Field = Category["specFields"][number];
type SpecValue = number | string | boolean;
type Notice = { ok: boolean; text: string } | null;

const money = (minor: number | null, currency: string, exponent: number) =>
  minor === null ? "no price yet" : `${currency} ${(minor / 10 ** exponent).toLocaleString("en-US", { maximumFractionDigits: exponent })}`;

function NoticeText({ notice }: { notice: Notice }) {
  if (!notice) return null;
  return <p className={notice.ok ? "form-success" : "auth-message"} role="status">{notice.text}</p>;
}

/** Inputs for a category's spec fields, as text so people can type freely; converted on save. */
function SpecFields({ fields, values, onChange }: {
  fields: Field[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
}) {
  return (
    <div className="spec-grid">
      {fields.map((f) => {
        const id = `spec-${f.key}`;
        const label = `${f.label}${f.unit ? ` (${f.unit})` : ""}`;
        if (f.type === "boolean") {
          return (
            <label key={f.key} htmlFor={id} className="spec-check">
              <input id={id} type="checkbox" checked={values[f.key] === "true"} onChange={(e) => onChange(f.key, e.target.checked ? "true" : "")} /> {f.label}
            </label>
          );
        }
        return (
          <div key={f.key} className="spec-field">
            <label htmlFor={id}>{label}</label>
            {f.type === "choice" ? (
              <select id={id} value={values[f.key] ?? ""} onChange={(e) => onChange(f.key, e.target.value)}>
                <option value="">—</option>
                {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : (
              <input id={id} type={f.type === "number" ? "text" : "text"} inputMode={f.type === "number" ? "decimal" : undefined} value={values[f.key] ?? ""} onChange={(e) => onChange(f.key, e.target.value)} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function toInputs(fields: Field[], specValues: Record<string, SpecValue>) {
  const out: Record<string, string> = {};
  for (const f of fields) {
    const v = specValues[f.key];
    if (v === undefined) continue;
    out[f.key] = typeof v === "boolean" ? (v ? "true" : "") : String(v);
  }
  return out;
}

function fromInputs(fields: Field[], inputs: Record<string, string>) {
  const out: Record<string, SpecValue> = {};
  for (const f of fields) {
    const raw = (inputs[f.key] ?? "").trim();
    if (f.type === "boolean") {
      if (raw === "true") out[f.key] = true;
      continue;
    }
    if (!raw) continue;
    if (f.type === "number") {
      // "51.2 V" or "5,120" are read as the number in them.
      const n = firstNumber(raw);
      if (n === null) throw new Error(`${f.label}: enter a number, or leave it empty.`);
      out[f.key] = n;
    } else out[f.key] = raw;
  }
  return out;
}

/** Paste a spec sheet's text; the values found are shown with the line they came from to check. */
function ReadSpecSheet({ fields, onUse }: { fields: Field[]; onUse: (found: SpecSuggestion[]) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [found, setFound] = useState<SpecSuggestion[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  if (!open) {
    return (
      <button type="button" className="button button-secondary button-small" onClick={() => setOpen(true)}>
        Fill specs from a spec sheet
      </button>
    );
  }
  return (
    <div className="spec-reader">
      <p className="hint">
        Open the spec sheet (PDF), select all its text, copy it and paste it here. We find the values for this
        product&apos;s fields. Check each one: when a sheet lists several models side by side, we take the first column.
      </p>
      <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the spec sheet text here" />
      <div className="record-actions">
        <button
          type="button"
          className="button button-small"
          disabled={!text.trim()}
          onClick={() => {
            const result = extractSpecs(text, fields);
            setFound(result);
            setPicked(new Set(result.map((r) => r.key)));
          }}
        >Find the values</button>
        <button type="button" className="button button-small button-secondary" onClick={() => { setOpen(false); setFound(null); setText(""); }}>Close</button>
      </div>
      {found ? (
        found.length === 0 ? (
          <p className="auth-message" role="status">No values found. Type them in, or paste a larger part of the sheet.</p>
        ) : (
          <>
            <table className="estimate-table">
              <thead><tr><th>Use</th><th>Field</th><th>Value</th><th>From the line</th></tr></thead>
              <tbody>
                {found.map((s) => (
                  <tr key={s.key}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Use ${s.label}`}
                        checked={picked.has(s.key)}
                        onChange={(e) => {
                          const next = new Set(picked);
                          if (e.target.checked) next.add(s.key); else next.delete(s.key);
                          setPicked(next);
                        }}
                      />
                    </td>
                    <td>{s.label}</td>
                    <td><strong>{String(s.value)}</strong>{s.unit ? ` ${s.unit}` : ""}</td>
                    <td className="muted">{s.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className="button button-small" onClick={() => { onUse(found.filter((s) => picked.has(s.key))); setOpen(false); setFound(null); setText(""); }}>
              Put the ticked values in the form
            </button>
          </>
        )
      ) : null}
    </div>
  );
}

type Location = NonNullable<Data["supplier"]>["locations"][number];

// ------------------------------------------------------------------ "In stock" box

/** One place the stock is: one of the supplier's warehouses or shops, or a new one ("new") typed here. */
type StockRow = { key: number; locationId: string; pieces: string; newName: string; newWhere: string; newKind: "warehouse" | "shop" };
type StockState = { inStock: boolean; rows: StockRow[] };

let rowKey = 0;
function blankRow(open: Location[], canAdd: boolean, taken: string[] = []): StockRow {
  const free = open.find((l) => !taken.includes(l.id));
  return { key: ++rowKey, locationId: free ? free.id : canAdd ? "new" : "", pieces: "", newName: "", newWhere: "", newKind: "warehouse" };
}

/**
 * The box as it stands: ticked, with a line per place, when the item is in stock anywhere (a
 * place in stock with no count given has an empty quantity).
 */
function stockState(myStock: Record<string, number>, open: Location[], canAdd: boolean, uncounted: string[] = []): StockState {
  const rows = open
    .filter((l) => (myStock[l.id] ?? 0) > 0 || uncounted.includes(l.id))
    .map((l) => ({ ...blankRow(open, canAdd), locationId: l.id as string, pieces: (myStock[l.id] ?? 0) > 0 ? String(myStock[l.id]) : "" }));
  return rows.length ? { inStock: true, rows } : { inStock: false, rows: [blankRow(open, canAdd)] };
}

/** Checks every line before anything is saved; throws the first mistake. */
function checkStock(state: StockState, open: Location[]) {
  if (!state.inStock) return;
  const seen = new Set<string>();
  for (const r of state.rows) {
    const name = r.locationId === "new" ? r.newName.trim() || "The new place" : open.find((l) => l.id === r.locationId)?.name;
    if (!name) throw new Error("Choose where the stock is.");
    if (r.locationId === "new" && (!r.newName.trim() || !r.newWhere.trim())) throw new Error("New warehouse or shop: enter its name and where it is.");
    if (r.locationId !== "new" && seen.has(r.locationId)) throw new Error(`${name} is listed twice.`);
    seen.add(r.locationId);
    // The quantity is optional: empty means in stock, how many not given.
    if (!r.pieces.trim()) continue;
    const n = Number(r.pieces.replace(/,/g, "").trim());
    if (!Number.isInteger(n) || n < 1) throw new Error(`${name}: the quantity must be a whole number of 1 or more, or leave it empty.`);
  }
}

/**
 * Saves the box: adds any new warehouse or shop typed in, then the pieces at each place (every
 * other place then has none; unticked, none anywhere). Returns the lines with new places' ids.
 */
async function saveStock(
  state: StockState,
  tenantId: Id<"tenants">,
  productId: Id<"products">,
  saveLocation: (a: { tenantId: Id<"tenants">; name: string; kind: "warehouse" | "shop"; location: string; active: boolean }) => Promise<{ locationId: Id<"warehouses"> }>,
  setItemStock: (a: { productId: Id<"products">; inStock: boolean; places: { locationId: Id<"warehouses">; onHand?: number }[] }) => Promise<{ changed: boolean }>
) {
  const rows: StockRow[] = [];
  let added = false;
  for (const r of state.inStock ? state.rows : []) {
    if (r.locationId !== "new") rows.push(r);
    else {
      const { locationId } = await saveLocation({ tenantId, name: r.newName, kind: r.newKind, location: r.newWhere, active: true });
      rows.push({ ...r, locationId, newName: "", newWhere: "" });
      added = true;
    }
  }
  const places = rows.map((r) => {
    const raw = r.pieces.replace(/,/g, "").trim();
    return { locationId: r.locationId as Id<"warehouses">, ...(raw ? { onHand: Number(raw) } : {}) };
  });
  const { changed } = await setItemStock({ productId, inStock: state.inStock, places });
  return { rows, changed: changed || added };
}

/** "In stock" tick box; ticked, the quantity at each place, with a way to add a new place. */
function StockPicker({ idPrefix, open, canAdd, value, onChange, hadStock }: {
  idPrefix: string;
  open: Location[];
  canAdd: boolean;
  value: StockState;
  onChange: (next: StockState) => void;
  hadStock: boolean;
}) {
  const setRow = (key: number, patch: Partial<StockRow>) =>
    onChange({ ...value, rows: value.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) });
  const taken = value.rows.map((r) => r.locationId);
  const canAddRow = canAdd || open.some((l) => !taken.includes(l.id));

  return (
    <div className="stock-picker">
      <label className="check-row">
        <input type="checkbox" checked={value.inStock} onChange={(e) => onChange({ ...value, inStock: e.target.checked })} /> In stock
      </label>
      {!value.inStock && hadStock ? <p className="hint">Saving sets this item to 0 pieces at all your places.</p> : null}
      {value.inStock ? <p className="hint">Leave the quantity empty if you don&apos;t know how many.</p> : null}
      {value.inStock && open.length === 0 && !canAdd ? (
        <p className="muted">Your team lead has no warehouse or shop yet. Ask them to add one.</p>
      ) : null}
      {value.inStock
        ? value.rows.map((r) => (
            <div className="stock-place" key={r.key}>
              <div className="spec-grid">
                <div className="spec-field">
                  <label htmlFor={`${idPrefix}-loc-${r.key}`}>Location</label>
                  <select id={`${idPrefix}-loc-${r.key}`} value={r.locationId} onChange={(e) => setRow(r.key, { locationId: e.target.value })}>
                    {r.locationId === "" ? <option value="">Choose…</option> : null}
                    {open.map((l) => (
                      <option key={l.id} value={l.id}>{l.name}{l.location ? ` (${l.location})` : ""}</option>
                    ))}
                    {canAdd ? <option value="new">+ New warehouse or shop</option> : null}
                  </select>
                </div>
                <div className="spec-field">
                  <label htmlFor={`${idPrefix}-qty-${r.key}`}>Quantity (pieces, optional)</label>
                  <input id={`${idPrefix}-qty-${r.key}`} inputMode="numeric" value={r.pieces} onChange={(e) => setRow(r.key, { pieces: e.target.value })} />
                </div>
              </div>
              {r.locationId === "new" ? (
                <div className="spec-grid">
                  <div className="spec-field">
                    <label htmlFor={`${idPrefix}-nn-${r.key}`}>Name of the warehouse or shop</label>
                    <input id={`${idPrefix}-nn-${r.key}`} maxLength={80} value={r.newName} onChange={(e) => setRow(r.key, { newName: e.target.value })} />
                  </div>
                  <div className="spec-field">
                    <label htmlFor={`${idPrefix}-nk-${r.key}`}>Type</label>
                    <select id={`${idPrefix}-nk-${r.key}`} value={r.newKind} onChange={(e) => setRow(r.key, { newKind: e.target.value as "warehouse" | "shop" })}>
                      <option value="warehouse">Warehouse</option>
                      <option value="shop">Shop</option>
                    </select>
                  </div>
                  <div className="spec-field">
                    <label htmlFor={`${idPrefix}-nw-${r.key}`}>Where it is (town, street or landmark)</label>
                    <input id={`${idPrefix}-nw-${r.key}`} maxLength={160} value={r.newWhere} onChange={(e) => setRow(r.key, { newWhere: e.target.value })} />
                  </div>
                </div>
              ) : null}
              {value.rows.length > 1 ? (
                <button type="button" className="link-button" onClick={() => onChange({ ...value, rows: value.rows.filter((x) => x.key !== r.key) })}>
                  Remove this location
                </button>
              ) : null}
            </div>
          ))
        : null}
      {value.inStock && canAddRow ? (
        <button type="button" className="button button-small button-secondary" onClick={() => onChange({ ...value, rows: [...value.rows, blankRow(open, canAdd, taken)] })}>
          Add another location
        </button>
      ) : null}
    </div>
  );
}

/** A supplier's own cost price for a product and whether, and where, they have it in stock. */
function SupplyEditor({ tenantId, product, data }: { tenantId: Id<"tenants">; product: Product; data: Data }) {
  const setCost = useMutation(api.suppliers.setMyCost);
  const saveLocation = useMutation(api.suppliers.saveLocation);
  const setItemStock = useMutation(api.suppliers.setMyItemStock);
  const open = (data.supplier?.locations ?? []).filter((l) => l.active);
  // Only the supplier themself adds places; a team member uses their team lead's.
  const canAdd = data.supplier?.name === null;
  const [cost, setCostText] = useState(product.myCostMinor !== null ? String(product.myCostMinor / 10 ** data.exponent) : "");
  const [stock, setStock] = useState<StockState>(() => stockState(product.myStock, open, canAdd, product.myUncounted));
  const hadStock = Object.values(product.myStock).some((n) => n > 0) || product.myUncounted.length > 0;
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  async function save() {
    setBusy(true);
    setNotice(null);
    try {
      const raw = cost.replace(/,/g, "").trim();
      const value = raw ? Number(raw) : null;
      if (value !== null && (!Number.isFinite(value) || value <= 0)) throw new Error("Distribution price: enter an amount above 0, or leave it empty.");
      checkStock(stock, open);
      let changed = (await setCost({ productId: product.id, cost: value })).changed;
      const saved = await saveStock(stock, tenantId, product.id, saveLocation, setItemStock);
      changed = saved.changed || changed;
      if (stock.inStock) setStock({ inStock: true, rows: saved.rows });
      setNotice({ ok: true, text: changed ? "Saved. The super admin sees your distribution price and stock." : "Nothing changed." });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error && !("data" in e) ? e.message : errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel-form">
      <h4>Your distribution price and stock</h4>
      <p className="hint">
        Your distribution price: what you charge the app for one piece{data.supplier?.name ? ` (for ${data.supplier.name})` : ""}. Only you and
        the super admin see it. Tick <strong>In stock</strong> if you have this item, then where (and how many pieces, if you know).
      </p>
      <div className="spec-grid">
        <div className="spec-field">
          <label htmlFor={`c-${product.id}`}>Distribution price ({data.currency})</label>
          <input id={`c-${product.id}`} inputMode="decimal" value={cost} onChange={(e) => setCostText(e.target.value)} />
        </div>
      </div>
      <StockPicker idPrefix={`s-${product.id}`} open={open} canAdd={canAdd} value={stock} onChange={setStock} hadStock={hadStock} />
      <div className="record-actions">
        <button type="button" className="button button-small" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save distribution price and stock"}</button>
      </div>
      <NoticeText notice={notice} />
    </div>
  );
}

/** A supplier's warehouses and shops: where their stock is. */
function SupplierLocations({ tenantId, locations }: { tenantId: Id<"tenants">; locations: Location[] }) {
  const save = useMutation(api.suppliers.saveLocation);
  const blank = { name: "", kind: "warehouse" as "warehouse" | "shop", location: "", active: true };
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState(blank);
  const [notice, setNotice] = useState<Notice>(null);

  async function submit() {
    setNotice(null);
    try {
      await save({ tenantId, locationId: editing && editing !== "new" ? (editing as Id<"warehouses">) : undefined, ...form });
      setEditing(null);
      setForm(blank);
      setNotice({ ok: true, text: "Saved." });
    } catch (e) {
      setNotice({ ok: false, text: errorMessage(e) });
    }
  }

  return (
    <section className="workspace-section">
      <h3>My warehouses and shops</h3>
      <p className="hint">Where your stock is. The super admin sees each location with its pieces when choosing who supplies an order.</p>
      {locations.length === 0 ? <p className="muted">None yet. Add the first one.</p> : null}
      <ul className="record-list">
        {locations.map((l) => (
          <li key={l.id} className="record-card">
            <div>
              <span className="record-title">
                {l.kind === "shop" ? "🏪" : "🏭"} {l.name} {l.active ? null : <span className="pill pill-warn">Closed</span>}
              </span>
              <span className="record-meta">{l.kind === "shop" ? "Shop" : "Warehouse"} · {l.location}</span>
            </div>
            <div className="record-actions">
              <button
                type="button"
                className="button button-small button-secondary"
                onClick={() => { setEditing(l.id); setForm({ name: l.name, kind: l.kind, location: l.location, active: l.active }); setNotice(null); }}
              >Edit</button>
            </div>
          </li>
        ))}
      </ul>
      {editing ? (
        <div className="panel-form">
          <label htmlFor="loc-name">Name</label>
          <input id="loc-name" value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <label htmlFor="loc-kind">Type</label>
          <select id="loc-kind" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as "warehouse" | "shop" })}>
            <option value="warehouse">Warehouse</option>
            <option value="shop">Shop</option>
          </select>
          <label htmlFor="loc-where">Where it is (town, street or landmark)</label>
          <input id="loc-where" value={form.location} maxLength={160} onChange={(e) => setForm({ ...form, location: e.target.value })} />
          {editing !== "new" ? (
            <label className="check-row">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Open (untick if it has closed)
            </label>
          ) : null}
          <div className="record-actions">
            <button type="button" className="button button-small" onClick={() => void submit()}>Save</button>
            <button type="button" className="button button-small button-secondary" onClick={() => { setEditing(null); setForm(blank); }}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className="button button-secondary" onClick={() => { setEditing("new"); setForm(blank); setNotice(null); }}>Add a warehouse or shop</button>
      )}
      <NoticeText notice={notice} />
    </section>
  );
}

function ProductEditor({ tenantId, product, category, data, brands }: {
  tenantId: Id<"tenants">;
  product: Product;
  category: Category | undefined;
  data: Data;
  brands: string[] | null;
}) {
  const update = useMutation(api.products.updateProduct);
  const setPrice = useMutation(api.stock.setSellingPrice);
  const setAvailability = useMutation(api.stock.setProductAvailability);
  const discontinue = useMutation(api.products.discontinueProduct);
  const restore = useMutation(api.products.restoreDiscontinued);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteNotice, setDeleteNotice] = useState<Notice>(null);
  const fields = category?.specFields ?? [];
  const [form, setForm] = useState({
    name: product.name, brand: product.brand, model: product.model, sku: product.sku,
    warranty: product.warrantyMonths ? String(product.warrantyMonths) : "", description: product.description
  });
  const [specs, setSpecs] = useState(() => toInputs(fields, product.specValues as Record<string, SpecValue>));
  const [price, setPriceText] = useState(product.sellingPrice !== null ? String(product.sellingPrice) : "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [priceNotice, setPriceNotice] = useState<Notice>(null);

  async function save() {
    setBusy(true);
    setNotice(null);
    try {
      const warrantyMonths = form.warranty.trim() ? Number(form.warranty) : undefined;
      if (warrantyMonths !== undefined && (!Number.isInteger(warrantyMonths) || warrantyMonths < 0)) throw new Error("Warranty: whole months, e.g. 24.");
      const result = await update({
        productId: product.id, name: form.name, brand: form.brand, model: form.model, sku: form.sku,
        warrantyMonths, description: form.description || undefined, specValues: fromInputs(fields, specs), status: product.status
      });
      setNotice({ ok: true, text: result.changed ? "Saved. The shop shows the new details." : "Nothing changed." });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error && !("data" in e) ? e.message : errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  async function savePrice(clear: boolean) {
    setPriceNotice(null);
    try {
      const value = clear ? null : Number(price.replace(/,/g, ""));
      if (value !== null && (!Number.isFinite(value) || value <= 0)) throw new Error("Enter a price above 0.");
      const result = await setPrice({ productId: product.id, price: value });
      setPriceNotice({ ok: true, text: !result.changed ? "Nothing changed." : clear ? "The price now comes from cost and margin." : "Price saved. The shop shows it now." });
      if (clear) setPriceText("");
    } catch (e) {
      setPriceNotice({ ok: false, text: e instanceof Error && !("data" in e) ? e.message : errorMessage(e) });
    }
  }

  return (
    <div className="brand-editor">
      <div className="spec-grid">
        <div className="spec-field">
          <label htmlFor={`n-${product.id}`}>Name *</label>
          <input id={`n-${product.id}`} value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div className="spec-field">
          <label htmlFor={`b-${product.id}`}>Brand *</label>
          <input id={`b-${product.id}`} value={form.brand} list={brands ? `brands-${product.id}` : undefined} maxLength={60} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
          {brands ? <datalist id={`brands-${product.id}`}>{brands.map((b) => <option key={b} value={b} />)}</datalist> : null}
        </div>
        <div className="spec-field">
          <label htmlFor={`m-${product.id}`}>Model *</label>
          <input id={`m-${product.id}`} value={form.model} maxLength={80} onChange={(e) => setForm({ ...form, model: e.target.value })} />
        </div>
        <div className="spec-field">
          <label htmlFor={`s-${product.id}`}>SKU *</label>
          <input id={`s-${product.id}`} value={form.sku} maxLength={40} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
        </div>
        <div className="spec-field">
          <label htmlFor={`w-${product.id}`}>Warranty (months)</label>
          <input id={`w-${product.id}`} inputMode="numeric" value={form.warranty} onChange={(e) => setForm({ ...form, warranty: e.target.value })} />
        </div>
      </div>
      <label htmlFor={`d-${product.id}`}>Description customers see</label>
      <textarea id={`d-${product.id}`} rows={3} maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />

      <h4>Specifications {category ? <span className="muted">({category.name})</span> : null}</h4>
      <ReadSpecSheet
        fields={fields}
        onUse={(found) => {
          const next = { ...specs };
          for (const s of found) next[s.key] = String(s.value);
          setSpecs(next);
          setNotice({ ok: true, text: `${found.length} value${found.length === 1 ? "" : "s"} put in the form. Check them, then Save.` });
        }}
      />
      <SpecFields fields={fields} values={specs} onChange={(key, value) => setSpecs({ ...specs, [key]: value })} />
      <div className="record-actions">
        <button type="button" className="button" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save details and specs"}</button>
      </div>
      <NoticeText notice={notice} />

      {data.supplier ? <SupplyEditor tenantId={tenantId} product={product} data={data} /> : null}

      {data.setsShopPrice ? <h4>Shop price</h4> : null}
      {data.setsShopPrice ? (
        <>
          <p className="hint">
            The shop shows {money(product.listPriceMinor, data.currency, data.exponent)} now. Compare suppliers&apos; costs on the{" "}
            <a href="/dashboard/supplier-prices">Supplier prices</a> page.
          </p>
          <div className="upload-row">
            <label className="visually-hidden" htmlFor={`p-${product.id}`}>Shop price ({data.currency})</label>
            <input id={`p-${product.id}`} inputMode="decimal" placeholder={`Price in ${data.currency}`} value={price} onChange={(e) => setPriceText(e.target.value)} />
            <button type="button" className="button button-small" onClick={() => void savePrice(false)}>Save price</button>
            {product.sellingPrice !== null ? (
              <button type="button" className="button button-small button-secondary" onClick={() => void savePrice(true)}>Use cost and margin</button>
            ) : null}
          </div>
        </>
      ) : null}
      <NoticeText notice={priceNotice} />

      <h4>On sale</h4>
      <label>
        <input
          type="checkbox"
          checked={product.status === "active"}
          onChange={async (e) => {
            try {
              await setAvailability({ productId: product.id, forSale: e.target.checked });
            } catch (err) {
              setPriceNotice({ ok: false, text: errorMessage(err) });
            }
          }}
        />{" "}
        Shown in the shop and available to sell
      </label>

      <h4>Photos and spec sheets</h4>
      <ProductFiles product={{ id: product.id, name: product.name }} tenantId={tenantId} canManage />

      {product.discontinued && data.admin ? (
        <>
          <h4>Deleted by the brand manager</h4>
          <p className="hint">
            {product.discontinued.byName} deleted this product on {new Date(product.discontinued.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}.
            It is off sale and hidden from the brand&apos;s team and distributors. Restoring it brings it back to their catalogue, still off sale.
          </p>
          <div className="record-actions">
            <button
              type="button"
              className="button button-secondary"
              onClick={async () => {
                try {
                  await restore({ productId: product.id });
                  setDeleteNotice({ ok: true, text: "Restored to the brand catalogue. Tick On sale to sell it again." });
                } catch (err) {
                  setDeleteNotice({ ok: false, text: errorMessage(err) });
                }
              }}
            >
              Restore to brand catalogue
            </button>
          </div>
        </>
      ) : null}

      {data.role === "brand_manager" ? (
        <>
          <h4>Delete product</h4>
          {confirmDelete ? (
            <div className="delete-confirm">
              <p>
                Delete <strong>{product.name}</strong>? It goes off sale and leaves your catalogue. The super admin keeps it on record as discontinued.
              </p>
              <div className="record-actions">
                <button
                  type="button"
                  className="button button-danger"
                  onClick={async () => {
                    try {
                      await discontinue({ productId: product.id });
                    } catch (err) {
                      setDeleteNotice({ ok: false, text: errorMessage(err) });
                    }
                  }}
                >
                  Yes, delete it
                </button>
                <button type="button" className="button button-secondary" onClick={() => setConfirmDelete(false)}>Cancel</button>
              </div>
            </div>
          ) : (
            <button type="button" className="button button-danger-outline" onClick={() => setConfirmDelete(true)}>Delete product</button>
          )}
        </>
      ) : null}
      <NoticeText notice={deleteNotice} />
    </div>
  );
}

/** A spec value as people read it: "48 V", "Yes". */
function specText(f: Field, value: SpecValue | undefined) {
  if (value === undefined || value === "") return null;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return `${value}${f.unit ? ` ${f.unit}` : ""}`;
}

/**
 * A distributor's view of an item: the brand manager's details to read, and their own cost price,
 * stock and locations to give. Nothing about the product itself can be changed here.
 */
function CarryItem({ tenantId, product, category, data }: { tenantId: Id<"tenants">; product: Product; category: Category | undefined; data: Data }) {
  const specs = (category?.specFields ?? [])
    .map((f) => ({ f, text: specText(f, (product.specValues as Record<string, SpecValue>)[f.key]) }))
    .filter((r) => r.text !== null);
  return (
    <div className="brand-editor">
      <p className="hint">
        Details, specs and warranty are set by the brand manager. Give your own distribution price and where you have this item.
      </p>
      <dl className="spec-list carry-details">
        <div><dt>Brand</dt><dd>{product.brand}</dd></div>
        <div><dt>Model</dt><dd>{product.model}</dd></div>
        <div><dt>SKU</dt><dd>{product.sku}</dd></div>
        <div><dt>Warranty</dt><dd>{product.warrantyMonths ? `${product.warrantyMonths} months` : "Not set"}</dd></div>
      </dl>
      {product.description ? <p>{product.description}</p> : null}
      {specs.length ? (
        <details>
          <summary className="link-summary">Specifications ({specs.length})</summary>
          <dl className="spec-list">
            {specs.map(({ f, text }) => <div key={f.key}><dt>{f.label}</dt><dd>{text}</dd></div>)}
          </dl>
        </details>
      ) : null}
      <details>
        <summary className="link-summary">Photos and spec sheets</summary>
        <ProductFiles product={{ id: product.id, name: product.name }} tenantId={tenantId} canManage={false} />
      </details>
      {data.supplier ? <SupplyEditor tenantId={tenantId} product={product} data={data} /> : null}
    </div>
  );
}

function NewProduct({ tenantId, data, onCreated }: { tenantId: Id<"tenants">; data: Data; onCreated: (id: string) => void }) {
  const create = useMutation(api.products.createProduct);
  const saveLocation = useMutation(api.suppliers.saveLocation);
  const setItemStock = useMutation(api.suppliers.setMyItemStock);
  const places = (data.supplier?.locations ?? []).filter((l) => l.active);
  const canAdd = data.supplier?.name === null;
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ categoryId: "", name: "", brand: data.brands?.[0] ?? "", model: "", sku: "" });
  const [specs, setSpecs] = useState<Record<string, string>>({});
  const [stock, setStock] = useState<StockState>(() => stockState({}, places, canAdd));
  const [notice, setNotice] = useState<Notice>(null);
  // No category chosen: the product goes in Accessories (or the first category) until it is moved.
  const fallbackCategory = data.categories.find((c) => c.key === "accessory") ?? data.categories[0];
  const categoryId = form.categoryId || fallbackCategory?.id || "";
  const fields = data.categories.find((c) => c.id === form.categoryId)?.specFields ?? [];
  if (!open) {
    return (
      <button type="button" className="button button-secondary" onClick={() => { setStock(stockState({}, places, canAdd)); setOpen(true); }}>
        Add a product
      </button>
    );
  }
  return (
    <div className="panel-form">
      <h3>New product</h3>
      <p className="hint">Every field is optional: save what you have and fill the rest later.</p>
      <label htmlFor="np-cat">Category</label>
      <select id="np-cat" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
        <option value="">{fallbackCategory ? `Not chosen (goes in ${fallbackCategory.name})` : "Choose…"}</option>
        {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <label htmlFor="np-name">Name</label>
      <input id="np-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      <label htmlFor="np-brand">Brand</label>
      <input id="np-brand" value={form.brand} list="np-brands" onChange={(e) => setForm({ ...form, brand: e.target.value })} />
      {data.brands ? <datalist id="np-brands">{data.brands.map((b) => <option key={b} value={b} />)}</datalist> : null}
      <label htmlFor="np-model">Model</label>
      <input id="np-model" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
      <label htmlFor="np-sku">SKU (your product code)</label>
      <input id="np-sku" value={form.sku} placeholder="Left blank: made from the brand and model" onChange={(e) => setForm({ ...form, sku: e.target.value })} />
      {fields.length ? (
        <>
          <h4>Specifications</h4>
          <ReadSpecSheet
            fields={fields}
            onUse={(found) => {
              const next = { ...specs };
              for (const s of found) next[s.key] = String(s.value);
              setSpecs(next);
            }}
          />
          <SpecFields fields={fields} values={specs} onChange={(key, value) => setSpecs({ ...specs, [key]: value })} />
        </>
      ) : null}
      {data.supplier ? (
        <>
          <h4>Stock</h4>
          <StockPicker idPrefix="np" open={places} canAdd={canAdd} value={stock} onChange={setStock} hadStock={false} />
        </>
      ) : null}
      <p className="hint">
        {data.setsShopPrice ? "Add the price, photos and spec sheets after creating it." : "Add your distribution price, photos and spec sheets after creating it."}
      </p>
      <div className="record-actions">
        <button
          type="button"
          className="button"
          disabled={!categoryId}
          onClick={async () => {
            setNotice(null);
            let created: Id<"products"> | null = null;
            try {
              if (data.supplier) checkStock(stock, places);
              const { productId } = await create({
                tenantId, categoryId: categoryId as Id<"productCategories">, name: form.name, brand: form.brand, model: form.model, sku: form.sku,
                specValues: fromInputs(fields, specs)
              });
              created = productId;
              if (data.supplier && stock.inStock) await saveStock(stock, tenantId, productId, saveLocation, setItemStock);
              setOpen(false);
              setForm({ ...form, name: "", model: "", sku: "" });
              setSpecs({});
              setStock(stockState({}, places, canAdd));
              onCreated(productId);
            } catch (e) {
              const text = e instanceof Error && !("data" in e) ? e.message : errorMessage(e);
              // The product was made but its stock was not saved: open it to try the stock again.
              if (created) onCreated(created);
              setNotice({ ok: false, text: created ? `The product was created, but its stock was not saved: ${text} Enter it again below the product.` : text });
            }
          }}
        >Create</button>
        <button type="button" className="button button-secondary" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      <NoticeText notice={notice} />
    </div>
  );
}

/**
 * Brands in the shop: logos for each brand's button and store (the super admin for every brand, a
 * brand manager for theirs), and which brands the public shop shows (the super admin only).
 */
/** A distributor picks the brands they distribute; the items of those brands then appear below. */
function MyBrands({ tenantId }: { tenantId: Id<"tenants"> }) {
  const data = useQuery(api.staff.myBrandChoices, { tenantId });
  const save = useMutation(api.staff.setMyBrands);
  const [picking, setPicking] = useState<Set<string> | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  if (!data) return null;
  const nameOf = (key: string) => data.brands.find((b) => b.key === key)?.name ?? key;
  return (
    <div className="pricing-box">
      <h3>Brands I distribute</h3>
      <p>{data.chosen.length ? data.chosen.map(nameOf).join(", ") : "None yet. Choose the brands you distribute to see their items."}</p>
      {picking ? (
        <>
          <div className="brand-picker">
            {data.brands.map((b) => (
              <label key={b.key}>
                <input
                  type="checkbox"
                  checked={picking.has(b.key)}
                  onChange={(e) => {
                    const next = new Set(picking);
                    if (e.target.checked) next.add(b.key);
                    else next.delete(b.key);
                    setPicking(next);
                  }}
                />{" "}
                {b.name} <span className="muted">({b.products} item{b.products === 1 ? "" : "s"})</span>
              </label>
            ))}
          </div>
          <div className="record-actions">
            <button
              type="button"
              className="button button-small"
              onClick={async () => {
                try {
                  await save({ tenantId, brands: [...picking] });
                  setPicking(null);
                  setNotice({ ok: true, text: "Saved. Your list below shows these brands' items." });
                } catch (e) {
                  setNotice({ ok: false, text: errorMessage(e) });
                }
              }}
            >
              Save my brands
            </button>
            <button type="button" className="button button-small button-secondary" onClick={() => setPicking(null)}>Cancel</button>
          </div>
        </>
      ) : (
        <button type="button" className="button button-small button-secondary" onClick={() => { setNotice(null); setPicking(new Set(data.chosen)); }}>
          Choose brands
        </button>
      )}
      <NoticeText notice={notice} />
    </div>
  );
}

function BrandLogos({ tenantId, admin }: { tenantId: Id<"tenants">; admin: boolean }) {
  const brands = useQuery(api.brandLogos.editableBrands, { tenantId });
  const uploadUrl = useMutation(api.brandLogos.logoUploadUrl);
  const setLogo = useAction(api.brandLogos.setLogo);
  const removeLogo = useMutation(api.brandLogos.removeLogo);
  const setBrandInShop = useMutation(api.shopBrands.setBrandInShop);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  if (!brands || brands.length === 0) return null;

  async function upload(brand: string, file: File | undefined) {
    if (!file) return;
    setBusy(brand);
    setNotice(null);
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("A logo can be at most 2 MB.");
      const url = await uploadUrl({ tenantId, brand });
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
      if (!response.ok) throw new Error("The upload failed. Please try again.");
      const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
      await setLogo({ tenantId, brand, storageId });
      setNotice({ ok: true, text: `Logo saved for ${brand}. The shop shows it now.` });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error && !("data" in e) ? e.message : errorMessage(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="workspace-section">
      <h3>Brands in the shop</h3>
      <p className="hint">
        {admin ? <>Untick <strong>Shown in the shop</strong> to take a brand out of the public shop: customers can no longer see or order its products. They stay in the catalogue for staff and quotes. </> : null}
        Logos are shown on each brand&apos;s button and store in the shop. PNG, JPEG or WebP up to 2 MB; a wide logo on a plain or see-through background looks best.
      </p>
      <ul className="record-list">
        {brands.map((b) => (
          <li key={b.key} className="record-card brand-logo-row">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {b.logoUrl ? <img className="brand-logo-preview" src={b.logoUrl} alt={`${b.name} logo`} /> : <span className="brand-logo-preview brand-thumb-empty" aria-hidden="true">🏷️</span>}
            <div>
              <span className="record-title">{b.name} {b.inShop ? null : <span className="pill pill-warn">Inactive</span>}</span>
              <span className="record-meta">{b.products} product{b.products === 1 ? "" : "s"}{b.logoUrl ? "" : " · no logo yet"}</span>
            </div>
            <div className="record-actions">
              {admin ? (
                <label className="spec-check">
                  <input
                    type="checkbox"
                    checked={b.inShop}
                    disabled={busy !== null}
                    onChange={async (e) => {
                      const shown = e.target.checked;
                      setNotice(null);
                      setBusy(`shop:${b.name}`);
                      try {
                        await setBrandInShop({ tenantId, brand: b.name, shown });
                        setNotice({ ok: true, text: shown ? `${b.name} is active again: back in the shop and recommendations.` : `${b.name} is inactive: out of the shop and recommendations. Its products stay here for you.` });
                      } catch (err) {
                        setNotice({ ok: false, text: errorMessage(err) });
                      } finally {
                        setBusy(null);
                      }
                    }}
                  /> Active (in the shop and recommendations)
                </label>
              ) : null}
              <label className="button button-small" aria-disabled={busy === b.name}>
                {busy === b.name ? "Uploading…" : b.logoUrl ? "Change logo" : "Upload logo"}
                <input
                  className="visually-hidden"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={busy !== null}
                  onChange={(e) => { void upload(b.name, e.target.files?.[0]); e.target.value = ""; }}
                />
              </label>
              {b.logoUrl ? (
                <button type="button" className="button button-small button-secondary" disabled={busy !== null} onClick={async () => {
                  setNotice(null);
                  try { await removeLogo({ tenantId, brand: b.name }); } catch (e) { setNotice({ ok: false, text: errorMessage(e) }); }
                }}>Remove</button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <NoticeText notice={notice} />
    </section>
  );
}

function BrandCatalogue({ tenantId }: { tenantId: Id<"tenants"> }) {
  const data = useQuery(api.brandCatalogue.myProducts, { tenantId });
  const [search, setSearch] = useState("");
  const [onlyOnSale, setOnlyOnSale] = useState(false);
  const [onlyMine, setOnlyMine] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const categoryById = useMemo(() => new Map((data?.categories ?? []).map((c) => [c.id as string, c])), [data]);

  if (!data) return <p className="muted">Loading your products…</p>;
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const pieces = (p: Product) => Object.values(p.myStock).reduce((s, n) => s + n, 0);
  const shown = data.products.filter((p) =>
    (!onlyOnSale || p.status === "active") &&
    (!onlyMine || p.myCostMinor !== null || pieces(p) > 0 || p.myUncounted.length > 0) &&
    words.every((w) => `${p.name} ${p.brand} ${p.model} ${p.sku} ${p.categoryName}`.toLowerCase().includes(w))
  );

  return (
    <section className="workspace-section">
      <h2>{data.admin ? "Brand catalogue" : "My products, stock & costs"}</h2>
      <p className="hint">
        {data.brands
          ? <>Your brands: <strong>{data.brands.length ? data.brands.join(", ") : data.role === "distributor" || data.role === "reseller" ? "none yet: choose them below" : "none yet: ask the super admin to give you your brands"}</strong>. </>
          : "Every brand. "}
        {!data.editsDetails
          ? "Your brands' items, as their brand managers set them up. Tick Only items I supply to see what you carry; for each item you have, give your distribution price, how many pieces and where."
          : data.supplier
            ? "Add your warehouses and shops, then for each item your distribution price, how many pieces you have where, photos and specs."
            : "What you change here is what customers see in the shop: photos, price, specifications, warranty and spec sheets."}
      </p>
      {data.supplier && data.supplier.name === null ? <SupplierLocations tenantId={tenantId} locations={data.supplier.locations} /> : null}
      {data.supplier && data.supplier.name !== null ? (
        <p className="hint">You enter cost prices and stock for {data.supplier.name}, at their warehouses and shops.</p>
      ) : null}
      {data.role === "distributor" || data.role === "reseller" ? <MyBrands tenantId={tenantId} /> : null}
      {data.role === "super_admin" || data.role === "brand_manager" ? <BrandLogos tenantId={tenantId} admin={data.role === "super_admin"} /> : null}
      {data.editsDetails ? (
        <div className="record-actions">
          <NewProduct tenantId={tenantId} data={data} onCreated={(id) => setOpenId(id)} />
          <BulkUpload tenantId={tenantId} data={data} />
        </div>
      ) : null}
      <div className="upload-row">
        <label className="visually-hidden" htmlFor="bc-search">Search</label>
        <input id="bc-search" className="catalogue-search" type="search" placeholder="Search name, model or SKU" value={search} onChange={(e) => setSearch(e.target.value)} />
        <label><input type="checkbox" checked={onlyOnSale} onChange={(e) => setOnlyOnSale(e.target.checked)} /> On sale only</label>
        {data.supplier ? (
          <label><input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> Only items I supply</label>
        ) : null}
      </div>
      <p className="muted">{shown.length} of {data.products.length} products</p>
      <ul className="record-list">
        {shown.map((p) => (
          <li key={p.id}>
            <div className="record-card brand-product">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {p.imageUrl ? <img className="brand-thumb" src={p.imageUrl} alt="" loading="lazy" /> : <span className="brand-thumb brand-thumb-empty" aria-hidden="true">📦</span>}
              <div className="brand-product-text">
                <span className="record-title">
                  {p.name}{" "}
                  {p.discontinued ? <span className="pill pill-warn">Discontinued by brand manager</span> : p.status !== "active" ? <span className="pill pill-warn">Off sale</span> : null}
                </span>
                <span className="record-meta">{p.brand} · {p.model} · {p.sku} · {p.categoryName}</span>
                <span className="record-meta">
                  {data.setsShopPrice ? `Shop ${money(p.listPriceMinor, data.currency, data.exponent)} · ` : ""}
                  {p.warrantyMonths ? `${p.warrantyMonths} months warranty` : "no warranty set"}
                  {` · ${p.images} photo${p.images === 1 ? "" : "s"} · ${p.datasheets} spec sheet${p.datasheets === 1 ? "" : "s"}`}
                </span>
                {data.supplier ? (
                  <span className="record-meta">
                    Your distribution price: {p.myCostMinor === null ? "not given" : money(p.myCostMinor, data.currency, data.exponent)} ·{" "}
                    {pieces(p) > 0 ? (
                      <span className="pill">In stock: {pieces(p)} piece{pieces(p) === 1 ? "" : "s"}{p.myUncounted.length ? " + more" : ""}</span>
                    ) : p.myUncounted.length ? (
                      <span className="pill">In stock</span>
                    ) : <span className="pill pill-warn">Not in stock</span>}
                  </span>
                ) : null}
              </div>
              <div className="record-actions">
                <button type="button" className="button button-small button-secondary" aria-expanded={openId === p.id} onClick={() => setOpenId(openId === p.id ? null : p.id)}>
                  {openId === p.id ? "Close" : data.editsDetails ? "Edit" : "My price & stock"}
                </button>
              </div>
            </div>
            {openId === p.id ? (
              data.editsDetails ? (
                <ProductEditor tenantId={tenantId} product={p} category={categoryById.get(p.categoryId)} data={data} brands={data.brands} />
              ) : (
                <CarryItem tenantId={tenantId} product={p} category={categoryById.get(p.categoryId)} data={data} />
              )
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function BrandCataloguePage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Brand catalogue">
        {(company) => <BrandCatalogue tenantId={company.tenantId} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
