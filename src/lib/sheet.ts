/**
 * Reads the first sheet of an Excel workbook (.xlsx) or a CSV file into rows of text cells, in the
 * browser with nothing to install: an .xlsx is a zip of XML files, unpacked with the browser's
 * own DecompressionStream and read with DOMParser.
 */

export async function readSheet(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || file.type === "text/csv") return parseCsv(await file.text());
  if (name.endsWith(".xlsx")) return readXlsx(new Uint8Array(await file.arrayBuffer()));
  if (name.endsWith(".xls")) throw new Error("This is an old Excel file (.xls). In Excel, choose File → Save As → Excel Workbook (.xlsx), then upload that.");
  throw new Error("Upload an Excel file (.xlsx) or a CSV file.");
}

/** CSV with quoted cells; a semicolon file (some Excel settings) is read too. */
export function parseCsv(text: string): string[][] {
  const body = text.replace(/^﻿/, "");
  const firstLine = body.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && body[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim()));
}

/** A CSV file's text for the given rows (Excel opens it). */
export function toCsv(rows: string[][]) {
  const cell = (c: string) => (/[",\n;]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c);
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

type ZipEntry = { method: number; size: number; offset: number };

function zipEntries(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error("This file is not a readable Excel workbook. Save it again as .xlsx, or as CSV.");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries = new Map<string, ZipEntry>();
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    const offset = view.getUint32(at + 42, true);
    entries.set(decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength)), { method, size, offset });
    at += 46 + nameLength + extra + comment;
  }
  return { view, entries };
}

async function unzipText(bytes: Uint8Array, zip: ReturnType<typeof zipEntries>, path: string) {
  const entry = zip.entries.get(path);
  if (!entry) return null;
  const start = entry.offset + 30 + zip.view.getUint16(entry.offset + 26, true) + zip.view.getUint16(entry.offset + 28, true);
  const data = bytes.slice(start, start + entry.size);
  if (entry.method === 0) return new TextDecoder().decode(data);
  if (entry.method !== 8) throw new Error("This workbook is packed in a way the app can't read. Save it as CSV and upload that.");
  if (typeof DecompressionStream === "undefined") throw new Error("This browser can't open Excel files. Save the sheet as CSV and upload that.");
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return await new Response(stream).text();
}

const xml = (text: string) => new DOMParser().parseFromString(text, "application/xml");
const all = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagNameNS("*", tag));

/** "AB12" → column 27 (0-based index). */
function columnOf(ref: string) {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

async function readXlsx(bytes: Uint8Array): Promise<string[][]> {
  const zip = zipEntries(bytes);
  // The first sheet in the workbook's own order.
  let sheetPath = "xl/worksheets/sheet1.xml";
  const workbook = await unzipText(bytes, zip, "xl/workbook.xml");
  const rels = await unzipText(bytes, zip, "xl/_rels/workbook.xml.rels");
  if (workbook && rels) {
    const first = all(xml(workbook), "sheet")[0];
    const relId = first?.getAttribute("r:id") ?? first?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    const target = all(xml(rels), "Relationship").find((r) => r.getAttribute("Id") === relId)?.getAttribute("Target");
    if (target) sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
  }
  const sheet = await unzipText(bytes, zip, sheetPath);
  if (!sheet) throw new Error("The workbook has no sheet the app can read.");
  const sharedText = await unzipText(bytes, zip, "xl/sharedStrings.xml");
  const shared = sharedText ? all(xml(sharedText), "si").map((si) => all(si, "t").map((t) => t.textContent ?? "").join("")) : [];

  const rows: string[][] = [];
  for (const row of all(xml(sheet), "row")) {
    const index = Number(row.getAttribute("r") ?? rows.length + 1) - 1;
    const cells: string[] = [];
    for (const c of all(row, "c")) {
      const ref = c.getAttribute("r");
      const col = ref ? columnOf(ref) : cells.length;
      const type = c.getAttribute("t");
      const raw = all(c, "v")[0]?.textContent ?? "";
      let value = raw;
      if (type === "s") value = shared[Number(raw)] ?? "";
      else if (type === "inlineStr") value = all(c, "t").map((t) => t.textContent ?? "").join("");
      else if (type === "b") value = raw === "1" ? "TRUE" : "FALSE";
      cells[col] = value.trim();
    }
    rows[index] = Array.from(cells, (c) => c ?? "");
  }
  return Array.from(rows, (r) => r ?? []);
}
