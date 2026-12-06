"use client";

import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useT } from "@/lib/i18n";
import { ShareLinkButton } from "./ShareLinkButton";

/**
 * For a customer who joined through a sign-up link: a Share button for that same link. Only staff
 * have referral codes, so everyone who joins through it belongs to the same member of staff
 * (convex/lib/referral.ts). Shows nothing for anyone else.
 */
export function ShareInvite() {
  const t = useT();
  const share = useQuery(api.referrals.customerShare, {});
  if (!share) return null;

  return (
    <section className="panel-form" aria-labelledby="share-h">
      <h2 id="share-h">{t("share.title")}</h2>
      <p className="muted">{t("share.intro")}</p>
      <ShareLinkButton code={share.code} message={t("share.message")} />
    </section>
  );
}
