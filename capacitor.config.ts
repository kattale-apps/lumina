import type { CapacitorConfig } from "@capacitor/cli";

/**
 * The Android app is a shell around the hosted web app, so one release of the
 * website updates every phone and the offline code is the same everywhere.
 * `appId` identifies the app in Google Play and cannot change after the first
 * upload: confirm it before publishing.
 */
const config: CapacitorConfig = {
  appId: "com.solarswitch.app",
  appName: "Solar Switch",
  webDir: "capacitor-www",
  server: {
    url: process.env.CAPACITOR_SERVER_URL ?? "https://www.solarswitchapp.com/",
    cleartext: false,
    // Only the app's own address may load inside the shell.
    allowNavigation: []
  },
  // White behind the page while it loads, so phones in dark mode do not flash black.
  backgroundColor: "#ffffff",
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
    // Android 15+ draws apps under the status bar (time, signal, battery) and the navigation bar.
    // Leave room for them so they never cover the site's header or bottom buttons.
    adjustMarginsForEdgeToEdge: "auto"
  }
};

export default config;
