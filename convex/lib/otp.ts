/**
 * One-time codes: confirming a new account's email or phone number, and resetting a forgotten
 * password.
 *
 * Emails go out through Resend. SMS to Ugandan numbers (MTN and Airtel alike: eSMS picks the
 * route from the number) go through eSMS Africa when ESMS_API_KEY is set, otherwise through
 * Africa's Talking. Set on the Convex deployment:
 *   AUTH_RESEND_KEY            Resend API key
 *   AUTH_EMAIL_FROM            e.g. "Solar Switch <no-reply@solarswitchapp.com>" (a domain verified in Resend)
 *   ESMS_API_KEY               eSMS Africa key (esms_live_… or, for tests that send nothing, esms_test_…)
 *   ESMS_SENDER_ID             optional: a sender name approved in the eSMS dashboard
 *   AFRICASTALKING_USERNAME    fallback: the app's username ("sandbox" for the test sandbox)
 *   AFRICASTALKING_API_KEY     its API key
 *   AFRICASTALKING_SENDER_ID   optional: an approved sender name or short code
 * For local development only, OTP_LOG_CODES=true writes codes to the Convex logs instead.
 */
import { ConvexError } from "convex/values";
import { OTP_LENGTH, OTP_MINUTES, normaliseLoginId } from "./identifier";

export { OTP_LENGTH, OTP_MINUTES };

/** A random 6-digit code, every value equally likely. */
export function generateOtp() {
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < limit) return String(buffer[0] % 1_000_000).padStart(OTP_LENGTH, "0");
  }
}

export const SEND_FAILED_EMAIL = "We could not send the code to that email. Check the address and try again in a minute.";
export const SEND_FAILED_SMS = "We could not send the code by SMS. Check the number and try again in a minute.";
export const SENDING_NOT_SET_UP = "Codes cannot be sent right now. Please contact customer care.";
export const TOO_MANY_CODES = "Too many codes were asked for. Wait a few minutes, then try again.";

/**
 * At most this many codes an hour to one email or number, and never two within the gap: someone
 * typing other people's numbers into "Forgot password" cannot flood their phone or use up SMS credit.
 */
export const MAX_CODES_PER_HOUR = 5;
export const MIN_GAP_MS = 30 * 1000;

/** Until an SMS sender is set up, new accounts are made with an email address only. */
export const PHONE_SIGN_UP_LATER = "For now, please sign up with your email address. Signing up with a phone number is coming soon.";

/** Whether codes can go out by SMS (eSMS or Africa's Talking is set up), so phone numbers can sign up. */
export function smsReady(env: Record<string, string | undefined> = process.env) {
  return (
    Boolean(env.ESMS_API_KEY) ||
    Boolean(env.AFRICASTALKING_USERNAME && env.AFRICASTALKING_API_KEY) ||
    env.OTP_LOG_CODES === "true"
  );
}

type Fetch = typeof fetch;
type Env = Record<string, string | undefined>;
export type OtpPurpose = "signup" | "reset" | "signin" | "withdrawal";

function wording(purpose: OtpPurpose, code: string) {
  if (purpose === "withdrawal") {
    return {
      subject: `${code} confirms your Solar Switch withdrawal`,
      lead: "Your Solar Switch withdrawal confirmation code is:",
      use: "Type it in your wallet in the app to confirm the withdrawal you asked for. If you did not ask to withdraw, do not use it and contact customer care.",
      sms: `Your Solar Switch withdrawal code is ${code}. Type it in your wallet to confirm. Valid ${OTP_MINUTES} minutes. Never share it; if you did not ask to withdraw, call customer care.`
    };
  }
  if (purpose === "signin") {
    return {
      subject: `${code} is your Solar Switch sign-in code`,
      lead: "Your Solar Switch sign-in code is:",
      use: "Type it in the workspace to finish signing in. If you did not just sign in, change your password now.",
      sms: `Your Solar Switch sign-in code is ${code}. It expires in ${OTP_MINUTES} minutes. Do not share it with anyone.`
    };
  }
  return purpose === "reset"
    ? {
        subject: `${code} is your Solar Switch password reset code`,
        lead: "Your Solar Switch password reset code is:",
        use: "Type it on the sign-in page, then choose a new password.",
        sms: `Your Solar Switch password reset code is ${code}. It expires in ${OTP_MINUTES} minutes. Do not share it with anyone.`
      }
    : {
        subject: `${code} is your Solar Switch code`,
        lead: "Your Solar Switch code is:",
        use: "Type it on the sign-up page to confirm it is you.",
        sms: `Your Solar Switch code is ${code}. It expires in ${OTP_MINUTES} minutes. Do not share it with anyone.`
      };
}

