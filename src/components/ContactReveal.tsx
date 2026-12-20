"use client";

import { useCallback, useEffect, useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../convex/_generated/api";
import { whatsappDigits } from "@/lib/whatsapp";

/**
 * Customer contact details for staff (data loss prevention, convex/lib/contacts.ts). Lists show
 * a masked number; the full number and email come from contacts.reveal, which is logged and
 * limited per hour. What one person has opened stays known for the rest of their visit, so the
 * same record is not asked for twice.
 */
export type Contact = { phone: string | null; email: string | null };

const revealed = new Map<string, Contact>();

function messageOf(error: unknown) {
  if (error instanceof ConvexError && typeof error.data === "string") return error.data;
  return "The contact details could not be opened. Check your connection and try again.";
}

/**
 * The contact behind `ref`. With `auto`, it is opened as soon as the record is on screen (a
 * detail page the person chose to open); otherwise only when `open` is called.
 */
export function useContact(ref: string | null | undefined, auto = false) {
  const reveal = useMutation(api.contacts.reveal);
  const [contact, setContact] = useState<Contact | null>(ref ? revealed.get(ref) ?? null : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = useCallback(async () => {
    if (!ref) return null;
    const known = revealed.get(ref);
    if (known) {
      setContact(known);
      return known;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await reveal({ ref });
      revealed.set(ref, result);
      setContact(result);
      return result;
    } catch (e) {
      setError(messageOf(e));
      return null;
    } finally {
      setBusy(false);
    }
  }, [ref, reveal]);

  useEffect(() => {
    setContact(ref ? revealed.get(ref) ?? null : null);
    setError(null);
    if (auto && ref && !revealed.has(ref)) void open();
  }, [ref, auto, open]);

  return { contact, error, busy, open };
}

/**
 * A masked phone number with a "Show" button; once shown, a call link and (optionally) WhatsApp.
 */
export function ContactNumber({
  contactRef,
  masked,
  whatsapp = false,
  whatsappText
}: {
  contactRef: string;
  masked: string | null;
  whatsapp?: boolean;
  whatsappText?: string;
}) {
  const { contact, error, busy, open } = useContact(contactRef);
  if (!masked) return null;
  if (!contact?.phone) {
    return (
      <span className="contact-number">
        <span>{masked}</span>{" "}
        <button type="button" className="link-button" disabled={busy} onClick={() => void open()}>
          {busy ? "Opening…" : "Show"}
        </button>
        {error ? <span className="auth-message" role="status"> {error}</span> : null}
      </span>
    );
  }
  const wa = whatsapp ? whatsappDigits(contact.phone) : null;
  return (
    <span className="contact-number">
      <a href={`tel:${contact.phone.replace(/\s/g, "")}`}>{contact.phone}</a>
      {wa ? (
        <>
          {" · "}
          <a href={`https://wa.me/${wa}${whatsappText ? `?text=${encodeURIComponent(whatsappText)}` : ""}`} target="_blank" rel="noreferrer">WhatsApp</a>
        </>
      ) : null}
    </span>
  );
}
