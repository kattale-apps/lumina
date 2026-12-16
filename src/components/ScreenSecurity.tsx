"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

type ScreenSecurityPlugin = { setSecure(options: { secure: boolean }): Promise<void> };
type CapacitorGlobal = { isNativePlatform?: () => boolean; isPluginAvailable?: (name: string) => boolean };

/**
 * The plugin object is a Capacitor proxy that answers every property, including `then`, so it is
 * kept here and never returned from an async function.
 */
let plugin: ScreenSecurityPlugin | null = null;

/**
 * Data loss prevention in the Android app: staff screens (everything under /dashboard) block
 * screenshots and screen recording; customer screens do not. Apps from version 1.8 (code 9) carry
 * the "ScreenSecurity" plugin; older apps and browsers are left as they are.
 */
export function ScreenSecurity() {
  const path = usePathname();
  useEffect(() => {
    const cap = (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
    if (!cap?.isNativePlatform?.() || !cap.isPluginAvailable?.("ScreenSecurity")) return;
    const secure = Boolean(path?.startsWith("/dashboard"));
    void (async () => {
      if (!plugin) {
        const { registerPlugin } = await import("@capacitor/core");
        plugin = registerPlugin<ScreenSecurityPlugin>("ScreenSecurity");
      }
      await plugin.setSecure({ secure }).catch(() => undefined);
    })();
  }, [path]);
  return null;
}
