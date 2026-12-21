import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { auth } from "./auth";
import { hashKey, KEY_PATTERN } from "./inbox";
import { download, preflight, upload } from "./pdfLinks";
import { preflight as photoPreflight, upload as photoUpload } from "./requestPhotos";
import { deliveryReport } from "./smsReports";

const http = httpRouter();
auth.addHttpRoutes(http);

/** The Android app's background check: how many unread messages this phone's person has. */
http.route({
  path: "/app-inbox",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    let key: unknown;
    try {
      key = ((await request.json()) as { key?: unknown }).key;
    } catch {
      key = undefined;
    }
    if (typeof key !== "string" || !KEY_PATTERN.test(key)) {
      return Response.json({ error: "bad key" }, { status: 400 });
    }
    const result = await ctx.runQuery(internal.inbox.forDevice, { keyHash: await hashKey(key) });
    // An unknown key (signed in elsewhere since, or removed) tells the phone to stop checking.
    if (!result) return Response.json({ count: 0, stop: true });
    return Response.json(result);
  })
});

// PDFs some devices cannot save from the page: upload for a short-lived link, then open it.
http.route({ path: "/pdf-link", method: "POST", handler: upload });
http.route({ path: "/pdf-link", method: "OPTIONS", handler: preflight });
http.route({ path: "/pdf-link", method: "GET", handler: download });

// Nameplate photos from the energy and upgrade checks, uploaded as they are chosen.
http.route({ path: "/request-photo", method: "POST", handler: photoUpload });
http.route({ path: "/request-photo", method: "OPTIONS", handler: photoPreflight });

// Whether SMS codes reached the phone, from Africa's Talking (see convex/smsReports.ts).
http.route({ path: "/sms/delivery-report", method: "POST", handler: deliveryReport });

// Pesapal's payment notifications (IPN), registered as GET by pesapalCheckout:registerIpn. The
// call proves nothing by itself: pesapalCheckout.check asks Pesapal for the payment's real status.
const pesapalIpn = httpAction(async (ctx, request) => {
  const fields: Record<string, string> = Object.fromEntries(new URL(request.url).searchParams);
  if (request.method === "POST") {
    try {
      Object.assign(fields, (await request.json()) as Record<string, string>);
    } catch {
      // Query parameters only.
    }
  }
  const trackingId = String(fields.OrderTrackingId ?? "");
  const reply = (status: 200 | 500) =>
    Response.json({
      orderNotificationType: String(fields.OrderNotificationType ?? "IPNCHANGE"),
      orderTrackingId: trackingId,
      orderMerchantReference: String(fields.OrderMerchantReference ?? ""),
      status
    });
  if (!/^[A-Za-z0-9-]{8,64}$/.test(trackingId)) return reply(500);
  try {
    await ctx.runAction(internal.pesapalCheckout.check, { trackingId });
    return reply(200);
  } catch (error) {
    console.error("Pesapal IPN: status check failed", error);
    return reply(500);
  }
});
http.route({ path: "/pesapal/ipn", method: "GET", handler: pesapalIpn });
http.route({ path: "/pesapal/ipn", method: "POST", handler: pesapalIpn });

export default http;
