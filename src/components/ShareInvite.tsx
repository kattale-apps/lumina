"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useT } from "@/lib/i18n";
import { ShareLinkButtons } from "./ShareLinkButtons";

/**
 * For a customer who joined through a sign-up link: send their copy of it by WhatsApp or email.
 * People who join through it are credited to the same member of staff (convex/lib/referral.ts).
 * Shows nothing for anyone else.
 */
export function ShareInvite() {
  const t = useT();
  const share = useQuery(api.referrals.customerShare, {});
  const make = useMutation(api.referrals.customerShareLink);
  const [code, setCode] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!share) return null;
  const current = code ?? share.code;

  async function prepare() {
    setBusy(true);
    try {
      setCode((await make({})).code);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel-form" aria-labelledby="share-h">
      <h2 id="share-h">{t("share.title")}</h2>
      {share.canShare && !failed ? (
        <>
          <p className="muted">{t("share.intro", { name: share.referrerName })}</p>
          {current ? (
            <ShareLinkButtons code={current} message={t("share.message")} />
          ) : (
            <button type="button" className="button" disabled={busy} onClick={() => void prepare()}>
              {busy ? t("common.pleaseWait") : t("share.title")}
            </button>
          )}
        </>
      ) : (
        <p className="muted">{t("share.inactive")}</p>
      )}
      {share.joinedThroughYou > 0 ? <p className="record-meta">{t("share.joined", { count: share.joinedThroughYou })}</p> : null}
    </section>
  );
}
