"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CompanyPage, ConfiguredOnly } from "../workspace";
import { LogoLoader } from "@/components/LogoLoader";

const ROLE_LABELS: Record<string, string> = {
  super_admin: "Super admin", sales_manager: "Sales manager", sales_agent: "Sales agent", technician: "Technician",
  inventory_admin: "Inventory admin", brand_manager: "Brand manager", distributor: "Distributor", reseller: "Reseller",
  customer: "Customer", visitor: "Visitor, not signed up yet"
};
const SCAN = 300;
/** How many pages the log reads by itself while looking for matches, before asking. */
const AUTO_PAGES = 15;

const time = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const dayOf = (t: number) => new Date(t).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
/** A date box's value as the start of that day, local time. */
const startOf = (d: string) => (d ? new Date(`${d}T00:00:00`).getTime() : undefined);

function ActivityLog({ tenantId }: { tenantId: Id<"tenants"> }) {
  const options = useQuery(api.activityLog.filters, { tenantId });
  const [category, setCategory] = useState("");
  const [person, setPerson] = useState("");
  const [brand, setBrand] = useState("");
  const [search, setSearch] = useState("");
  const [typed, setTyped] = useState("");
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  // Visitors: one browser's whole history.
  const [visitor, setVisitor] = useState("");

  // Search after typing stops, not on every key.
  useEffect(() => {
    const t = setTimeout(() => setSearch(typed.trim()), 400);
    return () => clearTimeout(t);
  }, [typed]);

  const to = startOf(toDay);
  const args = {
    tenantId,
    ...(category ? { category } : {}),
    ...(person ? { actorUserId: person as Id<"userProfiles"> } : {}),
    ...(brand ? { brand } : {}),
    ...(search ? { search } : {}),
    ...(category === "visitors" && visitor ? { visitorId: visitor } : {}),
    ...(fromDay ? { from: startOf(fromDay) } : {}),
    // Up to the end of the last day chosen.
    ...(to !== undefined ? { to: to + 864e5 } : {})
  };
  const { results, status, loadMore } = usePaginatedQuery(api.activityLog.activity, args, { initialNumItems: SCAN });

  // With tight filters a page of the log can hold few matches: read on by itself for a while.
  const autoPages = useRef(0);
  const key = JSON.stringify(args);
  useEffect(() => {
    autoPages.current = 0;
  }, [key]);
  useEffect(() => {
    if (status === "CanLoadMore" && results.length < 40 && autoPages.current < AUTO_PAGES) {
      autoPages.current += 1;
      loadMore(SCAN);
    }
  }, [status, results.length, loadMore]);

  const days = useMemo(() => {
    const out: { day: string; rows: typeof results }[] = [];
    for (const r of results) {
      const day = dayOf(r.at);
      if (out.at(-1)?.day !== day) out.push({ day, rows: [] });
      out.at(-1)!.rows.push(r);
    }
    return out;
  }, [results]);

  const filtered = Boolean(category || person || brand || search || fromDay || toDay || visitor);
  const labelOf = (key: string) => options?.categories.find((c) => c.key === key)?.label ?? key;

  return (
    <>
      <p className="muted">Everything recorded in the app, newest first: who did what, and when. Sign-ins are recorded from 9 December 2026.</p>

      <div className="chip-row" role="radiogroup" aria-label="Category">
        <button type="button" role="radio" aria-checked={category === ""} className={`chip ${category === "" ? "chip-on" : ""}`} onClick={() => setCategory("")}>All</button>
        {options?.categories.map((c) => (
          <button key={c.key} type="button" role="radio" aria-checked={category === c.key} className={`chip ${category === c.key ? "chip-on" : ""}`} onClick={() => { setCategory(c.key); setVisitor(""); }}>
            {c.label}
          </button>
        ))}
      </div>

      <div className="activity-filters">
        <label>
          Person
          <select value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">Everyone</option>
            {options?.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {ROLE_LABELS[p.role] ?? p.role}{p.active ? "" : " (no longer active)"}
              </option>
            ))}
          </select>
        </label>
        <label>
          Brand
          <select value={brand} onChange={(e) => setBrand(e.target.value)}>
            <option value="">All brands</option>
            {options?.brands.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        <label>
          From
          <input type="date" value={fromDay} max={toDay || undefined} onChange={(e) => setFromDay(e.target.value)} />
        </label>
        <label>
          To
          <input type="date" value={toDay} min={fromDay || undefined} onChange={(e) => setToDay(e.target.value)} />
        </label>
        <label className="activity-search">
          Search
          <input type="search" placeholder="SKU, customer, order number, name…" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </label>
        {filtered ? (
          <button
            type="button"
            className="button button-small button-secondary"
            onClick={() => { setCategory(""); setPerson(""); setBrand(""); setTyped(""); setSearch(""); setFromDay(""); setToDay(""); setVisitor(""); }}
          >
            Clear filters
          </button>
        ) : null}
      </div>

      {category === "visitors" ? (
        <p className="hint">
          What people did on the website and app, signed up or not. Once someone signs in, what they did before shows under their name.
          {visitor ? <> Showing one visitor. <button type="button" className="link-button" onClick={() => setVisitor("")}>Show all visitors</button></> : null}
        </p>
      ) : null}
      {status === "LoadingFirstPage" ? <LogoLoader variant="inline" message="Loading the activity…" /> : null}
      {days.map((d) => (
        <section key={d.day} className="activity-day">
          <h3>{d.day}</h3>
          <ul className="record-list">
            {d.rows.map((r) => (
              <li key={r.id} className="record-card activity-row">
                <span className="activity-time">{time(r.at)}</span>
                <div>
                  <span className="record-title">{r.summary}</span>
                  <span className="record-meta">
                    <strong>{r.by}</strong>{r.byRole ? ` · ${ROLE_LABELS[r.byRole] ?? r.byRole}` : ""}
                    {r.brand ? ` · ${r.brand}` : ""}
                  </span>
                  <span className="pill-row">
                    <span className="pill">{labelOf(r.category)}</span>
                    <span className="pill pill-info">{r.label}</span>
                  </span>
                  {r.visitorId && !visitor ? (
                    <button type="button" className="link-button" onClick={() => { setCategory("visitors"); setVisitor(r.visitorId!); }}>
                      Everything this visitor did
                    </button>
                  ) : null}
                  {r.details ? (
                    <details className="activity-details">
                      <summary>Details</summary>
                      <pre>{r.details}</pre>
                    </details>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {status !== "LoadingFirstPage" && results.length === 0 && status === "Exhausted" ? (
        <p className="muted">{filtered ? "Nothing matches these filters." : "Nothing recorded yet."}</p>
      ) : null}
      {status === "CanLoadMore" ? (
        <button type="button" className="button button-secondary" onClick={() => { autoPages.current = 0; loadMore(SCAN); }}>
          {results.length === 0 ? "Nothing found yet · look further back" : "Show older activity"}
        </button>
      ) : null}
      {status === "LoadingMore" ? <p className="muted">Loading older activity…</p> : null}
    </>
  );
}

export default function ActivityPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Activity log" allowedRoles={["super_admin"]}>
        {(company) => <ActivityLog tenantId={company.tenantId} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
