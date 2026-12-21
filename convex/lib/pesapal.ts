/**
 * Pesapal API 3.0: the connector behind payment options with connector "pesapal" (for now,
 * Checkout with Kattale). Pesapal hosts the payment page (mobile money and cards) and adds its own
 * service fee there.
 *
 * Settings (Convex environment variables). Sandbox keys never serve a live option, nor live keys a
 * sandbox one. Either way of naming them works:
 *  - One key set per deployment (as on the dev deployment): PESAPAL_ENV ("sandbox" or "live") with
 *    PESAPAL_CONSUMER_KEY, PESAPAL_CONSUMER_SECRET and PESAPAL_IPN_ID. Used only by options in the
 *    mode PESAPAL_ENV names.
 *  - A set per mode: PESAPAL_SANDBOX_CONSUMER_KEY / _CONSUMER_SECRET / _IPN_ID and the same with
 *    PESAPAL_LIVE_. These win over the unprefixed ones for their mode.
 *  The IPN id comes from registering https://<deployment>.convex.site/pesapal/ipn once per key set:
 *  `npx convex run pesapalCheckout:registerIpn '{"mode":"sandbox"}'`.
 *  Pesapal's address always follows the mode (sandbox: cybqa.pesapal.com, live: pay.pesapal.com);
 *  PESAPAL_BASE_URL is not read, so a key set can never be sent to the other environment.
 *  - SITE_URL (already set for sign-in): Pesapal sends the customer back to <SITE_URL>/pay/return;
 *    PESAPAL_CALLBACK_URL overrides it.
 *
 * The flow: SubmitOrderRequest gives a payment page (shown in a sheet over our page). Pesapal then
 * calls the IPN address and sends the customer to the return page; neither says whether the
 * payment went through, so both ask GetTransactionStatus, and only that answer settles a payment.
 */

type Env = Record<string, string | undefined>;
type Fetch = typeof fetch;
export type PesapalMode = "sandbox" | "live";

export const SANDBOX_URL = "https://cybqa.pesapal.com/pesapalv3";
export const LIVE_URL = "https://pay.pesapal.com/v3";
export const DEFAULT_CALLBACK_URL = "https://www.solarswitchapp.com/pay/return";

/** The mode PESAPAL_ENV names, or null when it is empty or not understood. */
export function envMode(value: string | undefined): PesapalMode | null {
  const v = (value ?? "").trim().toLowerCase();
  if (["sandbox", "test", "testing", "demo", "dev", "development"].includes(v)) return "sandbox";
  if (["live", "production", "prod"].includes(v)) return "live";
  return null;
}

/** Which variable holds the IPN id for this mode's key set, for registerIpn's instructions. */
export function ipnIdName(mode: PesapalMode, env: Env) {
  const prefix = mode === "live" ? "PESAPAL_LIVE_" : "PESAPAL_SANDBOX_";
  const own = Boolean(env[`${prefix}CONSUMER_KEY`] || env[`${prefix}CONSUMER_SECRET`] || env[`${prefix}IPN_ID`]);
  return !own && envMode(env.PESAPAL_ENV) === mode ? "PESAPAL_IPN_ID" : `${prefix}IPN_ID`;
}

