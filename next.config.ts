import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  async redirects() {
    // The first release link. It now hands out the current APK rather than the old one.
    return [{ source: "/download/solar-switch.apk", destination: "/download/Solar-Switch-latest.apk", permanent: false }];
  },
  async headers() {
    return [
      {
        // A stale worker would keep serving old pages, so the browser must always re-check it.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" }
        ]
      },
      {
        // The Android app: phones recognise it as an app to install, saved under a friendly name.
        // No caching, so a phone never gets an older APK than app-version.json announces.
        source: "/download/Solar-Switch-latest.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="Solar-Switch.apk"' },
          { key: "Cache-Control", value: "no-cache, must-revalidate" }
        ]
      },
      {
        source: "/app-version.json",
        headers: [{ key: "Cache-Control", value: "no-cache, must-revalidate" }]
      }
    ];
  }
};

export default nextConfig;
