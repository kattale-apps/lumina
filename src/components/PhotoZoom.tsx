"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";

/**
 * A photo filling the screen, to look at closely: pinch or double-tap to zoom (or the + and −
 * buttons, or the mouse wheel), drag to move around. The photo is laid out at the zoomed size
 * rather than stretched, so the browser draws it from the original file and it stays sharp.
 * With several photos, swipe (while not zoomed in), the arrows or the arrow keys go to the others.
 */
export function PhotoZoom({ images, index, onIndex, alt, onClose }: {
  images: string[];
  index: number;
  onIndex: (index: number) => void;
  alt: string;
  onClose: () => void;
}) {
  const t = useT();
  const src = images[index];
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; scale: number } | null>(null);
  const lastTap = useRef(0);
  // The photo's width at 100%: the whole photo fits the screen.
  const [fitWidth, setFitWidth] = useState<number | null>(null);
  const fit = (img: HTMLImageElement | null) => {
    const el = box.current;
    if (!img || !el || !img.naturalWidth) return;
    const aspect = img.naturalWidth / img.naturalHeight;
    setFitWidth(Math.min(el.clientWidth, el.clientHeight * aspect));
  };

  // Zoom keeping the point under the finger (or the middle) where it is.
  const zoomTo = (next: number, at?: { x: number; y: number }) => {
    const el = box.current;
    const clamped = Math.min(6, Math.max(1, next));
    if (!el) return setScale(clamped);
    const rect = el.getBoundingClientRect();
    const fx = (at?.x ?? rect.left + rect.width / 2) - rect.left;
    const fy = (at?.y ?? rect.top + rect.height / 2) - rect.top;
    const ratio = clamped / scale;
    const left = (el.scrollLeft + fx) * ratio - fx;
    const top = (el.scrollTop + fy) * ratio - fy;
    setScale(clamped);
    requestAnimationFrame(() => el.scrollTo({ left, top }));
  };

  /** Another photo, shown whole again. */
  const goTo = (next: number) => {
    if (next < 0 || next >= images.length) return;
    setScale(1);
    setFitWidth(null);
    onIndex(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") goTo(index - 1);
      if (e.key === "ArrowRight") goTo(index + 1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  const distance = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  return (
    <div className="photo-zoom" role="dialog" aria-modal="true" aria-label={alt}>
      <div
        ref={box}
        className="photo-zoom-box"
        style={{ touchAction: "none", cursor: scale > 1 ? "grab" : "zoom-in" }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          swipe.current = pointers.current.size === 1 && scale === 1 ? { x: e.clientX, y: e.clientY } : null;
          if (pointers.current.size === 2) pinch.current = { distance: distance(), scale };
          if (pointers.current.size === 1) {
            const now = Date.now();
            if (now - lastTap.current < 300) zoomTo(scale > 1 ? 1 : 3, { x: e.clientX, y: e.clientY });
            lastTap.current = now;
          }
        }}
        onPointerMove={(e) => {
          const before = pointers.current.get(e.pointerId);
          if (!before) return;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          // One finger (or the mouse) drags the zoomed photo around.
          if (pointers.current.size === 1 && box.current) {
            box.current.scrollLeft -= e.clientX - before.x;
            box.current.scrollTop -= e.clientY - before.y;
          }
          if (pointers.current.size === 2 && pinch.current) {
            const [a, b] = [...pointers.current.values()];
            zoomTo(pinch.current.scale * (distance() / pinch.current.distance), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
          }
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          if (pointers.current.size < 2) pinch.current = null;
          const from = swipe.current;
          swipe.current = null;
          if (!from || scale > 1) return;
          const dx = e.clientX - from.x;
          if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(e.clientY - from.y)) return;
          lastTap.current = 0; // Two quick swipes are not a double-tap.
          goTo(index + (dx < 0 ? 1 : -1));
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          pinch.current = null;
          swipe.current = null;
        }}
        onWheel={(e) => zoomTo(scale * (e.deltaY < 0 ? 1.2 : 1 / 1.2), { x: e.clientX, y: e.clientY })}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={src}
          src={src}
          alt={alt}
          draggable={false}
          onLoad={(e) => fit(e.currentTarget)}
          style={{ width: fitWidth ? `${fitWidth * scale}px` : `${scale * 100}%`, maxWidth: "none", height: "auto" }}
        />
      </div>
      <div className="photo-zoom-controls">
        {images.length > 1 ? (
          <>
            <button type="button" aria-label={t("common.previous")} onClick={() => goTo(index - 1)} disabled={index === 0}>‹</button>
            <span>{index + 1} / {images.length}</span>
            <button type="button" aria-label={t("common.next")} onClick={() => goTo(index + 1)} disabled={index === images.length - 1}>›</button>
          </>
        ) : null}
        <button type="button" aria-label={t("zoom.out")} onClick={() => zoomTo(scale / 1.5)} disabled={scale <= 1}>−</button>
        <span>{Math.round(scale * 100)}%</span>
        <button type="button" aria-label={t("zoom.in")} onClick={() => zoomTo(scale * 1.5)} disabled={scale >= 6}>+</button>
        <button type="button" aria-label={t("common.close")} onClick={onClose}>×</button>
      </div>
    </div>
  );
}
