"use client";

import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { readSheet, toCsv } from "../../../lib/sheet";
import { errorMessage } from "../workspace";

type Data = FunctionReturnType<typeof api.brandCatalogue.myProducts>;
type Category = Data["categories"][number];
type Field = Category["specFields"][number];
type SpecValue = number | string | boolean;
type Row = {
  line: number;
  name: string;
  brand: string;
  model: string;
  sku: string;
  warrantyMonths?: number;
  description?: string;
  cost?: number;
  specValues: Record<string, SpecValue>;
  errors: string[];
};

const norm = (h: string) => h.toLowerCase().replace(/\*/g, "").replace(/\s+/g, " ").trim();
const fieldHeader = (f: Field) => `${f.label}${f.unit ? ` (${f.unit})` : ""}${f.required ? "*" : ""}`;
const num = (text: string) => Number(text.replace(/[,\s]/g, "").replace(/^(UGX|USD|KES)/i, ""));

/** A sheet's text as a spec value of the field's kind; null when it can't be. */
function specValue(f: Field, text: string): SpecValue | null {
  if (f.type === "number") {
    const n = num(text);
    return Number.isFinite(n) ? n : null;
  }
  if (f.type === "boolean") {
    const t = text.toLowerCase();
    if (["yes", "y", "true", "1"].includes(t)) return true;
    if (["no", "n", "false", "0"].includes(t)) return false;
    return null;
  }
  if (f.type === "choice") return (f.options ?? []).find((o) => o.toLowerCase() === text.toLowerCase()) ?? null;
  return text;
}

/**
 * Upload many products of one category from Excel or CSV: download the template, fill one row per
 * product, upload, check the preview, then add them. Rows are matched by SKU (a known SKU is
 * updated). The cost column is the uploader's own cost (the company's fallback cost for the super admin).
 */
