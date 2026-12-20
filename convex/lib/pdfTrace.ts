/**
 * Data loss prevention on documents: every quotation, invoice, receipt and recommendation PDF
 * carries a small line naming who it was prepared for, who prepared it, when and its reference,
 * so a copy that turns up where it should not can be traced back.
 */
import { rgb, type PDFDocument, type PDFFont } from "pdf-lib";

/** Standard PDF fonts only cover Latin-1; anything else is replaced rather than crashing. */
const latin1 = (text: string) => text.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

export function traceText(t: { customer: string; preparedBy: string | null; reference: string; at: number }) {
  const day = new Date(t.at).toISOString().slice(0, 10);
  const by = t.preparedBy?.trim() ? ` by ${t.preparedBy.trim()}` : "";
  return `Prepared for ${t.customer.trim() || "the customer"}${by} on ${day} · ${t.reference}. Confidential: for the named customer only.`;
}

/** Draws the line at the foot of every page, shrinking it to fit the width. */
export function stampTrace(doc: PDFDocument, font: PDFFont, text: string, margin = 40) {
  const line = latin1(text);
  for (const page of doc.getPages()) {
    const width = page.getWidth() - 2 * margin;
    let size = 6.5;
    while (font.widthOfTextAtSize(line, size) > width && size > 4.5) size -= 0.25;
    page.drawText(line, { x: margin, y: 9, size, font, color: rgb(0.45, 0.45, 0.45) });
  }
}
