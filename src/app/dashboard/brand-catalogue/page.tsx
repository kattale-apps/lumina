"use client";

import { useMemo, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { extractSpecs, type SpecSuggestion } from "../../../../convex/lib/specExtract";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";
import { ProductFiles } from "../products/ProductFiles";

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
        const label = `${f.label}${f.unit ? ` (${f.unit})` : ""}${f.required ? " *" : ""}`;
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
      const n = Number(raw.replace(/,/g, ""));
      if (!Number.isFinite(n)) throw new Error(`${f.label}: enter a number.`);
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

/** A supplier's own cost price for a product and how many pieces they have at each location. */
function SupplyEditor({ product, data }: { product: Product; data: Data }) {
  const setCost = useMutation(api.suppliers.setMyCost);
  const setStock = useMutation(api.suppliers.setMyStock);
  const locations = (data.supplier?.locations ?? []).filter((l) => l.active);
  const [cost, setCostText] = useState(product.myCostMinor !== null ? String(product.myCostMinor / 10 ** data.exponent) : "");
  const [counts, setCounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(locations.map((l) => [l.id as string, String(product.myStock[l.id] ?? 0)]))
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  async function save() {
    setBusy(true);
    setNotice(null);
    try {
      const raw = cost.replace(/,/g, "").trim();
      const value = raw ? Number(raw) : null;
      if (value !== null && (!Number.isFinite(value) || value <= 0)) throw new Error("Cost price: enter an amount above 0, or leave it empty.");
      const pieces = locations.map((l) => {
        const n = Number((counts[l.id] ?? "0").trim() || "0");
        if (!Number.isInteger(n) || n < 0) throw new Error(`${l.name}: pieces must be a whole number, 0 or more.`);
        return [l.id, n] as const;
      });
      let changed = (await setCost({ productId: product.id, cost: value })).changed;
      for (const [locationId, onHand] of pieces) {
        if ((product.myStock[locationId] ?? 0) === onHand) continue;
        changed = (await setStock({ productId: product.id, locationId, onHand })).changed || changed;
      }
      setNotice({ ok: true, text: changed ? "Saved. The super admin sees your cost and stock." : "Nothing changed." });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error && !("data" in e) ? e.message : errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel-form">
      <h4>Your cost price and stock</h4>
      <p className="hint">
        What you charge the app for one piece{data.supplier?.name ? ` (for ${data.supplier.name})` : ""}, and how many you have at each of your
        locations. Only you and the super admin see your cost.
      </p>
      <div className="spec-grid">
        <div className="spec-field">
          <label htmlFor={`c-${product.id}`}>Cost price ({data.currency})</label>
          <input id={`c-${product.id}`} inputMode="decimal" value={cost} onChange={(e) => setCostText(e.target.value)} />
        </div>
        {locations.map((l) => (
          <div className="spec-field" key={l.id}>
            <label htmlFor={`q-${product.id}-${l.id}`}>Pieces at {l.name}</label>
            <input
              id={`q-${product.id}-${l.id}`}
              inputMode="numeric"
              value={counts[l.id] ?? "0"}
              onChange={(e) => setCounts({ ...counts, [l.id]: e.target.value })}
            />
          </div>
        ))}
      </div>
      {locations.length === 0 ? <p className="muted">Add a warehouse or shop at the top of this page to enter stock.</p> : null}
      <div className="record-actions">
        <button type="button" className="button button-small" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save cost and stock"}</button>
      </div>
      <NoticeText notice={notice} />
    </div>
  );
}

type Location = NonNullable<Data["supplier"]>["locations"][number];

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

      {data.supplier ? <SupplyEditor product={product} data={data} /> : null}

      <h4>Shop price</h4>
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
      ) : (
        <p className="hint">
          The shop shows {money(product.listPriceMinor, data.currency, data.exponent)}. The super admin sets the shop price after comparing
          suppliers&apos; cost prices.
        </p>
      )}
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
    </div>
  );
}

