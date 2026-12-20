"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { currencyExponent } from "../../../../convex/lib/money";
import { percentLabel } from "../../../../convex/lib/stockFinance";
import { CompanyPage, ConfiguredOnly, ROLE_LABELS, errorMessage } from "../workspace";

/**
 * Stock Finance, super admin page (work package 1): company settings, the switch for each reseller
 * shop with its own rates, and the finance agents. Shops and financiers see nothing of Stock
 * Finance until it is switched on for their shop here.
 */

type SettingsAnswer = FunctionReturnType<typeof api.stockFinanceAdmin.settings>;
type Settings = SettingsAnswer["settings"];
type ShopRow = FunctionReturnType<typeof api.stockFinanceAdmin.shops>[number];

const toMajor = (minor: number, exponent: number) => String(minor / 10 ** exponent);
const toMinor = (major: string, exponent: number) => Math.round(Number(major.replace(/,/g, "")) * 10 ** exponent);
const pctToBps = (pct: string) => Math.round(Number(pct) * 100);
const bpsToPct = (bps: number) => String(bps / 100);

type Draft = Record<keyof Settings, string>;

function draftOf(s: Settings, exponent: number): Draft {
  return {
    startingCap: String(s.startingCap),
    maxCap: String(s.maxCap),
    daysPerLevel: String(s.daysPerLevel),
    serviceFeeBps: bpsToPct(s.serviceFeeBps),
    warehousingFeeBps: bpsToPct(s.warehousingFeeBps),
    inviteLimit: String(s.inviteLimit),
    returnWindowDays: String(s.returnWindowDays),
    recallNoticeHours: String(s.recallNoticeHours),
    minTopUpMinor: toMajor(s.minTopUpMinor, exponent),
    topUpCapMinor: s.topUpCapMinor === null ? "" : toMajor(s.topUpCapMinor, exponent),
    withdrawalWorkingDays: String(s.withdrawalWorkingDays)
  };
}

