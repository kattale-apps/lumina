"use client";

import { useCallback, useEffect } from "react";
import { usePathname } from "next/navigation";
import { useConvexAuth, useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { deviceLabel } from "@/lib/device";
import { readConsent, useConsent } from "@/lib/consent";

const KEY = "solar-switch-visitor";

/**
 * This browser's random visitor id, made on the first visit after the visitor accepts tracking.
 * Null until then (or if they decline), so nothing is recorded or linked.
 */
export function visitorId() {
  if (readConsent() !== "accepted") return null;
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

type Kind = "page" | "product" | "add_to_order" | "order" | "estimate" | "quote_request" | "item_request";

/** Records one thing a visitor did. Never throws or waits: tracking must not get in the way. */
export function useTrack() {
  const record = useMutation(api.visits.record);
  return useCallback(
    (kind: Kind, extra: { productId?: string; label?: string } = {}) => {
      const id = visitorId();
      if (!id) return;
      void record({ visitorId: id, kind, path: window.location.pathname, device: deviceLabel(), ...extra }).catch(() => undefined);
    },
    [record]
  );
}

// Public pages worth recording when opened (staff pages are in the audit log instead).
const PUBLIC = /^\/($|shop|estimate|request-item|about|sign-up|sign-in|my-orders|my-requests|profile)/;

/** Records public page openings, and links this browser's history to the account after sign-in. */
export function VisitorTracker() {
  const path = usePathname();
  const track = useTrack();
  const { isAuthenticated } = useConvexAuth();
  const link = useMutation(api.visits.link);
  const consent = useConsent();

  useEffect(() => {
    if (consent === "accepted" && path && PUBLIC.test(path)) track("page");
  }, [path, track, consent]);

  useEffect(() => {
    if (!isAuthenticated || consent !== "accepted") return;
    const id = visitorId();
    if (id) void link({ visitorId: id, device: deviceLabel() }).catch(() => undefined);
  }, [isAuthenticated, link, consent]);

  return null;
}
