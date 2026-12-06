"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";
import { emailShareUrl, referralUrl, whatsappShareUrl } from "@/lib/referral";

/**
 * Sends a referral sign-up link by WhatsApp or email; staff can also copy it
 * (for SMS or a printed note).
 */
export function ShareLinkButtons({ code, message, allowCopy = false }: { code: string; message: string; allowCopy?: boolean }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(referralUrl(code));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="share-buttons">
      <a className="button whatsapp-button" href={whatsappShareUrl(code, message)} target="_blank" rel="noreferrer">{t("share.whatsapp")}</a>
      <a className="button button-secondary" href={emailShareUrl(code, t("share.emailSubject"), message)}>{t("share.email")}</a>
      {allowCopy ? (
        <button type="button" className="button button-secondary" onClick={() => void copy()}>{copied ? t("share.copied") : t("share.copy")}</button>
      ) : null}
    </div>
  );
}
