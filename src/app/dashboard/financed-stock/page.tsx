"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { PhotoButton, PhotoStrip, dateOnly, dateTime } from "@/components/StockFinanceParts";
import { CompanyPage, ConfiguredOnly, errorMessage } from "../workspace";

/**
 * Warehouse work for financed stock: receive paid units with a serial number and photo, count them,
 * photograph dispatches, hand over recalls after the notice period, and record damage.
 */

type Desk = FunctionReturnType<typeof api.financedStock.warehouseDesk>;
type Row = Desk["inStock"][number];

function Who({ u }: { u: Row }) {
  return <span className="record-meta">Owner {u.owner} · shop {u.shop}{u.receivedAt ? ` · arrived ${dateOnly(u.receivedAt)}` : ""}{u.lastCountedAt ? ` · counted ${dateOnly(u.lastCountedAt)}` : ""}</span>;
}

function Warehouse({ tenantId }: { tenantId: Id<"tenants"> }) {
  const desk = useQuery(api.financedStock.warehouseDesk, { tenantId });
  const receive = useMutation(api.financedStock.receiveUnit);
  const addPhoto = useMutation(api.financedStock.addUnitPhoto);
  const handOver = useMutation(api.financedStock.handOverRecall);
  const damage = useMutation(api.financedStock.recordDamage);
  const [serials, setSerials] = useState<Record<string, string>>({});
  const [warehouseId, setWarehouseId] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  if (desk === undefined) return <p className="muted">Loading…</p>;
  const chosenWarehouse = (warehouseId || desk.warehouses[0]?.id || "") as Id<"warehouses"> | "";
  const done = (text: string) => setNotice({ ok: true, text });
  const failed = (err: unknown) => setNotice({ ok: false, text: errorMessage(err) });

  return (
    <>
      <p className="muted">Every photo is taken with the camera, stamped with time and place, and shown to the unit's owner.</p>
      {notice ? <p className={notice.ok ? "form-success" : "auth-message"} role="status">{notice.text}</p> : null}

      <section className="workspace-section">
        <h2>Paid, waiting to arrive ({desk.toReceive.length})</h2>
        {desk.warehouses.length === 0 ? <p className="auth-message">Add a company warehouse first (Warehouses page).</p> : (
          <>
            <label htmlFor="wh">Receiving into</label>
            <select id="wh" value={chosenWarehouse} onChange={(e) => setWarehouseId(e.target.value)}>
              {desk.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.code})</option>)}
            </select>
          </>
        )}
        <ul className="record-list">
          {desk.toReceive.map((u) => (
            <li key={u.id} className="record-card">
              <div>
                <span className="record-title">{u.product}</span>
                <Who u={u} />
                <div className="inline-form">
                  <input aria-label="Serial number" placeholder="Serial number" value={serials[u.id] ?? ""} onChange={(e) => setSerials({ ...serials, [u.id]: e.target.value })} />
                  <PhotoButton
                    tenantId={tenantId}
                    label="Photo and receive"
                    disabled={!(serials[u.id] ?? "").trim() || !chosenWarehouse}
                    onPhoto={async (p) => {
                      try {
                        await receive({ tenantId, unitId: u.id, serialNo: serials[u.id] ?? "", warehouseId: chosenWarehouse as Id<"warehouses">, ...p });
                        done(`${u.product} received.`);
                      } catch (err) {
                        failed(err);
                      }
                    }}
                  />
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="workspace-section">
        <h2>Recalls ({desk.recalls.length})</h2>
        <ul className="record-list">
          {desk.recalls.map((u) => {
            const ready = u.readyAt <= Date.now();
            return (
              <li key={u.id} className="record-card">
                <div>
                  <span className="record-title">{u.product} <span className="muted">{u.serialNo}</span></span>
                  <Who u={u} />
                  <span className="record-meta">{ready ? "Notice period over: hand it over." : `Hand over from ${dateTime(u.readyAt)}.`}</span>
                  <PhotoStrip photos={u.photos} />
                </div>
                <PhotoButton
                  tenantId={tenantId}
                  label="Photo and hand over"
                  disabled={!ready}
                  onPhoto={async (p) => {
                    const who = window.prompt("Name of the person collecting it (check their ID):");
                    if (!who) return;
                    try {
                      await handOver({ tenantId, unitId: u.id, storageId: p.storageId, collectedBy: who });
                      done(`${u.serialNo} handed over to ${who}.`);
                    } catch (err) {
                      failed(err);
                    }
                  }}
                />
              </li>
            );
          })}
        </ul>
        {desk.recalls.length === 0 ? <p className="muted">None.</p> : null}
      </section>

      <section className="workspace-section">
        <h2>In the warehouse ({desk.inStock.length})</h2>
        <ul className="record-list">
          {desk.inStock.map((u) => (
            <li key={u.id} className="record-card">
              <div>
                <span className="record-title">{u.product} <span className="muted">{u.serialNo}</span> {u.countDue ? <span className="pill pill-warn">Count due</span> : null}</span>
                <Who u={u} />
                <PhotoStrip photos={u.photos} />
              </div>
              <div className="record-actions">
                <PhotoButton
                  tenantId={tenantId}
                  label="Count photo"
                  onPhoto={async (p) => {
                    try {
                      await addPhoto({ tenantId, unitId: u.id, kind: "count", ...p });
                      done(`${u.serialNo} counted.`);
                    } catch (err) {
                      failed(err);
                    }
                  }}
                />
                <PhotoButton
                  tenantId={tenantId}
                  label="Record damage"
                  onPhoto={async (p) => {
                    const note = window.prompt("What is damaged? The owner is credited the full purchase price.");
                    if (!note) return;
                    try {
                      await damage({ tenantId, unitId: u.id, storageId: p.storageId, note });
                      done(`${u.serialNo} recorded as damaged; the owner was credited.`);
                    } catch (err) {
                      failed(err);
                    }
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="workspace-section">
        <h2>Taken for orders ({desk.outForOrders.length})</h2>
        <ul className="record-list">
          {desk.outForOrders.map((u) => (
            <li key={u.id} className="record-card">
              <div>
                <span className="record-title">{u.product} <span className="muted">{u.serialNo}</span></span>
                <Who u={u} />
                <PhotoStrip photos={u.photos} />
              </div>
              <PhotoButton
                tenantId={tenantId}
                label="Dispatch photo"
                onPhoto={async (p) => {
                  try {
                    await addPhoto({ tenantId, unitId: u.id, kind: "dispatch", ...p });
                    done(`Dispatch photo added for ${u.serialNo}.`);
                  } catch (err) {
                    failed(err);
                  }
                }}
              />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export default function FinancedStockPage() {
  return (
    <ConfiguredOnly>
      <CompanyPage title="Financed stock" allowedRoles={["super_admin", "inventory_admin"]}>
        {(company) => <Warehouse tenantId={company.tenantId} />}
      </CompanyPage>
    </ConfiguredOnly>
  );
}
