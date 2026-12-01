"use client";

import { useEffect, useRef, useState } from "react";
import { PUBLIC_APK, PUBLIC_SITE } from "@/lib/site";

const DISMISS_KEY = "solar-switch-update-dismissed";

type Latest = { versionCode?: number; versionName?: string; apkUrl?: string };
type Listener = { remove(): Promise<void> };
type AppUpdatePlugin = {
  getInfo(): Promise<{ versionCode: number; versionName: string }>;
  install(options: { url: string }): Promise<void>;
  openInBrowser(options: { url: string }): Promise<void>;
  addListener(event: "progress", handler: (data: { percent: number }) => void): Promise<Listener>;
};
type CapacitorGlobal = { isNativePlatform?: () => boolean; isPluginAvailable?: (name: string) => boolean };

/** The APK to install: the published one if it is on this site, else the usual download address. */
function apkUrl(published?: string) {
  const site = window.location.origin;
  return published?.startsWith(`${site}/`) ? published : `${site}/download/Solar-Switch-latest.apk`;
}

function capacitor() {
  return (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
}

/**
 * Apps from version code 3 on carry the "AppUpdate" plugin. The plugin object is a Capacitor proxy
 * that answers every property, including `then`, so it is never returned from an async function.
 */
let plugin: AppUpdatePlugin | null = null;
async function withPlugin<T>(call: (p: AppUpdatePlugin) => Promise<T>): Promise<T> {
  if (!plugin) {
    const { registerPlugin } = await import("@capacitor/core");
    plugin = registerPlugin<AppUpdatePlugin>("AppUpdate");
  }
  return call(plugin);
}

/**
 * The Android app is older than the newest APK on the website: offer to install the new one.
 * Shown only inside the app, and only when the installed version really is older.
 */
export function AppUpdateNotice() {
  const [update, setUpdate] = useState<{ name: string; url: string; code: number } | null>(null);
  const [status, setStatus] = useState<"idle" | "downloading" | "installing" | "failed">("idle");
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState("");
  const hasPlugin = useRef(false);

  useEffect(() => {
    const cap = capacitor();
    if (!cap?.isNativePlatform?.()) return;
    hasPlugin.current = Boolean(cap.isPluginAvailable?.("AppUpdate"));
    let cancelled = false;

    (async () => {
      const res = await fetch("/app-version.json", { cache: "no-store" });
      if (!res.ok) return;
      const latest = (await res.json()) as Latest;
      if (!latest.versionCode) return;
      // Apps without the plugin are version 2 or older, so any published version is newer.
      const installed = hasPlugin.current
        ? (await withPlugin((p) => p.getInfo())).versionCode
        : 0;
      if (cancelled || installed >= latest.versionCode) return;
      try {
        if (sessionStorage.getItem(DISMISS_KEY) === String(latest.versionCode)) return;
      } catch { /* storage unavailable: show the notice */ }
      setUpdate({
        name: latest.versionName ?? String(latest.versionCode),
        url: apkUrl(latest.apkUrl),
        code: latest.versionCode
      });
    })().catch(() => undefined);

    return () => { cancelled = true; };
  }, []);

  if (!update) return null;

  const openInBrowser = () => {
    if (window.location.origin === PUBLIC_SITE && hasPlugin.current) {
      void withPlugin((p) => p.openInBrowser({ url: PUBLIC_APK })).catch(() => undefined);
    } else {
      // Apps that load the original vercel.app address keep that address inside the app, but
      // hand any other address to the phone's browser: so solarswitchapp.com opens in the browser,
      // which downloads the APK from there.
      window.location.href = PUBLIC_APK;
    }
  };

  const install = async () => {
    if (!hasPlugin.current) return openInBrowser();
    setStatus("downloading");
    setPercent(0);
    setError("");
    let listener: Listener | undefined;
    try {
      listener = await withPlugin((p) => p.addListener("progress", ({ percent }) => setPercent(percent)));
      await withPlugin((p) => p.install({ url: update.url }));
      setStatus("installing");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The download did not finish.");
      setStatus("failed");
    } finally {
      void listener?.remove();
    }
  };

  const later = () => {
    try { sessionStorage.setItem(DISMISS_KEY, String(update.code)); } catch { /* ignore */ }
    setUpdate(null);
  };

  let message = `Version ${update.name} is ready with the latest features and app logo.`;
  if (status === "downloading") message = `Downloading the update… ${percent}%`;
  if (status === "installing") message = "Tap Update on the Android screen. If Android asks, allow Solar Switch to install apps, then go back. If Google Play Protect says \"App scan recommended\", tap Scan app, then Install: it is shown for apps not from the Play Store.";
  if (status === "failed") message = `${error} You can download it in your browser instead.`;

  return (
    <aside className="app-update-notice" role="status" aria-live="polite">
      <div>
        <strong>Update available</strong>
        <span>{message}</span>
      </div>
      <div className="app-update-actions">
        {status === "failed" ? (
          <button type="button" className="button button-small" onClick={openInBrowser}>Open in browser</button>
        ) : (
          <button
            type="button"
            className="button button-small"
            disabled={status === "downloading"}
            onClick={() => void install()}
          >{status === "installing" ? "Install again" : status === "downloading" ? "Downloading…" : "Update app"}</button>
        )}
        {status === "idle" ? (
          <button type="button" className="button button-small button-secondary" onClick={later}>Later</button>
        ) : null}
      </div>
    </aside>
  );
}
