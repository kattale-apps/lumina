import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  async redirects() {
    // The first release link. It now hands out the current APK rather than the old one.
    return [
      { source: "/download/solar-switch.apk", destination: "/download/Solar-Switch-latest.apk", permanent: false },
      // Browsers on the original vercel.app address go to www.solarswitchapp.com. Android apps up
      // to v1.2 load the vercel.app address inside the app, and a redirect to another address
      // would push them out to the browser; their WebView ("; wv)" in its user agent, plus the
      // app's package in X-Requested-With) and their updater (Dalvik) keep being served here.
      {
        source: "/:path*",
        has: [{ type: "host", value: "lumina-xi-ochre-15.vercel.app" }],
        missing: [
          { type: "header", key: "user-agent", value: ".*(; wv\\)|Dalvik).*" },
          { type: "header", key: "x-requested-with", value: "com\\.solarswitch\\.app" }
        ],
        destination: "https://www.solarswitchapp.com/:path*",
        permanent: false
      }
    ];
  },
  async headers() {
    return [
      {
        // Basic protection on every page: HTTPS only, no MIME sniffing, no framing by other sites,
        // and only the site's address (not the full page address) is passed on to other sites.
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=63072000" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }
        ]
      },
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
