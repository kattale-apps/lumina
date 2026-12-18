"use client";

import { useConvex } from "convex/react";
import { useEffect, useState } from "react";

/**
 * A status box for diagnosing a page that keeps loading, shown only with ?diag=1 in the address:
 * whether the data connection is open, what is waiting on it, and whether the offline service
 * worker controls the page. Nothing personal is shown.
 */
export function ConnectionDiag({ waitingFor }: { waitingFor: string }) {
  const convex = useConvex();
  const [on, setOn] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  useEffect(() => {
    setOn(new URLSearchParams(window.location.search).get("diag") === "1");
  }, []);
  useEffect(() => {
    if (!on) return;
    const started = Date.now();
    const tick = () => {
      const s = convex.connectionState() as unknown as Record<string, unknown>;
      const sw = typeof navigator !== "undefined" && "serviceWorker" in navigator ? Boolean(navigator.serviceWorker.controller) : false;
      let keys: string[] = [];
      try {
        keys = Object.keys(localStorage).map((k) => k.replace(/[A-Za-z0-9_-]{24,}/g, "…"));
      } catch {
        keys = ["(no storage)"];
      }
      setLines([
        `seconds: ${Math.round((Date.now() - started) / 1000)}`,
        `waiting for: ${waitingFor}`,
        `service worker controls page: ${sw}`,
        ...Object.entries(s).map(([k, v]) => `${k}: ${v instanceof Date ? v.toISOString() : JSON.stringify(v)}`),
        `stored keys: ${keys.join(", ") || "none"}`
      ]);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [on, convex, waitingFor]);
  if (!on) return null;
  return (
    <pre
      aria-label="Connection status"
      style={{ position: "fixed", left: 8, right: 8, bottom: 8, zIndex: 9999, background: "#111", color: "#7CFC9A", fontSize: 11, padding: 8, whiteSpace: "pre-wrap", maxHeight: "45vh", overflow: "auto" }}
    >
      {lines.join("\n")}
    </pre>
  );
}
