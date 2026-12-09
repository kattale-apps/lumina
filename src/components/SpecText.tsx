"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";
import { specRows } from "@/lib/specText";

/**
 * A product's description: as a two-column spec table (name in bold, value on the right) when it
 * is written as "Name: value, …", showing the first few with the rest behind a button; otherwise
 * as plain text.
 */
export function SpecText({ text, first = 5, className = "hint" }: { text: string; first?: number; className?: string }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const rows = specRows(text);
  if (!rows) return <p className={className}>{text}</p>;
  const shown = all ? rows : rows.slice(0, first);
  return (
    <div className="spec-text">
      <table className="spec-text-table">
        <tbody>
          {shown.map((r, i) => (
            <tr key={`${r.label}-${i}`}>
              <th scope="row">{r.label}</th>
              <td>{r.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > first ? (
        <button type="button" className="link-button spec-text-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t("shop.specsFewer") : t("shop.specsAll", { count: rows.length })}
        </button>
      ) : null}
    </div>
  );
}
