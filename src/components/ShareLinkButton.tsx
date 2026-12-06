"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";
import { referralUrl, shareReferral } from "@/lib/referral";

/**
 * One Share button for a referral sign-up link: it opens the phone's share options (WhatsApp,
 * SMS, email…). Where a device has none, the link is copied and shown so it can be pasted.
 */
export function ShareLinkButton({ code, message, label }: { code: string; message: string; label?: string }) {
  const t = useT();
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  async function share() {
    const r = await shareReferral(code, message, t("share.title"));
    setResult(r === "shared" ? null : r);
  }
  return (
    <>
      <button type="button" className="button" onClick={() => void share()}>{label ?? t("share.button")}</button>
      {result === "copied" ? <p className="hint" role="status">{t("share.copied")}</p> : null}
      {result === "failed" ? (
        <p className="hint" role="status">{t("share.failed")} <code className="referral-url">{referralUrl(code)}</code></p>
      ) : null}
    </>
  );
}
