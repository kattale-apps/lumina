"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n";

/**
 * A row that scrolls sideways (tabs, chips), with ‹ and › buttons at its ends whenever there is
 * more to see. A mouse on a desktop cannot swipe, so the buttons are the way along.
 */
export function ScrollRow({
  className,
  children,
  role,
  label
}: {
  className: string;
  children: ReactNode;
  role?: string;
  label?: string;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ before: false, after: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () =>
      setMore((was) => {
        const next = { before: el.scrollLeft > 2, after: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 };
        return next.before === was.before && next.after === was.after ? was : next;
      });
    update();
    el.addEventListener("scroll", update, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(el);
    for (const child of Array.from(el.children)) resize.observe(child);
    return () => {
      el.removeEventListener("scroll", update);
      resize.disconnect();
    };
  });

  const move = (direction: 1 | -1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: direction * Math.max(120, el.clientWidth * 0.8), behavior: "smooth" });
  };

  return (
    <div className="scroll-row">
      {more.before ? (
        <button type="button" className="scroll-row-button scroll-row-before" aria-label={t("common.previous")} onClick={() => move(-1)}>
          ‹
        </button>
      ) : null}
      <div ref={ref} className={className} role={role} aria-label={label}>
        {children}
      </div>
      {more.after ? (
        <button type="button" className="scroll-row-button scroll-row-after" aria-label={t("common.next")} onClick={() => move(1)}>
          ›
        </button>
      ) : null}
    </div>
  );
}