/** Sends the code to the email or phone the account was made with. Throws a message people can act on. */
export async function sendOtp(
  identifier: string,
  code: string,
  { purpose = "signup", env = process.env, fetcher = fetch }: { purpose?: OtpPurpose; env?: Env; fetcher?: Fetch } = {}
) {
  const id = normaliseLoginId(identifier);
  if (!id) throw new ConvexError(SENDING_NOT_SET_UP);
  if (env.OTP_LOG_CODES === "true") {
    console.log(`${purpose === "reset" ? "Reset" : purpose === "withdrawal" ? "Withdrawal" : "Sign-up"} code for ${id.value}: ${code}`);
    return;
  }
  if (id.kind === "email") await sendEmail(id.value, code, purpose, env, fetcher);
  else if (env.ESMS_API_KEY) await sendSmsByEsms(id.value, code, purpose, env, fetcher);
  else await sendSms(id.value, code, purpose, env, fetcher);
}

async function sendEmail(to: string, code: string, purpose: OtpPurpose, env: Env, fetcher: Fetch) {
  const key = env.AUTH_RESEND_KEY;
  const from = env.AUTH_EMAIL_FROM;
  if (!key || !from) {
    console.error("Email codes are not set up: AUTH_RESEND_KEY and AUTH_EMAIL_FROM are needed.");
    throw new ConvexError(SENDING_NOT_SET_UP);
  }
  const words = wording(purpose, code);
  const text = `${words.lead} ${code}\n\n${words.use} It expires in ${OTP_MINUTES} minutes.\n\nIf you did not ask for this, ignore this email. Never share this code with anyone.`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;color:#1d2b24;max-width:480px">
<p>${words.lead}</p>
<p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:16px 0">${code}</p>
<p>${words.use} It expires in ${OTP_MINUTES} minutes.</p>
<p style="color:#5b6b63;font-size:14px">If you did not ask for this, ignore this email. Never share this code with anyone.</p>
</div>`;
  let response: Response;
  try {
    response = await fetcher("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject: words.subject, text, html })
    });
  } catch (error) {
    console.error("Resend request failed", error);
    throw new ConvexError(SEND_FAILED_EMAIL);
  }
  if (!response.ok) {
    console.error(`Resend refused the email (${response.status}): ${await response.text().catch(() => "")}`);
    throw new ConvexError(SEND_FAILED_EMAIL);
  }
}

async function sendSms(to: string, code: string, purpose: OtpPurpose, env: Env, fetcher: Fetch) {
  const username = env.AFRICASTALKING_USERNAME;
  const apiKey = env.AFRICASTALKING_API_KEY;
  if (!username || !apiKey) {
    console.error("SMS codes are not set up: AFRICASTALKING_USERNAME and AFRICASTALKING_API_KEY are needed.");
    throw new ConvexError(SENDING_NOT_SET_UP);
  }
  const host = username === "sandbox" ? "api.sandbox.africastalking.com" : "api.africastalking.com";
  const body = new URLSearchParams({ username, to, message: wording(purpose, code).sms });
  if (env.AFRICASTALKING_SENDER_ID) body.set("from", env.AFRICASTALKING_SENDER_ID);
  let response: Response;
  try {
    response = await fetcher(`https://${host}/version1/messaging`, {
      method: "POST",
      headers: { apiKey, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });
  } catch (error) {
    console.error("Africa's Talking request failed", error);
    throw new ConvexError(SEND_FAILED_SMS);
  }
  const raw = await response.text().catch(() => "");
  // Africa's Talking answers 201 with a status per recipient: 100 processed, 101 sent, 102 queued.
  let recipients: SmsRecipient[] = [];
  try {
    recipients = JSON.parse(raw)?.SMSMessageData?.Recipients ?? [];
  } catch {
    recipients = [];
  }
  const accepted = recipients.some((r) => [100, 101, 102].includes(Number(r.statusCode)));
  if (!response.ok || !accepted) {
    console.error(`Africa's Talking refused the SMS to ${maskPhone(to)} (${response.status}): ${raw.split(to).join(maskPhone(to))}`);
    throw new ConvexError(SEND_FAILED_SMS);
  }
  // Accepted is not delivered: the network can still drop it. The message id ties this line to
  // the delivery report Africa's Talking posts later (convex/http.ts, /sms/delivery-report).
  for (const r of recipients) {
    console.log(`SMS code to ${maskPhone(to)}: ${r.status ?? "?"} (status ${r.statusCode ?? "?"}), id ${r.messageId ?? "?"}, cost ${r.cost ?? "?"}`);
  }
}