function NewProduct({ tenantId, data, onCreated }: { tenantId: Id<"tenants">; data: Data; onCreated: (id: string) => void }) {
  const create = useMutation(api.products.createProduct);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ categoryId: "", name: "", brand: data.brands?.[0] ?? "", model: "", sku: "" });
  const [specs, setSpecs] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<Notice>(null);
  const fields = data.categories.find((c) => c.id === form.categoryId)?.specFields ?? [];
  if (!open) return <button type="button" className="button button-secondary" onClick={() => setOpen(true)}>Add a product</button>;
  return (
    <div className="panel-form">
      <h3>New product</h3>
      <label htmlFor="np-cat">Category</label>
      <select id="np-cat" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
        <option value="">Choose…</option>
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
      <input id="np-sku" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
      {fields.length ? (
        <>
          <h4>Specifications (* required)</h4>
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
      <p className="hint">
        {data.setsShopPrice ? "Add the price, photos and spec sheets after creating it." : "Add your cost price, stock, photos and spec sheets after creating it."}
      </p>
      <div className="record-actions">
        <button
          type="button"
          className="button"
          disabled={!form.categoryId}
          onClick={async () => {
            setNotice(null);
            try {
              const { productId } = await create({
                tenantId, categoryId: form.categoryId as Id<"productCategories">, name: form.name, brand: form.brand, model: form.model, sku: form.sku,
                specValues: fromInputs(fields, specs)
              });
              setOpen(false);
              setForm({ ...form, name: "", model: "", sku: "" });
              setSpecs({});
              onCreated(productId);
            } catch (e) {
              setNotice({ ok: false, text: e instanceof Error && !("data" in e) ? e.message : errorMessage(e) });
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
              <span className="record-title">{b.name} {b.inShop ? null : <span className="pill pill-warn">Not in the shop</span>}</span>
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
                        setNotice({ ok: true, text: shown ? `${b.name} is shown in the shop again.` : `${b.name} is no longer shown in the shop.` });
                      } catch (err) {
                        setNotice({ ok: false, text: errorMessage(err) });
                      } finally {
                        setBusy(null);
                      }
                    }}
                  /> Shown in the shop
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
    (!onlyMine || p.myCostMinor !== null || pieces(p) > 0) &&
    words.every((w) => `${p.name} ${p.brand} ${p.model} ${p.sku} ${p.categoryName}`.toLowerCase().includes(w))
  );

  return (
    <section className="workspace-section">
      <h2>{data.admin ? "Brand catalogue" : "My products, stock & costs"}</h2>
      <p className="hint">
        {data.brands
          ? <>Your brands: <strong>{data.brands.length ? data.brands.join(", ") : "none yet: ask the super admin to give you your brands"}</strong>. </>
          : "Every brand. "}
        {data.supplier
          ? "Add your warehouses and shops, then for each item your cost price, how many pieces you have where, photos and specs. The super admin compares suppliers and sets the shop price."
          : "What you change here is what customers see in the shop: photos, price, specifications, warranty and spec sheets."}
      </p>
      {data.supplier && data.supplier.name === null ? <SupplierLocations tenantId={tenantId} locations={data.supplier.locations} /> : null}
      {data.supplier && data.supplier.name !== null ? (
        <p className="hint">You enter cost prices and stock for {data.supplier.name}, at their warehouses and shops.</p>
      ) : null}
      {data.role === "super_admin" || data.role === "brand_manager" ? <BrandLogos tenantId={tenantId} admin={data.role === "super_admin"} /> : null}
      <NewProduct tenantId={tenantId} data={data} onCreated={(id) => setOpenId(id)} />
      <div className="upload-row">
        <label className="visually-hidden" htmlFor="bc-search">Search</label>
        <input id="bc-search" type="search" placeholder="Search name, model or SKU" value={search} onChange={(e) => setSearch(e.target.value)} />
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
              <div>
                <span className="record-title">{p.name} {p.status !== "active" ? <span className="pill pill-warn">Off sale</span> : null}</span>
                <span className="record-meta">{p.brand} · {p.model} · {p.sku} · {p.categoryName}</span>
                <span className="record-meta">
                  {money(p.listPriceMinor, data.currency, data.exponent)}
                  {p.warrantyMonths ? ` · ${p.warrantyMonths} months warranty` : " · no warranty set"}
                  {` · ${p.images} photo${p.images === 1 ? "" : "s"} · ${p.datasheets} spec sheet${p.datasheets === 1 ? "" : "s"}`}
                </span>
                {data.supplier ? (
                  <span className="record-meta">
                    Your cost: {p.myCostMinor === null ? "not given" : money(p.myCostMinor, data.currency, data.exponent)} · {pieces(p)} piece{pieces(p) === 1 ? "" : "s"} in stock
                  </span>
                ) : null}
              </div>
              <div className="record-actions">
                <button type="button" className="button button-small button-secondary" aria-expanded={openId === p.id} onClick={() => setOpenId(openId === p.id ? null : p.id)}>
                  {openId === p.id ? "Close" : "Edit"}
                </button>
              </div>
            </div>
            {openId === p.id ? (
              <ProductEditor tenantId={tenantId} product={p} category={categoryById.get(p.categoryId)} data={data} brands={data.brands} />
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
