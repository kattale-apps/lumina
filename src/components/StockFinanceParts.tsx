"use client";

/**
 * Pieces shared by the Stock Finance screens: money formatting, a camera photo button that uploads
 * to Convex storage, and the panel for buying stock (shop owners and financiers).
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { errorMessage } from "../app/dashboard/workspace";

export const money = (minor: number, currency: string, exponent: number) =>
  `${currency} ${(minor / 10 ** exponent).toLocaleString("en-US", { maximumFractionDigits: exponent })}`;

export const toMinor = (major: string, exponent: number) => Math.round(Number(major.replace(/[, ]/g, "")) * 10 ** exponent);

export const dateTime = (ms: number) => new Date(ms).toLocaleString("en-UG", { timeZone: "Africa/Kampala", dateStyle: "medium", timeStyle: "short" });
export const dateOnly = (ms: number) => new Date(ms).toLocaleDateString("en-UG", { timeZone: "Africa/Kampala", dateStyle: "medium" });

export const UNIT_STATUS: Record<string, string> = {
  ordered: "Bought, waiting to arrive",
  in_stock: "In the warehouse",
  dispatched: "Taken for an order",
  delivered: "Delivered, in the return window",
  settled: "Sold and paid",
  recall_requested: "Recall requested",
  recalled: "Collected by the owner",
  damaged: "Damaged (credited)",
  cancelled: "Cancelled"
};

function position(): Promise<{ lat?: number; lng?: number }> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve({});
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve({}),
      { timeout: 8000, maximumAge: 60_000 }
    );
  });
}

/**
 * A button that opens the phone camera, uploads the photo, and hands back its storage id and the
 * phone's location (when allowed). Photos come from the camera, not the gallery.
 */
export function PhotoButton({
  tenantId,
  label,
  onPhoto,
  disabled
}: {
  tenantId: Id<"tenants">;
  label: string;
  onPhoto: (p: { storageId: Id<"_storage">; lat?: number; lng?: number }) => Promise<void>;
  disabled?: boolean;
}) {
  const uploadUrl = useMutation(api.financedStock.photoUploadUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <span>
      <label className={`button button-small${disabled || busy ? " button-disabled" : ""}`}>
        {busy ? "Uploading…" : label}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          disabled={disabled || busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setBusy(true);
            setError("");
            try {
              const [url, where] = await Promise.all([uploadUrl({ tenantId }), position()]);
              const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type || "image/jpeg" }, body: file });
              if (!res.ok) throw new Error("upload failed");
              const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
              await onPhoto({ storageId, ...where });
            } catch (err) {
              setError(errorMessage(err) === "Something went wrong. Check your connection and try again." ? "The photo did not upload. Check your connection and take it again." : errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {error ? <span className="auth-message" role="alert"> {error}</span> : null}
    </span>
  );
}