export const ESMS_SEND_URL = "https://sms.esmsafrica.io/v1/messages/send";

/**
 * One SMS through eSMS Africa (POST /v1/messages/send, Bearer key). eSMS works out the route
 * (MTN Uganda, Airtel Uganda, …) from the number, so there is nothing per network to set here.
 * The code is only worth delivering while it is valid, so the network may drop it after
 * OTP_MINUTES instead of delivering it late.
 */
async function sendSmsByEsms(to: string, code: string, purpose: OtpPurpose, env: Env, fetcher: Fetch) {
  const body: Record<string, unknown> = { to, text: wording(purpose, code).sms, validity_period: OTP_MINUTES };
  if (env.ESMS_SENDER_ID) body.sender_id = env.ESMS_SENDER_ID;
  let response: Response;
  try {
    response = await fetcher(ESMS_SEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.ESMS_API_KEY}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        // eSMS returns the first result for a repeated key, so a retried request cannot send twice.
        "Idempotency-Key": randomKey()
      },
      body: JSON.stringify(body)
    });
  } catch (error) {
    console.error("eSMS request failed", error);
    throw new ConvexError(SEND_FAILED_SMS);
  }
  const raw = await response.text().catch(() => "");
  let result: EsmsMessage = {};
  try {
    result = (JSON.parse(raw) as EsmsMessage) ?? {};
  } catch {
    result = {};
  }
  if (!response.ok || result.status === "failed") {
    // Neither the whole number nor the code goes into the logs.
    const shown = raw.split(to).join(maskPhone(to)).split(code).join("******");
    console.error(`eSMS refused the SMS to ${maskPhone(to)} (${response.status}): ${shown}`);
    // 401 bad key, 402 no balance, 403 sender not approved or key lacks the send scope: our set-up,
    // not the person's number, so they are told to contact customer care rather than to retype it.
    if ([401, 402, 403].includes(response.status)) throw new ConvexError(SENDING_NOT_SET_UP);
    throw new ConvexError(SEND_FAILED_SMS);
  }
  const cost = result.cost != null ? `${result.cost}${result.cost_currency ? ` ${result.cost_currency}` : ""}` : "?";
  console.log(`SMS code to ${maskPhone(to)} via eSMS: ${result.status ?? "?"}, id ${result.id ?? "?"}, cost ${cost}`);
}

type EsmsMessage = { id?: string; status?: string; cost?: number | string; cost_currency?: string };

function randomKey() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

type SmsRecipient = { statusCode?: number; status?: string; messageId?: string; cost?: string };

/** A phone number for the logs: enough to tell the network (+25677…, +25678…) without the whole number. */
export function maskPhone(phone: string) {
  return phone.length > 9 ? `${phone.slice(0, 6)}***${phone.slice(-3)}` : "***";
}