export function BulkUpload({ tenantId, data }: { tenantId: Id<"tenants">; data: Data }) {
  const upload = useMutation(api.brandUpload.uploadProducts);
  const costSuppliers = useQuery(api.brandUpload.costSuppliers, data.admin ? { tenantId } : "skip");
  const [costsFor, setCostsFor] = useState("");
  const [open, setOpen] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const category = data.categories.find((c) => c.id === categoryId);
  // Cost prices come from brand managers and distributors: their own, or, for the super admin,
  // those of the supplier chosen below.
  const costLabel = data.supplier ? `Your cost price (${data.currency})` : costsFor ? `Cost price (${data.currency})` : null;
  const costOwner = costSuppliers?.find((c) => c.userId === costsFor);
  // A brand manager with one brand may leave Brand empty.
  const ownBrands = [...new Set(data.products.map((p) => p.brand))];
  const onlyBrand = data.brands && data.brands.length === 1 ? ownBrands.find((b) => b.toLowerCase().includes(data.brands![0])) ?? data.brands[0].toUpperCase() : null;

  if (!open) {
    return (
      <button type="button" className="button button-secondary" onClick={() => setOpen(true)}>
        Upload a spreadsheet (Excel or CSV)
      </button>
    );
  }

  const basics = ["Name*", "Brand*", "Model*", "SKU*", "Warranty (months)", "Description", ...(costLabel ? [costLabel] : [])];

  function downloadTemplate() {
    if (!category) return;
    const header = [...basics, ...category.specFields.map(fieldHeader)];
    const blob = new Blob([toCsv([header])], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${category.name.replace(/[^\w]+/g, "-")}-upload-template.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function readFile(file: File) {
    setNotice(null);
    setRows(null);
    if (!category) return;
    try {
      const sheet = (await readSheet(file)).filter((r) => r.some((c) => c !== ""));
      if (sheet.length < 2) throw new Error("The sheet needs a header row and at least one product row.");
      const header = sheet[0].map(norm);
      const col = (...names: string[]) => header.findIndex((h) => names.some((n) => h === n || h.startsWith(n)));
      const at = {
        name: col("name"), brand: col("brand"), model: col("model"), sku: col("sku"),
        warranty: col("warranty"), description: col("description"), cost: costLabel ? header.findIndex((h) => h.includes("cost")) : -1
      };
      const missing = (["name", "model", "sku"] as const).filter((k) => at[k] < 0);
      if (missing.length) throw new Error(`The header row has no ${missing.join(", ")} column. Use the template's first row.`);
      const specCols = category.specFields.map((f) => ({ f, i: header.findIndex((h) => h === norm(fieldHeader(f)) || h === norm(f.label) || h === f.key.toLowerCase()) }));
      const parsed: Row[] = sheet.slice(1).map((cells, n) => {
        const get = (i: number) => (i >= 0 ? (cells[i] ?? "").trim() : "");
        const errors: string[] = [];
        const row: Row = {
          line: n + 2,
          name: get(at.name),
          brand: get(at.brand) || onlyBrand || "",
          model: get(at.model),
          sku: get(at.sku),
          specValues: {},
          errors
        };
        if (!row.name) errors.push("no name");
        if (!row.brand) errors.push("no brand");
        if (!row.model) errors.push("no model");
        if (!row.sku) errors.push("no SKU");
        const warranty = get(at.warranty);
        if (warranty) {
          const w = num(warranty);
          if (Number.isInteger(w) && w >= 0) row.warrantyMonths = w;
          else errors.push("warranty must be whole months");
        }
        const description = get(at.description);
        if (description) row.description = description;
        const cost = get(at.cost);
        if (cost) {
          const c = num(cost);
          if (Number.isFinite(c) && c > 0) row.cost = c;
          else errors.push("cost price is not a number");
        }
        for (const { f, i } of specCols) {
          const text = get(i);
          if (!text) {
            if (f.required) errors.push(`no ${f.label}`);
            continue;
          }
          const value = specValue(f, text);
          if (value === null) errors.push(`${f.label}: "${text}" is not ${f.type === "choice" ? `one of ${(f.options ?? []).join(", ")}` : f.type === "boolean" ? "yes or no" : "a number"}`);
          else row.specValues[f.key] = value;
        }
        return row;
      });
      setRows(parsed);
      setFileName(file.name);
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  }

  const bad = rows?.filter((r) => r.errors.length) ?? [];

  async function send() {
    if (!rows || !category || bad.length) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await upload({
        tenantId,
        categoryId: category.id as Id<"productCategories">,
        ...(costsFor ? { costsFor: costsFor as Id<"userProfiles"> } : {}),
        rows: rows.map((r) => ({
          line: r.line, name: r.name, brand: r.brand, model: r.model, sku: r.sku, warrantyMonths: r.warrantyMonths,
          description: r.description, cost: r.cost, specValues: r.specValues
        }))
      });
      setNotice({
        ok: true,
        text: `${result.created} added, ${result.updated} updated${result.unchanged ? `, ${result.unchanged} already up to date` : ""}, ${result.costs} cost price${result.costs === 1 ? "" : "s"} set.`
      });
      setRows(null);
    } catch (e) {
      setNotice({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pricing-box bulk-upload">
      <h3>Upload products from a spreadsheet</h3>
      <ol className="bulk-steps">
        {data.admin && !data.supplier ? (
          <li>
            <label htmlFor="bulk-costs-for">Cost prices from</label>
            <select id="bulk-costs-for" value={costsFor} onChange={(e) => { setCostsFor(e.target.value); setRows(null); }}>
              <option value="">No cost prices in this sheet</option>
              {costSuppliers?.map((c) => (
                <option key={c.userId} value={c.userId}>
                  {c.name} · {c.role === "brand_manager" ? "Brand manager" : "Distributor"}{c.brands.length ? ` (${c.brands.join(", ")})` : ""}
                </option>
              ))}
            </select>
          </li>
        ) : null}
        <li>
          <label htmlFor="bulk-category">Choose the category</label>
          <select id="bulk-category" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setRows(null); }}>
            <option value="">Choose…</option>
            {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </li>
        <li>
          <button type="button" className="button button-small button-secondary" disabled={!category} onClick={downloadTemplate}>
            Download the template
          </button>{" "}
          <span className="muted">Opens in Excel. One row per product; columns with * must be filled.</span>
        </li>
        <li>
          <label htmlFor="bulk-file">Upload the filled sheet (.xlsx or .csv)</label>
          <input id="bulk-file" type="file" accept=".xlsx,.csv,text/csv" disabled={!category} onChange={(e) => { const f = e.target.files?.[0]; if (f) void readFile(f); e.target.value = ""; }} />
        </li>
      </ol>
      <p className="hint">
        A SKU already in the catalogue is updated; a new SKU is added.{" "}
        {data.supplier
          ? "The cost column is your own cost price: it prices the product in the shop."
          : costOwner
            ? `The cost column goes in as ${costOwner.name}'s own cost price, as if they had entered it.`
            : "Choose whose cost prices the sheet carries, or upload products without costs."}
        Photos and spec sheets are added on each product afterwards.
      </p>

      {rows ? (
        <>
          <p>
            <strong>{fileName}</strong>: {rows.length} product{rows.length === 1 ? "" : "s"}
            {bad.length ? <span className="pill pill-warn"> {bad.length} row{bad.length === 1 ? "" : "s"} to fix</span> : <span className="pill pill-ok"> ready</span>}
          </p>
          <div className="table-scroll">
            <table className="estimate-table">
              <thead><tr><th>Row</th><th>Product</th><th>SKU</th><th>Cost</th><th>Check</th></tr></thead>
              <tbody>
                {rows.slice(0, 200).map((r) => (
                  <tr key={r.line} className={r.errors.length ? "row-bad" : ""}>
                    <td>{r.line}</td>
                    <td>{r.name}<span className="cost-when">{r.brand} · {r.model}</span></td>
                    <td>{r.sku}</td>
                    <td>{r.cost !== undefined ? r.cost.toLocaleString() : "—"}</td>
                    <td>{r.errors.length ? r.errors.join("; ") : "OK"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {bad.length ? (
            <p className="auth-message">Fix the rows marked above in your sheet, then upload it again.</p>
          ) : rows.length > 200 ? (
            <p className="auth-message">Upload at most 200 products at a time: split the sheet.</p>
          ) : (
            <button type="button" className="button" disabled={busy} onClick={() => void send()}>
              {busy ? "Adding…" : `Add or update ${rows.length} product${rows.length === 1 ? "" : "s"}`}
            </button>
          )}
        </>
      ) : null}
      {notice ? <p className={notice.ok ? "form-success" : "auth-message"} role="status">{notice.text}</p> : null}
      <BulkPhotos tenantId={tenantId} data={data} />
      <button type="button" className="button button-small button-secondary" onClick={() => { setOpen(false); setRows(null); setNotice(null); }}>Close</button>
    </div>
  );
}

/**
 * Photos for many products at once: each file is named by its product's SKU (SAKO-ESUN-1KVA.jpg;
 * a second photo SAKO-ESUN-1KVA-2.jpg) and goes to that product.
 */
function BulkPhotos({ tenantId, data }: { tenantId: Id<"tenants">; data: Data }) {
  const generateUploadUrl = useMutation(api.files.generateUploadUrl);
  const attachFile = useAction(api.files.attachFile);
  const [log, setLog] = useState<{ name: string; ok: boolean; text: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const bySku = new Map(data.products.map((p) => [p.sku.toLowerCase(), p]));

  const productFor = (fileName: string) => {
    const stem = fileName.replace(/\.[^.]+$/, "").trim().toLowerCase();
    return bySku.get(stem) ?? bySku.get(stem.replace(/[-_ ]\(?\d{1,2}\)?$/, "")) ?? null;
  };

  async function send(files: File[]) {
    setBusy(true);
    const out: typeof log = [];
    for (const file of files) {
      const product = productFor(file.name);
      if (!product) {
        out.push({ name: file.name, ok: false, text: "no product has this SKU" });
        setLog([...out]);
        continue;
      }
      try {
        const url = await generateUploadUrl({ tenantId, productId: product.id });
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
        if (!res.ok) throw new Error("the upload failed");
        const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
        await attachFile({ tenantId, productId: product.id, storageId, fileName: file.name });
        out.push({ name: file.name, ok: true, text: `added to ${product.name}` });
      } catch (e) {
        out.push({ name: file.name, ok: false, text: errorMessage(e) });
      }
      setLog([...out]);
    }
    setBusy(false);
  }

  return (
    <div className="bulk-photos">
      <h4>Add photos to many products</h4>
      <p className="hint">Name each photo by its product&apos;s SKU, like SAKO-ESUN-1KVA.jpg (a second one SAKO-ESUN-1KVA-2.jpg), then choose them all at once.</p>
      <input type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={busy} onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; if (f.length) void send(f); }} />
      {busy ? <p className="muted">Uploading {log.length + 1} of the photos…</p> : null}
      {log.length ? (
        <ul className="record-list">
          {log.map((l, i) => <li key={`${l.name}-${i}`} className={l.ok ? "" : "auth-message"}>{l.ok ? "✓" : "✗"} {l.name}: {l.text}</li>)}
        </ul>
      ) : null}
    </div>
  );
}
