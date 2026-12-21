import { describe, expect, test } from "vitest";
import { LIVE_URL, SANDBOX_URL, envMode, ipnIdName, majorAmount, merchantReference, pesapalEnv, pesapalReady, registerIpnUrl, statusFromCode, submitOrder, transactionStatus } from "./pesapal";

describe("Pesapal settings named as on the dev deployment (PESAPAL_ENV + unprefixed keys)", () => {
  const dev = {
    PESAPAL_ENV: "sandbox",
    PESAPAL_CONSUMER_KEY: "k",
    PESAPAL_CONSUMER_SECRET: "s",
    PESAPAL_BASE_URL: "https://pay.pesapal.com/v3",
    SITE_URL: "https://lumina-git-dev-kattale-apps.vercel.app/"
  };

  test("the keys serve the mode PESAPAL_ENV names, and only that one", () => {
    expect(pesapalEnv("sandbox", dev)).toMatchObject({ PESAPAL_CONSUMER_KEY: "k", PESAPAL_CONSUMER_SECRET: "s" });
    expect(pesapalEnv("live", dev)).toMatchObject({ PESAPAL_CONSUMER_KEY: undefined, PESAPAL_CONSUMER_SECRET: undefined });
    // Pesapal's address follows the mode, whatever PESAPAL_BASE_URL says.
    expect(pesapalEnv("sandbox", dev).PESAPAL_BASE_URL).toBe(SANDBOX_URL);
    expect(pesapalEnv("sandbox", dev).PESAPAL_CALLBACK_URL).toBe("https://lumina-git-dev-kattale-apps.vercel.app/pay/return");
    // Not ready until the IPN is registered and its id saved as PESAPAL_IPN_ID.
    expect(pesapalReady(pesapalEnv("sandbox", dev))).toBe(false);
    expect(ipnIdName("sandbox", dev)).toBe("PESAPAL_IPN_ID");
    expect(pesapalReady(pesapalEnv("sandbox", { ...dev, PESAPAL_IPN_ID: "i" }))).toBe(true);
    expect(pesapalReady(pesapalEnv("live", { ...dev, PESAPAL_IPN_ID: "i" }))).toBe(false);
  });

  test("a mode's own prefixed set wins, whole, never mixed with the unprefixed one", () => {
    const both = { ...dev, PESAPAL_IPN_ID: "i", PESAPAL_SANDBOX_CONSUMER_KEY: "sk" };
    expect(pesapalEnv("sandbox", both)).toMatchObject({ PESAPAL_CONSUMER_KEY: "sk", PESAPAL_CONSUMER_SECRET: undefined, PESAPAL_IPN_ID: undefined });
    expect(ipnIdName("sandbox", both)).toBe("PESAPAL_SANDBOX_IPN_ID");
  });

  test("PESAPAL_ENV spellings", () => {
    expect(envMode("Sandbox ")).toBe("sandbox");
    expect(envMode("test")).toBe("sandbox");
    expect(envMode("production")).toBe("live");
    expect(envMode("LIVE")).toBe("live");
    expect(envMode("")).toBeNull();
    expect(envMode("staging")).toBeNull();
  });
});

const env = {
  PESAPAL_CONSUMER_KEY: "key",
  PESAPAL_CONSUMER_SECRET: "secret",
  PESAPAL_IPN_ID: "ipn-1",
  PESAPAL_BASE_URL: "https://pesapal.test/v3/"
};

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

/** A pretend Pesapal: answers by path and records every call. */
function fakePesapal(answers: Record<string, unknown>) {
  const calls: Call[] = [];
  const fetcher = (async (input: string, init: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const path = Object.keys(answers).find((p) => url.includes(p));
    if (!path) return new Response("not found", { status: 404 });
    return Response.json(answers[path]);
  }) as unknown as typeof fetch;
  return { calls, fetcher };
}

const token = { "/api/Auth/RequestToken": { token: "tok", expiryDate: "2026-12-19T10:05:00Z", error: null, status: "200" } };