/** The settings for one mode, in the shape the calls below read. */
export function pesapalEnv(mode: PesapalMode, env: Env): Env {
  const prefix = mode === "live" ? "PESAPAL_LIVE_" : "PESAPAL_SANDBOX_";
  const site = env.SITE_URL?.trim().replace(/\/+$/, "");
  // A whole key set, never mixed: the mode's own (prefixed) set if it has one, otherwise the
  // unprefixed set, which belongs to the mode PESAPAL_ENV names and to no other.
  const own = Boolean(env[`${prefix}CONSUMER_KEY`] || env[`${prefix}CONSUMER_SECRET`] || env[`${prefix}IPN_ID`]);
  const plain = !own && envMode(env.PESAPAL_ENV) === mode;
  const pick = (name: string) => (own ? env[`${prefix}${name}`] : plain ? env[`PESAPAL_${name}`] : undefined);
  return {
    PESAPAL_CONSUMER_KEY: pick("CONSUMER_KEY"),
    PESAPAL_CONSUMER_SECRET: pick("CONSUMER_SECRET"),
    PESAPAL_IPN_ID: pick("IPN_ID"),
    PESAPAL_BASE_URL: mode === "live" ? LIVE_URL : SANDBOX_URL,
    PESAPAL_CALLBACK_URL: env.PESAPAL_CALLBACK_URL?.trim() || (site && /^https?:\/\//.test(site) ? `${site}/pay/return` : DEFAULT_CALLBACK_URL)
  };
}

/** Whether payments can be taken in this mode: keys and the registered IPN are set. */
export function pesapalReady(env: Env) {
  return Boolean(env.PESAPAL_CONSUMER_KEY && env.PESAPAL_CONSUMER_SECRET && env.PESAPAL_IPN_ID);
}

function baseUrl(env: Env) {
  return (env.PESAPAL_BASE_URL?.trim() || SANDBOX_URL).replace(/\/+$/, "");
}

export function callbackUrl(env: Env) {
  return env.PESAPAL_CALLBACK_URL?.trim() || DEFAULT_CALLBACK_URL;
}

async function call<R>(env: Env, fetcher: Fetch, path: string, init: { method: "GET" | "POST"; token?: string; body?: unknown }): Promise<R> {
  const response = await fetcher(`${baseUrl(env)}${path}`, {
    method: init.method,
    headers: {
      Accept: "application/json",
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(init.token ? { Authorization: `Bearer ${init.token}` } : {})
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined
  });
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  // Pesapal reports problems in an `error` object, sometimes with HTTP 200.
  const error = (data as { error?: { message?: string; code?: string } | null } | null)?.error;
  if (!response.ok || !data || (error && typeof error === "object" && (error.message || error.code))) {
    throw new Error(`Pesapal ${path} failed (${response.status}): ${error?.message ?? error?.code ?? text.slice(0, 200)}`);
  }
  return data as R;
}

/** A token for the next calls. It lasts at most 5 minutes, so one is fetched per action. */
export async function requestToken(env: Env, fetcher: Fetch = fetch) {
  const key = env.PESAPAL_CONSUMER_KEY;
  const secret = env.PESAPAL_CONSUMER_SECRET;
  if (!key || !secret) throw new Error("Pesapal is not set up: PESAPAL_CONSUMER_KEY and PESAPAL_CONSUMER_SECRET are needed.");
  const data = await call<{ token?: string }>(env, fetcher, "/api/Auth/RequestToken", {
    method: "POST",
    body: { consumer_key: key, consumer_secret: secret }
  });
  if (!data.token) throw new Error("Pesapal gave no token.");
  return data.token;
}

/** Registers the address Pesapal calls when a payment changes. Returns the ipn_id to save. */
export async function registerIpnUrl(url: string, env: Env, fetcher: Fetch = fetch) {
  const token = await requestToken(env, fetcher);
  const data = await call<{ ipn_id?: string }>(env, fetcher, "/api/URLSetup/RegisterIPN", {
    method: "POST",
    token,
    body: { url, ipn_notification_type: "GET" }
  });
  if (!data.ipn_id) throw new Error("Pesapal gave no ipn_id.");
  return data.ipn_id;
}

/** A merchant reference Pesapal accepts: letters, digits and - _ . :, at most 50, new for each try. */
export function merchantReference(orderNumber: string, now: number) {
  const base = orderNumber.replace(/[^A-Za-z0-9\-_.:]/g, "").slice(0, 40);
  return `${base}-${now.toString(36).toUpperCase()}`.slice(0, 50);
}

/** The amount Pesapal expects (major units, e.g. shillings) from integer minor units. */
export function majorAmount(minor: number, exponent: number) {
  return Number((minor / 10 ** exponent).toFixed(exponent));
}

export type SubmitOrder = {
  reference: string;
  currency: string;
  amount: number;
  description: string;
  customerName: string;
  customerPhone: string;
};

/** Creates the payment at Pesapal. Returns its tracking id and the page where the customer pays. */
export async function submitOrder(order: SubmitOrder, env: Env, fetcher: Fetch = fetch) {
  const ipnId = env.PESAPAL_IPN_ID;
  if (!ipnId) throw new Error("Pesapal is not set up: PESAPAL_IPN_ID is needed.");
  const token = await requestToken(env, fetcher);
  const [first, ...rest] = order.customerName.trim().split(/\s+/);
  const data = await call<{ order_tracking_id?: string; redirect_url?: string }>(env, fetcher, "/api/Transactions/SubmitOrderRequest", {
    method: "POST",
    token,
    body: {
      id: order.reference,
      currency: order.currency,
      amount: order.amount,
      description: order.description.slice(0, 100),
      callback_url: callbackUrl(env),
      notification_id: ipnId,
      billing_address: {
        phone_number: order.customerPhone,
        first_name: (first ?? "").slice(0, 50),
        last_name: rest.join(" ").slice(0, 50)
      }
    }
  });
  if (!data.order_tracking_id || !data.redirect_url) throw new Error("Pesapal gave no tracking id or payment page.");
  return { trackingId: data.order_tracking_id, redirectUrl: data.redirect_url };
}

export type CardStatus = "pending" | "completed" | "failed" | "reversed";

/** Pesapal's status_code: 1 completed, 2 failed, 3 reversed; 0 (invalid) means not paid yet. */
export function statusFromCode(code: unknown): CardStatus {
  const n = Number(code);
  return n === 1 ? "completed" : n === 2 ? "failed" : n === 3 ? "reversed" : "pending";
}

/** What Pesapal says about one payment. */
export async function transactionStatus(trackingId: string, env: Env, fetcher: Fetch = fetch) {
  const token = await requestToken(env, fetcher);
  const data = await call<{
    status_code?: number | string;
    amount?: number | string;
    currency?: string;
    payment_method?: string;
    payment_account?: string;
    confirmation_code?: string;
    merchant_reference?: string;
  }>(env, fetcher, `/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(trackingId)}`, { method: "GET", token });
  return {
    status: statusFromCode(data.status_code),
    amount: data.amount === undefined || data.amount === null || data.amount === "" ? null : Number(data.amount),
    currency: data.currency ? String(data.currency).toUpperCase() : null,
    method: data.payment_method ? String(data.payment_method).slice(0, 40) : undefined,
    account: data.payment_account ? String(data.payment_account).slice(0, 40) : undefined,
    confirmationCode: data.confirmation_code ? String(data.confirmation_code).slice(0, 80) : undefined
  };
}
