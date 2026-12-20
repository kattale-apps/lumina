/**
 * Data loss prevention for customer contact details shown to staff.
 *
 * Lists never carry a customer's full phone number or email: they carry a masked copy and a
 * reference. The full details come only from contacts.reveal, which checks the viewer may see
 * that record, writes the reveal to the audit log, alerts the super admin when one person opens
 * many numbers in an hour, and refuses past a hard limit. So nobody can copy out the customer
 * list from the screens or by calling the backend directly.
 */

/** Kinds of record whose contact details can be revealed. */
export const CONTACT_KINDS = ["customer", "lead", "item", "issue", "order"] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

/** Reveals by one person in one hour before the super admin is alerted, and before they are refused. */
export const REVEAL_ALERT_PER_HOUR = 30;
export const REVEAL_LIMIT_PER_HOUR = 60;
export const HOUR_MS = 60 * 60 * 1000;

export const REVEAL_ACTION = "contact.revealed";
export const ALERT_ACTION = "contact.bulk_reveal_alert";
export const BLOCKED_ACTION = "contact.reveal_blocked";

/** "lead:abc123" for a record's contact details. */
export function contactRef(kind: ContactKind, id: string) {
  return `${kind}:${id}`;
}

export function parseContactRef(ref: string): { kind: ContactKind; id: string } | null {
  const i = ref.indexOf(":");
  if (i < 1) return null;
  const kind = ref.slice(0, i) as ContactKind;
  const id = ref.slice(i + 1);
  if (!(CONTACT_KINDS as readonly string[]).includes(kind) || !/^[a-z0-9]{10,64}$/i.test(id)) return null;
  return { kind, id };
}

/** "0772 •••• 56": enough to recognise a number you already know, not enough to call it. */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("256") && digits.length === 12) digits = `0${digits.slice(3)}`;
  if (digits.length < 7) return "••••";
  return `${digits.slice(0, 4)} •••• ${digits.slice(-2)}`;
}

/** "j•••@gmail.com". */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return "";
  const at = email.indexOf("@");
  if (at < 1) return "•••";
  return `${email[0]}•••${email.slice(at)}`;
}

/** Masks every phone number written inside a line of text, such as "0772 123456 · Kampala". */
export function maskPhonesIn(text: string): string {
  return text.replace(/\+?\d[\d\s-]{7,}\d/g, (m) => maskPhone(m));
}
