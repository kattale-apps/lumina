/**
 * Delivery reports from Africa's Talking. When the SMS with a sign-up or reset code reaches the
 * phone (or the network gives up on it), Africa's Talking posts the outcome here. Set the
 * callback URL in the Africa's Talking dashboard (SMS > SMS Callback URLs > Delivery Reports) to
 * https://<deployment>.convex.site/sms/delivery-report.
 *
 * The reports are only written to the logs, with the number shortened: enough to see which
 * network drops codes (MTN Uganda is network 64110, Airtel 64101) and why.
 */
import { httpAction } from "./_generated/server";
import { maskPhone } from "./lib/otp";

const NETWORKS: Record<string, string> = { "64110": "MTN Uganda", "64101": "Airtel Uganda", "64114": "Africell", "64111": "UTL", "64122": "Airtel Uganda" };

/** One log line for a delivery report's fields. */
export function describeDeliveryReport(fields: Record<string, string>) {
  const network = fields.networkCode ? `${NETWORKS[fields.networkCode] ?? "network"} ${fields.networkCode}` : "network ?";
  const phone = fields.phoneNumber ? maskPhone(fields.phoneNumber) : "?";
  const reason = fields.failureReason ? `, reason ${fields.failureReason}` : "";
  return `SMS delivery report ${fields.id ?? "?"} to ${phone} (${network}): ${fields.status ?? "?"}${reason}`;
}

export const deliveryReport = httpAction(async (_ctx, request) => {
  let fields: Record<string, string> = {};
  try {
    const text = await request.text();
    fields = text.trim().startsWith("{")
      ? Object.fromEntries(Object.entries(JSON.parse(text) as Record<string, unknown>).map(([k, v]) => [k, String(v)]))
      : Object.fromEntries(new URLSearchParams(text));
  } catch {
    fields = {};
  }
  const line = describeDeliveryReport(fields);
  if (fields.status && !["Success", "Sent", "Buffered", "Submitted"].includes(fields.status)) console.warn(line);
  else console.log(line);
  return new Response("ok", { status: 200 });
});
