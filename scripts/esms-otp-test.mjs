#!/usr/bin/env node
/**
 * Live check of the eSMS Africa key used for sign-up and reset codes.
 *
 *   ESMS_API_KEY=esms_live_… node scripts/esms-otp-test.mjs                 # balance only, sends nothing
 *   ESMS_API_KEY=esms_live_… node scripts/esms-otp-test.mjs 0772123456      # also sends one test code (MTN)
 *   ESMS_API_KEY=esms_live_… node scripts/esms-otp-test.mjs 0701234567      # … or Airtel
 *   ESMS_SENDER_ID=SolarSwitch …                                             # optional approved sender name
 *
 * The key is read from the environment only: never paste it into this file or commit it.
 */
const BASE = "https://sms.esmsafrica.io/v1";
const key = process.env.ESMS_API_KEY;
if (!key) {
  console.error("Set ESMS_API_KEY first.");
  process.exit(1);
}
const headers = { Authorization: `Bearer ${key}`, Accept: "application/json", "Content-Type": "application/json" };

async function call(method, path, body) {
  const response = await fetch(`${BASE}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: response.status, json };
}

const balance = await call("GET", "/balance");
console.log(`Balance (HTTP ${balance.status}):`, balance.json);
if (balance.status === 401) {
  console.error("The key was refused. Check it, or generate a new one under Developers → API Keys.");
  process.exit(1);
}

const typed = process.argv[2];
if (!typed) process.exit(0);
const match = /^(?:\+?256|0)?(7\d{8})$/.exec(typed.replace(/[\s().-]/g, ""));
if (!match) {
  console.error("Give a Ugandan mobile number, e.g. 0772123456 or +256701234567.");
  process.exit(1);
}
const to = `+256${match[1]}`;
const network = /^7[678]/.test(match[1]) ? "MTN" : /^7[045]/.test(match[1]) ? "Airtel" : "other network";
const code = String(Math.floor(Math.random() * 1_000_000)).padStart(6, "0");
const body = { to, text: `Your Solar Switch code is ${code}. It expires in 10 minutes. Do not share it with anyone.`, validity_period: 10 };
if (process.env.ESMS_SENDER_ID) body.sender_id = process.env.ESMS_SENDER_ID;

const sent = await call("POST", "/messages/send", body);
console.log(`Send to ${to} (${network}), HTTP ${sent.status}:`, sent.json);
if (sent.status === 402) console.error("No balance: top up the eSMS account, then run this again.");
if (sent.status === 403) console.error("Refused: the sender name may not be approved yet, or the key lacks the send scope.");
if (sent.status >= 200 && sent.status < 300) {
  console.log(`Expected code on the phone: ${code}`);
  const id = sent.json?.id;
  if (id) {
    await new Promise((r) => setTimeout(r, 15000));
    const status = await call("GET", `/messages/${id}`);
    console.log(`Status after 15 s (HTTP ${status.status}):`, status.json?.status ?? status.json);
  }
}
