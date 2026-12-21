"use client";

/**
 * Where Pesapal sends the customer after paying:
 * /pay/return?OrderTrackingId=…&OrderMerchantReference=…&OrderNotificationType=CALLBACKURL
 * It checks the payment with Pesapal (through the server) and goes on to the plan's own page.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAction } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { CustomerShell } from "@/components/CustomerShell";
import { LogoLoader } from "@/components/LogoLoader";
import { useT } from "@/lib/i18n";

function Return() {
  const t = useT();
  const router = useRouter();
  const returnTo = useAction(api.pesapalCheckout.returnTo);
  const [unknown, setUnknown] = useState(false);

  useEffect(() => {
    // Loaded inside the payment sheet's frame: take the whole window instead.
    if (window.top && window.top !== window.self) {
      try {
        window.top.location.href = window.location.href;
        return;
      } catch {
        // Not allowed: carry on inside the frame.
      }
    }
    const trackingId = new URLSearchParams(window.location.search).get("OrderTrackingId") ?? "";
    let stop = false;
    returnTo({ trackingId })
      .then((link) => {
        if (stop) return;
        if (link && "wallet" in link) router.replace("/wallet");
        else if (link) router.replace(`/pay/${link.planId}?k=${encodeURIComponent(link.key)}`);
        else setUnknown(true);
      })
      .catch(() => !stop && setUnknown(true));
    return () => {
      stop = true;
    };
  }, [returnTo, router]);

  if (!unknown) return <LogoLoader message={t("pay.returnChecking")} />;
  return (
    <section className="workspace-section pay-page">
      <p className="auth-message" role="alert">{t("pay.returnUnknown")}</p>
      <Link className="button button-secondary" href="/shop">{t("pay.backToShop")}</Link>
    </section>
  );
}

export default function PayReturnPage() {
  return (
    <CustomerShell>
      <Return />
    </CustomerShell>
  );
}
