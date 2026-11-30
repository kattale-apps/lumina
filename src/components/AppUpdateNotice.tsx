"use client";

import { useEffect, useState } from "react";

const INSTALL_PAGE = "https://lumina-xi-ochre-15.vercel.app/?installApp=1#android-app";

export function AppUpdateNotice() {
  const [update, setUpdate] = useState<{ name: string; url: string } | null>(null);

  useEffect(() => {
    const cap = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    if (!cap?.isNativePlatform?.()) return;

    const code = (globalThis as { SOLAR_SWITCH_APP_VERSION_CODE?: number }).SOLAR_SWITCH_APP_VERSION_CODE;
    if (!code) {
      void fetch("/app-version.json", { cache: "no-store" })
        .then((res) => res.ok ? res.json() : null)
        .then((latest: { versionName?: string; apkUrl?: string } | null) => {
          if (latest) setUpdate({ name: latest.versionName ?? "latest", url: latest.apkUrl ?? INSTALL_PAGE });
        })
        .catch(() => undefined);
      return;
    }

    void fetch("/app-version.json", { cache: "no-store" })
      .then((res) => res.ok ? res.json() : null)
      .then((latest: { versionCode?: number; versionName?: string; apkUrl?: string } | null) => {
        if (latest?.versionCode && code < latest.versionCode) {
          setUpdate({ name: latest.versionName ?? String(latest.versionCode), url: latest.apkUrl ?? INSTALL_PAGE });
        }
      })
      .catch(() => undefined);
  }, []);

  if (!update) return null;

  return (
    <aside className="app-update-notice" role="alert" aria-live="polite">
      <div>
        <strong>Update available</strong>
        <span>Version {update.name} includes the latest features and app logo.</span>
      </div>
      <button
        type="button"
        className="button button-small"
        onClick={() => {
          try {
            const external = window.open(INSTALL_PAGE, "_blank", "noopener,noreferrer");
            if (!external) window.location.assign(INSTALL_PAGE);
          } catch {
            window.location.assign(INSTALL_PAGE);
          }
        }}
      >Update app</button>
    </aside>
  );
}
