"use client";

import { useRef, useState } from "react";
import { PhotoZoom } from "@/components/PhotoZoom";
import { useT } from "@/lib/i18n";

/**
 * A product's photos in a strip that scrolls sideways: swipe on a phone, or use the arrows or the
 * small photos below. Tapping a photo opens it full screen, where the others can be reached too.
 */
export function PhotoGallery({ images, name, zoom, onZoom }: {
  images: string[];
  name: string;
  zoom: boolean;
  onZoom: (open: boolean) => void;
}) {
  const t = useT();
  const strip = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(0);
  const last = images.length - 1;
  const current = Math.min(shown, last);
  const many = images.length > 1;

  const show = (i: number, behavior: ScrollBehavior = "smooth") => {
    const el = strip.current;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollTo({ left: i * el.clientWidth, behavior: calm ? "instant" : behavior });
  };

  return (
    <div className="product-sheet-photos">
      <div className="photo-strip-wrap">
        <div
          ref={strip}
          className={`photo-strip${many ? " photo-strip-many" : ""}`}
          onScroll={(e) => setShown(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
        >
          {images.map((url, i) => (
            <button
              key={url}
              type="button"
              className="product-sheet-zoom"
              aria-label={many ? `${t("shop.photo", { n: i + 1 })}: ${t("shop.zoomPhoto")}` : t("shop.zoomPhoto")}
              tabIndex={i === current ? 0 : -1}
              onClick={() => onZoom(true)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="product-sheet-photo" src={url} alt={name} loading={i < 2 ? "eager" : "lazy"} draggable={false} />
            </button>
          ))}
        </div>
        {many ? (
          <>
            <button type="button" className="photo-arrow photo-arrow-prev" aria-label={t("common.previous")} disabled={current === 0} onClick={() => show(current - 1)}>‹</button>
            <button type="button" className="photo-arrow photo-arrow-next" aria-label={t("common.next")} disabled={current === last} onClick={() => show(current + 1)}>›</button>
            <span className="photo-count" aria-hidden="true">{current + 1} / {images.length}</span>
          </>
        ) : null}
        <span className="product-sheet-zoom-hint" aria-hidden="true">🔍 {t("shop.zoomHint")}</span>
      </div>
      {zoom ? (
        <PhotoZoom images={images} index={current} onIndex={(i) => show(i, "instant")} alt={name} onClose={() => onZoom(false)} />
      ) : null}
      {many ? (
        <div className="quick-row">
          {images.map((url, i) => (
            <button key={url} type="button" className={`photo-thumb${i === current ? " photo-thumb-on" : ""}`} aria-label={t("shop.photo", { n: i + 1 })} aria-current={i === current} onClick={() => show(i)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
