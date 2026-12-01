/**
 * The public address of Solar Switch. Every link people are given (the app download, links in
 * WhatsApp messages, certificate QR codes) uses it, whatever address the page itself was opened
 * on (older Android apps still load the original vercel.app address).
 */
export const PUBLIC_SITE = "https://www.solarswitchapp.com";

/** The current Android app, always the newest release. */
export const PUBLIC_APK = `${PUBLIC_SITE}/download/Solar-Switch-latest.apk`;