describe("Pesapal client", () => {
  test("ready only with keys and the registered IPN", () => {
    expect(pesapalReady(env)).toBe(true);
    expect(pesapalReady({ ...env, PESAPAL_IPN_ID: "" })).toBe(false);
    expect(pesapalReady({})).toBe(false);
  });

  test("sandbox and live each read their own keys and address; the return page is on the site", () => {
    const vars = {
      PESAPAL_SANDBOX_CONSUMER_KEY: "sk", PESAPAL_SANDBOX_CONSUMER_SECRET: "ss", PESAPAL_SANDBOX_IPN_ID: "si",
      PESAPAL_LIVE_CONSUMER_KEY: "lk",
      SITE_URL: "https://dev.solarswitchapp.com/"
    };
    expect(pesapalEnv("sandbox", vars)).toEqual({
      PESAPAL_CONSUMER_KEY: "sk", PESAPAL_CONSUMER_SECRET: "ss", PESAPAL_IPN_ID: "si",
      PESAPAL_BASE_URL: SANDBOX_URL, PESAPAL_CALLBACK_URL: "https://dev.solarswitchapp.com/pay/return"
    });
    expect(pesapalReady(pesapalEnv("sandbox", vars))).toBe(true);
    // Live keys are incomplete: live payments stay off, whatever the sandbox has.
    expect(pesapalEnv("live", vars)).toMatchObject({ PESAPAL_CONSUMER_KEY: "lk", PESAPAL_BASE_URL: LIVE_URL });
    expect(pesapalReady(pesapalEnv("live", vars))).toBe(false);
    expect(pesapalEnv("sandbox", {}).PESAPAL_CALLBACK_URL).toBe("https://www.solarswitchapp.com/pay/return");
    expect(pesapalEnv("sandbox", { SITE_URL: "x", PESAPAL_CALLBACK_URL: "https://a.test/back" }).PESAPAL_CALLBACK_URL).toBe("https://a.test/back");
  });

  test("merchant references: allowed characters, at most 50, new each try", () => {
    const a = merchantReference("SO-2026-00012", 1_000);
    const b = merchantReference("SO-2026-00012", 2_000);
    expect(a).toMatch(/^[A-Za-z0-9\-_.:]{1,50}$/);
    expect(a).not.toBe(b);
    expect(merchantReference("SO 2026/#12 & more".repeat(5), 1)).toMatch(/^[A-Za-z0-9\-_.:]{1,50}$/);
  });

  test("amounts go in major units", () => {
    expect(majorAmount(1_250_000, 0)).toBe(1_250_000);
    expect(majorAmount(12_345, 2)).toBe(123.45);
  });

  test("status codes: 1 completed, 2 failed, 3 reversed, anything else not paid yet", () => {
    expect(statusFromCode(1)).toBe("completed");
    expect(statusFromCode("2")).toBe("failed");
    expect(statusFromCode(3)).toBe("reversed");
    expect(statusFromCode(0)).toBe("pending");
    expect(statusFromCode(undefined)).toBe("pending");
  });

  test("submits the order with a token, the IPN id and the callback page", async () => {
    const { calls, fetcher } = fakePesapal({
      ...token,
      "/api/Transactions/SubmitOrderRequest": { order_tracking_id: "b945e4af-80a5-4ec1-8706-e03f8332fb04", merchant_reference: "SO-1", redirect_url: "https://pay.test/iframe?x", error: null, status: "200" }
    });
    const created = await submitOrder(
      { reference: "SO-1-ABC", currency: "UGX", amount: 1_250_000, description: "Solar Switch order SO-1", customerName: "Grace Namuli Achieng", customerPhone: "+256700000000" },
      env,
      fetcher
    );
    expect(created).toEqual({ trackingId: "b945e4af-80a5-4ec1-8706-e03f8332fb04", redirectUrl: "https://pay.test/iframe?x" });
    expect(calls[0]).toMatchObject({ url: "https://pesapal.test/v3/api/Auth/RequestToken", method: "POST", body: { consumer_key: "key", consumer_secret: "secret" } });
    expect(calls[1].url).toBe("https://pesapal.test/v3/api/Transactions/SubmitOrderRequest");
    expect(calls[1].headers.Authorization).toBe("Bearer tok");
    expect(calls[1].body).toMatchObject({
      id: "SO-1-ABC",
      currency: "UGX",
      amount: 1_250_000,
      callback_url: "https://www.solarswitchapp.com/pay/return",
      notification_id: "ipn-1",
      billing_address: { phone_number: "+256700000000", first_name: "Grace", last_name: "Namuli Achieng" }
    });
  });

  test("an error from Pesapal is thrown, even with HTTP 200", async () => {
    const { fetcher } = fakePesapal({
      ...token,
      "/api/Transactions/SubmitOrderRequest": { error: { error_type: "api_error", code: "duplicate", message: "Duplicate merchant reference" }, status: "500" }
    });
    await expect(
      submitOrder({ reference: "x", currency: "UGX", amount: 1, description: "d", customerName: "A", customerPhone: "1" }, env, fetcher)
    ).rejects.toThrow(/Duplicate merchant reference/);
  });

  test("reads the transaction status", async () => {
    const { calls, fetcher } = fakePesapal({
      ...token,
      "/api/Transactions/GetTransactionStatus": {
        payment_method: "Visa", amount: 1250000, created_date: "2026-12-19T10:00:00", confirmation_code: "6513008693186320103009",
        payment_status_description: "Completed", status_code: 1, merchant_reference: "SO-1-ABC", payment_account: "476173**0010", currency: "ugx", status: "200", error: { error_type: null, code: null, message: null }
      }
    });
    const result = await transactionStatus("b945e4af-80a5", env, fetcher);
    expect(calls[1].url).toBe("https://pesapal.test/v3/api/Transactions/GetTransactionStatus?orderTrackingId=b945e4af-80a5");
    expect(result).toEqual({ status: "completed", amount: 1_250_000, currency: "UGX", method: "Visa", account: "476173**0010", confirmationCode: "6513008693186320103009" });
  });

  test("registers the IPN address as GET", async () => {
    const { calls, fetcher } = fakePesapal({ ...token, "/api/URLSetup/RegisterIPN": { ipn_id: "e32182ca-0983-4fa0-91bc-c3bb813ba750", error: null, status: "200" } });
    expect(await registerIpnUrl("https://x.convex.site/pesapal/ipn", env, fetcher)).toBe("e32182ca-0983-4fa0-91bc-c3bb813ba750");
    expect(calls[1].body).toEqual({ url: "https://x.convex.site/pesapal/ipn", ipn_notification_type: "GET" });
  });
});
