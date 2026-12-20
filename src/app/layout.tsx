import type { Metadata, Viewport } from "next";
import { ConvexClientProvider } from "./ConvexClientProvider";
import { RegisterServiceWorker } from "./RegisterServiceWorker";
import { AppUpdateNotice } from "@/components/AppUpdateNotice";
import { ConsentBanner } from "@/components/ConsentBanner";
import { ScreenSecurity } from "@/components/ScreenSecurity";
import { CustomerCareButton } from "@/components/CustomerCareButton";
import { VisitorTracker } from "@/components/VisitorTracker";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Solar Switch | Solar Sales & System Design",
    template: "%s | Solar Switch"
  },
  description:
    "Solar customer assessment, system configuration, inventory and quotation management.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/switchuplogo.png", apple: "/icons/switchuplogo.png" },
  appleWebApp: { capable: true, title: "Solar Switch", statusBarStyle: "black-translucent" }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#10251f"
};

export default function RootLayout({
  children
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <RegisterServiceWorker />
        <ConvexClientProvider>
          <VisitorTracker />
          <ScreenSecurity />
          {children}
          {/* Bottom of the screen: the app update notice and the tracking consent card sit above
              the customer care button, so none covers another. */}
          <div className="bottom-dock">
            <AppUpdateNotice />
            <ConsentBanner />
            <CustomerCareButton />
          </div>
        </ConvexClientProvider>
      </body>
    </html>
  );
}