export function PhotoStrip({ photos }: { photos: { url: string | null; kind: string; takenAt: number }[] }) {
  if (photos.length === 0) return <span className="muted">No photos yet.</span>;
  return (
    <span className="sf-photos">
      {photos.map((p, i) =>
        p.url ? (
          <a key={i} href={p.url} target="_blank" rel="noreferrer" title={`${p.kind} · ${dateTime(p.takenAt)}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt={`${p.kind} photo, ${dateTime(p.takenAt)}`} width={72} height={72} />
          </a>
        ) : null
      )}
    </span>
  );
}

/** Products the shop owner or financier can buy: price, live app price, allowance, sales line. */
export function BuyPanel({ tenantId }: { tenantId: Id<"tenants"> }) {
  const data = useQuery(api.stockFinance.buyable, { tenantId });
  const buy = useMutation(api.stockFinance.buy);
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [units, setUnits] = useState("1");
  const [floor, setFloor] = useState("");
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  if (!data) return <p className="muted">Loading products…</p>;
  const m = (x: number) => money(x, data.currency, data.exponent);
  if (data.blocked) return <p className="muted">{data.blocked}</p>;
  const list = data.products.filter((p) => !filter.trim() || `${p.brand} ${p.name} ${p.model}`.toLowerCase().includes(filter.trim().toLowerCase()));

  async function submit(productId: string, pay: "checkout" | "wallet") {
    setBusy(true);
    setNotice(null);
    try {
      const n = Number(units);
      const r = await buy({ tenantId, productId: productId as Id<"products">, units: n, pay, floorPriceMinor: floor.trim() ? toMinor(floor, data!.exponent) : undefined });
      setOpen(null);
      if (r.plan) {
        router.push(`/pay/${r.plan.planId}?k=${r.plan.accessKey}`);
        return;
      }
      setNotice({
        ok: true,
        text: r.paidFromWallet
          ? `Bought ${n} for ${m(r.totalMinor)}, paid from your wallet (${r.reference}). The units will show here once they arrive at the warehouse.`
          : `Order ${r.number} placed for ${m(r.totalMinor)} (${r.reference}). Pay 100% to Solar Switch with reference ${r.number}; a finance agent records it, then the units are delivered to the warehouse.`
      });
    } catch (err) {
      setNotice({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="muted">Wallet available: <strong>{m(data.walletMinor)}</strong>. Prices are the shop's buying price (distribution price plus the source margin). The live app price is what customers pay in the shop today.</p>
      <label htmlFor="sf-find">Find a product</label>
      <input id="sf-find" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Brand, name or model" />
      {notice ? <p className={notice.ok ? "form-success" : "auth-message"} role="status">{notice.text}</p> : null}
      {list.length === 0 ? <p className="muted">No products to show.</p> : null}
      <ul className="record-list">
        {list.slice(0, 60).map((p) => (
          <li key={p.productId} className="record-card">
            <div>
              <span className="record-title">{p.brand} {p.name} <span className="muted">{p.model}</span></span>
              <span className="record-meta">
                Buy at <strong>{m(p.unitPriceMinor)}</strong>
                {p.shopPriceMinor !== null ? <> · live app price {m(p.shopPriceMinor)} · difference <strong>{m(p.differenceMinor!)}</strong></> : <> · not priced in the app shop yet</>}
              </span>
              <span className="record-meta">
                {p.cap !== null ? <>Your cap: {p.cap} unsold (level {p.level}){p.ownerLimit !== null ? `, your shop's limit ${p.ownerLimit}` : ""} · you hold {p.heldUnsold} · </> : null}
                shop limit {p.ceiling}{p.noSales ? " (no sales through the app yet)" : ""} · you can buy <strong>{p.canBuy}</strong> now
                {p.frozen ? " · frozen: a unit has been unsold over 120 days" : ""}
              </span>
              <span className="record-meta">{p.salesLine}</span>
              {open === p.productId ? (
                <div className="panel-form">
                  <div className="form-grid-2">
                    <div>
                      <label htmlFor={`u-${p.productId}`}>Units (up to {p.canBuy})</label>
                      <input id={`u-${p.productId}`} inputMode="numeric" value={units} onChange={(e) => setUnits(e.target.value)} />
                    </div>
                    <div>
                      <label htmlFor={`f-${p.productId}`}>Lowest sale price per unit ({data.currency}, optional)</label>
                      <input id={`f-${p.productId}`} inputMode="decimal" value={floor} placeholder={String(p.unitPriceMinor / 10 ** data.exponent)} onChange={(e) => setFloor(e.target.value)} />
                    </div>
                  </div>
                  <p className="hint">Total {m(p.unitPriceMinor * (Number(units) || 0))}. No return is promised: you are paid when your units sell.</p>
                  <div className="record-actions">
                    <button type="button" className="button button-small" disabled={busy} onClick={() => void submit(p.productId, "checkout")}>Pay 100% at checkout</button>
                    <button
                      type="button"
                      className="button button-small button-secondary"
                      disabled={busy || data.walletMinor < p.unitPriceMinor * (Number(units) || 0)}
                      onClick={() => void submit(p.productId, "wallet")}
                    >
                      Pay from wallet
                    </button>
                    <button type="button" className="link-button" onClick={() => setOpen(null)}>Close</button>
                  </div>
                </div>
              ) : null}
            </div>
            {open !== p.productId ? (
              <button type="button" className="button button-small" disabled={p.canBuy === 0} onClick={() => { setOpen(p.productId); setUnits("1"); setFloor(""); setNotice(null); }}>
                Buy
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