function SettingsForm({ tenantId, answer }: { tenantId: Id<"tenants">; answer: SettingsAnswer }) {
  const exponent = currencyExponent(answer.currency);
  const update = useMutation(api.stockFinanceAdmin.updateSettings);
  const [d, setD] = useState<Draft>(() => draftOf(answer.settings, exponent));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setD(draftOf(answer.settings, exponent)), [answer.settings, exponent]);
  const set = (patch: Partial<Draft>) => setD((prev) => ({ ...prev, ...patch }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await update({
        tenantId,
        startingCap: Number(d.startingCap),
        maxCap: Number(d.maxCap),
        daysPerLevel: Number(d.daysPerLevel),
        serviceFeeBps: pctToBps(d.serviceFeeBps),
        warehousingFeeBps: pctToBps(d.warehousingFeeBps),
        inviteLimit: Number(d.inviteLimit),
        returnWindowDays: Number(d.returnWindowDays),
        recallNoticeHours: Number(d.recallNoticeHours),
        minTopUpMinor: toMinor(d.minTopUpMinor, exponent),
        topUpCapMinor: d.topUpCapMinor.trim() === "" ? null : toMinor(d.topUpCapMinor, exponent),
        withdrawalWorkingDays: Number(d.withdrawalWorkingDays)
      });
      setNotice({ ok: true, text: "Settings saved. They apply to every shop that has no rate of its own." });
    } catch (err) {
      setNotice({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const field = (key: keyof Draft, label: string, hint?: string, decimal = false) => (
    <div>
      <label htmlFor={`sf-${key}`}>{label}</label>
      <input id={`sf-${key}`} inputMode={decimal ? "decimal" : "numeric"} required={key !== "topUpCapMinor"} value={d[key]} onChange={(e) => set({ [key]: e.target.value })} />
      {hint ? <p className="hint">{hint}</p> : null}
    </div>
  );

  return (
    <section className="workspace-section">
      <h2>Settings</h2>
      <p className="muted">
        {answer.saved ? `Last changed ${new Date(answer.updatedAt!).toLocaleString()}.` : "These are the starting settings; nothing has been saved yet."}
      </p>
      <form className="panel-form" onSubmit={submit}>
        <h3>Caps</h3>
        <div className="form-grid-2">
          {field("startingCap", "Starting cap (units per product)", "A new financier may hold this many unsold units of one product. It doubles each time they move up.")}
          {field("maxCap", "Maximum cap (units per product)")}
          {field("daysPerLevel", "Days at a level before moving up")}
        </div>
        <h3>Fees (taken from each sale)</h3>
        <div className="form-grid-2">
          {field("serviceFeeBps", "Service fee (% of each sale)", undefined, true)}
          {field("warehousingFeeBps", "Warehousing fee (% of each sale, once)", undefined, true)}
        </div>
        <h3>Shops, sales and wallets</h3>
        <div className="form-grid-2">
          {field("inviteLimit", "Financiers each shop may invite")}
          {field("returnWindowDays", "Return window before settlement (days)")}
          {field("recallNoticeHours", "Recall notice (hours)")}
          {field("minTopUpMinor", `Smallest wallet top-up (${answer.currency})`, undefined, true)}
          {field("topUpCapMinor", `Most unspent top-ups in a wallet (${answer.currency})`, "Leave empty for no limit.", true)}
          {field("withdrawalWorkingDays", "Working days for a withdrawal")}
        </div>
        {notice ? <p className={notice.ok ? "form-success" : "auth-message"} role="status">{notice.text}</p> : null}
        <button type="submit" className="button" disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>
      </form>
    </section>
  );
}

function ShopCard({ tenantId, shop }: { tenantId: Id<"tenants">; shop: ShopRow }) {
  const setEnabled = useMutation(api.stockFinanceAdmin.setShopEnabled);
  const setOverrides = useMutation(api.stockFinanceAdmin.setShopOverrides);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [svc, setSvc] = useState(shop.overrides.serviceFeeBps === null ? "" : bpsToPct(shop.overrides.serviceFeeBps));
  const [wh, setWh] = useState(shop.overrides.warehousingFeeBps === null ? "" : bpsToPct(shop.overrides.warehousingFeeBps));
  const [inv, setInv] = useState(shop.overrides.inviteLimit === null ? "" : String(shop.overrides.inviteLimit));

  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await task();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function toggle() {
    const on = !shop.enabled;
    const reason = window.prompt(
      on
        ? `Switch Stock Finance on for ${shop.name}? They will be able to invite financiers. Reason (optional):`
        : `Switch Stock Finance off for ${shop.name}? New invitations and purchases stop; stock already held keeps selling. Reason (optional):`,
      ""
    );
    if (reason === null) return;
    void run(() => setEnabled({ tenantId, shopUserId: shop.shopUserId, enabled: on, reason: reason || undefined }));
  }

  return (
    <li className="record-card">
      <div>
        <span className="record-title">
          {shop.name}{" "}
          <span className={shop.enabled ? "pill pill-ok" : "pill pill-muted"}>{shop.enabled ? "Stock Finance on" : "Off"}</span>
          {shop.membershipStatus !== "active" ? <> <span className="pill pill-warn">Access {shop.membershipStatus}</span></> : null}
        </span>
        <span className="record-meta">
          {shop.email} · {shop.financiers} financier{shop.financiers === 1 ? "" : "s"} · service {percentLabel(shop.effective.serviceFeeBps)}
          {shop.overrides.serviceFeeBps !== null ? " (own)" : ""} · warehousing {percentLabel(shop.effective.warehousingFeeBps)}
          {shop.overrides.warehousingFeeBps !== null ? " (own)" : ""} · invite limit {shop.effective.inviteLimit}
          {shop.overrides.inviteLimit !== null ? " (own)" : ""}
        </span>
        {shop.changedAt ? (
          <span className="record-meta">Last changed {new Date(shop.changedAt).toLocaleString()}{shop.reason ? `: ${shop.reason}` : ""}</span>
        ) : null}
        {editing ? (
          <form
            className="panel-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const num = (s: string, f: (x: string) => number) => (s.trim() === "" ? null : f(s));
              const ok = await run(() =>
                setOverrides({
                  tenantId,
                  shopUserId: shop.shopUserId,
                  serviceFeeBps: num(svc, pctToBps),
                  warehousingFeeBps: num(wh, pctToBps),
                  inviteLimit: num(inv, Number)
                })
              );
              if (ok) setEditing(false);
            }}
          >
            <p className="hint">Leave a box empty to use the company setting.</p>
            <div className="form-grid-2">
              <div>
                <label htmlFor={`svc-${shop.shopUserId}`}>Service fee for this shop (%)</label>
                <input id={`svc-${shop.shopUserId}`} inputMode="decimal" value={svc} onChange={(e) => setSvc(e.target.value)} />
              </div>
              <div>
                <label htmlFor={`wh-${shop.shopUserId}`}>Warehousing fee for this shop (%)</label>
                <input id={`wh-${shop.shopUserId}`} inputMode="decimal" value={wh} onChange={(e) => setWh(e.target.value)} />
              </div>
              <div>
                <label htmlFor={`inv-${shop.shopUserId}`}>Financiers this shop may invite</label>
                <input id={`inv-${shop.shopUserId}`} inputMode="numeric" value={inv} onChange={(e) => setInv(e.target.value)} />
              </div>
            </div>
            <div className="record-actions">
              <button type="submit" className="button button-small" disabled={busy}>Save</button>
              <button type="button" className="button button-small button-secondary" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </form>
        ) : null}
        {error ? <p className="auth-message" role="alert">{error}</p> : null}
      </div>
      <div className="record-actions">
        <button
          type="button"
          className={shop.enabled ? "button button-small button-danger-outline" : "button button-small"}
          disabled={busy || (!shop.enabled && shop.membershipStatus !== "active")}
          onClick={toggle}
        >
          {shop.enabled ? "Switch off" : "Switch on"}
        </button>
        {!editing ? (
          <button type="button" className="button button-small button-secondary" onClick={() => setEditing(true)}>Shop rates</button>
        ) : null}
      </div>
    </li>
  );
}

function Shops({ tenantId }: { tenantId: Id<"tenants"> }) {
  const shops = useQuery(api.stockFinanceAdmin.shops, { tenantId });
  return (
    <section className="workspace-section">
      <h2>Reseller shops</h2>
      <p className="muted">Stock Finance is off for every shop until you switch it on here. A shop that is off sees nothing of it.</p>
      {!shops ? <p className="muted">Loading shops…</p> : shops.length === 0 ? <p className="muted">No reseller shops yet. Give someone the Reseller role under Staff first.</p> : null}
      <ul className="record-list">
        {(shops ?? []).map((s) => <ShopCard key={s.shopUserId} tenantId={tenantId} shop={s} />)}
      </ul>
    </section>
  );
}

function FinanceAgents({ tenantId }: { tenantId: Id<"tenants"> }) {
  const people = useQuery(api.stockFinanceAdmin.financeAgentChoices, { tenantId });
  const setAgent = useMutation(api.stockFinanceAdmin.setFinanceAgent);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const shown = (people ?? []).filter((p) => p.financeAgent || (filter.trim() && `${p.name} ${p.email}`.toLowerCase().includes(filter.trim().toLowerCase())));
  return (
    <section className="workspace-section">
      <h2>Finance agents</h2>
      <p className="muted">
        Finance agents handle wallet withdrawals (they send a code to the email or phone the owner signs in with, then record the payment) and mark top-ups and stock purchases received until payment providers are connected.
      </p>
      <label htmlFor="fa-find">Find a staff member to add</label>
      <input id="fa-find" value={filter} placeholder="Name or email" onChange={(e) => setFilter(e.target.value)} />
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      {!people ? <p className="muted">Loading staff…</p> : shown.length === 0 ? <p className="muted">{filter.trim() ? "No staff member matches." : "No finance agents yet."}</p> : null}
      <ul className="record-list">
        {shown.map((p) => (
          <li key={p.membershipId} className="record-card">
            <div>
              <span className="record-title">
                {p.name} {p.financeAgent ? <span className="pill pill-ok">Finance agent</span> : null}
              </span>
              <span className="record-meta">{p.email} · {ROLE_LABELS[p.role] ?? p.role}</span>
            </div>
            <button
              type="button"
              className={p.financeAgent ? "button button-small button-danger-outline" : "button button-small"}
              onClick={async () => {
                setError("");
                try {
                  await setAgent({ membershipId: p.membershipId, on: !p.financeAgent });
                } catch (err) {
                  setError(errorMessage(err));
                }
              }}
            >
              {p.financeAgent ? "Remove" : "Make finance agent"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Test tool for the dev site only: settles delivered units without waiting for the return window. */
function DevSettle({ tenantId }: { tenantId: Id<"tenants"> }) {
  const settle = useMutation(api.financedStock.devSettleNow);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <section className="workspace-section">
      <h2>Testing</h2>
      <p className="muted">On the dev site, settle every delivered financed unit now instead of after the return window. It is refused unless STOCK_FINANCE_DEV_TOOLS=1 is set on the Convex deployment (never on production).</p>
      <button
        type="button"
        className="button button-secondary"
        onClick={async () => {
          setMsg(null);
          try {
            const r = await settle({ tenantId });
            setMsg({ ok: true, text: `${r.settled} unit(s) settled.` });
          } catch (err) {
            setMsg({ ok: false, text: errorMessage(err) });
          }
        }}
      >
        Settle delivered units now
      </button>
      {msg ? <p className={msg.ok ? "form-success" : "auth-message"} role="status">{msg.text}</p> : null}
    </section>
  );
}

function Body({ tenantId }: { tenantId: Id<"tenants"> }) {
  const answer = useQuery(api.stockFinanceAdmin.settings, { tenantId });
  return (
    <>
      <p className="muted">
        Stock Finance lets a reseller shop's own friends buy stock that Solar Switch stores and the shop sells for them. Switch it on shop by shop below.
      </p>
      <Shops tenantId={tenantId} />
      {answer ? <SettingsForm tenantId={tenantId} answer={answer} /> : <p className="muted">Loading settings…</p>}
      <FinanceAgents tenantId={tenantId} />
      <DevSettle tenantId={tenantId} />
    </>
  );
}

export default function StockFinanceAdminPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Stock Finance" allowedRoles={["super_admin"]}>
        {(company) => <Body tenantId={company.tenantId} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
