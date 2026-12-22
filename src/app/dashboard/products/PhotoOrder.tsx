"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Id } from "../../../../convex/_generated/dataModel";
import { moveTo } from "@/lib/reorder";

type FileId = Id<"productFiles">;
type Photo = { id: FileId; fileName: string; url: string | null };
type Drag = { id: FileId; order: FileId[]; x: number; y: number };

/** How far a mouse moves on a photo before it is a drag rather than a click. */
const DRAG_START_PX = 6;
/** Near the top or bottom of the screen, the page scrolls while a photo is held there. */
const EDGE_PX = 90;

/**
 * A product's photos, put in order by dragging: by the handle with a finger (so the page can still
 * be scrolled over the photos), or by the photo itself with a mouse. The arrows do the same one
 * place at a time, for keyboards. While dragging, only the CSS order changes: moving the elements
 * themselves would end the touch.
 */
export function PhotoOrder({ images, productName, onReorder, onRemove }: {
  images: Photo[];
  productName: string;
  onReorder: (ids: FileId[]) => void;
  onRemove: (id: FileId) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const stop = useRef<(() => void) | null>(null);
  // A drag that ends over the photo must not also open it.
  const dragged = useRef(false);
  useEffect(() => () => stop.current?.(), []);

  const ids = images.map((f) => f.id);

  function start(e: ReactPointerEvent, id: FileId, threshold: number) {
    if (e.button !== 0 || stop.current) return;
    const pointer = e.pointerId;
    const from = { x: e.clientX, y: e.clientY };
    const at = { ...from };
    let order = ids;
    let moving = false;
    let frame = 0;
    dragged.current = false;

    const update = () => {
      const over = [...(list.current?.children ?? [])].find((li) => {
        const r = li.getBoundingClientRect();
        return at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom;
      }) as HTMLElement | undefined;
      const target = over?.dataset.id as FileId | undefined;
      if (target && target !== id) order = moveTo(order, id, order.indexOf(target));
      setDrag({ id, order, ...at });
    };
    const scroll = () => {
      const by = at.y < EDGE_PX ? -8 : at.y > window.innerHeight - EDGE_PX ? 8 : 0;
      if (by) {
        window.scrollBy({ top: by, behavior: "instant" });
        update();
      }
      frame = requestAnimationFrame(scroll);
    };
    const begin = () => {
      moving = true;
      dragged.current = true;
      frame = requestAnimationFrame(scroll);
      update();
    };
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      at.x = ev.clientX;
      at.y = ev.clientY;
      if (moving) update();
      else if (Math.hypot(at.x - from.x, at.y - from.y) >= threshold) begin();
    };
    const finish = (save: boolean) => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      stop.current = null;
      setDrag(null);
      // The click that ends a drag comes right after this; later clicks open photos again.
      setTimeout(() => (dragged.current = false), 0);
      if (save && moving && order.some((x, i) => x !== ids[i])) onReorder(order);
    };
    const onUp = (ev: PointerEvent) => ev.pointerId === pointer && finish(true);
    const onCancel = (ev: PointerEvent) => ev.pointerId === pointer && finish(false);
    const onKey = (ev: KeyboardEvent) => ev.key === "Escape" && finish(false);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    stop.current = () => finish(false);
  }

  const order = drag?.order ?? ids;
  const held = drag ? images.find((f) => f.id === drag.id) : undefined;

  return (
    <>
      <p className="hint">Drag photos into the order customers should see them. The first is the main photo in the shop.</p>
      <ul className={`image-grid photo-order${drag ? " photo-order-active" : ""}`} ref={list}>
        {images.map((file) => {
          const place = order.indexOf(file.id);
          const label = `photo ${place + 1} (${file.fileName})`;
          return (
            <li key={file.id} data-id={file.id} className={drag?.id === file.id ? "photo-order-held" : undefined} style={{ order: place }}>
              <span className="photo-order-place">{place === 0 ? "1 · Main photo" : place + 1}</span>
              {file.url ? (
                <a
                  href={file.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  draggable={false}
                  onPointerDown={(e) => e.pointerType === "mouse" && start(e, file.id, DRAG_START_PX)}
                  onClick={(e) => dragged.current && e.preventDefault()}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={file.url} alt={`${productName}: ${file.fileName}`} loading="lazy" draggable={false} />
                </a>
              ) : null}
              <div className="photo-order-tools">
                <button type="button" aria-label={`Move ${label} earlier`} disabled={place === 0} onClick={() => onReorder(moveTo(ids, file.id, place - 1))}>‹</button>
                <span className="photo-order-handle" aria-hidden="true" onPointerDown={(e) => start(e, file.id, 0)}>⠿ Drag</span>
                <button type="button" aria-label={`Move ${label} later`} disabled={place === ids.length - 1} onClick={() => onReorder(moveTo(ids, file.id, place + 1))}>›</button>
              </div>
              <span className="record-meta photo-order-name">{file.fileName}</span>
              <button type="button" className="button button-secondary button-small" onClick={() => onRemove(file.id)}>
                Remove
              </button>
            </li>
          );
        })}
      </ul>
      {drag && held?.url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="photo-order-ghost" src={held.url} alt="" style={{ left: drag.x, top: drag.y }} />
      ) : null}
    </>
  );
}
