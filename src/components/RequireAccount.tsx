"use client";

import { useConvexAuth, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { rememberContinue, signUpHref, takeContinue } from "@/lib/continueAfterSignIn";

/**
 * Pages only for people with an account (decided 2026-12-06: before signing in, only the shop is
 * open). Someone signed out is sent to create an account and comes back here afterwards.
 * While public sign-up is switched off (staff-only accounts), the page stays open to everyone,
 * as there would be no way to get an account.
 */
export function RequireAccount({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const status = useQuery(api.access.signUpStatus, {});
  const router = useRouter();
  const mustSignUp = !isLoading && !isAuthenticated && status?.publicSignUpOpen === true;

  useEffect(() => {
    if (!mustSignUp) return;
    const here = window.location.pathname + window.location.search;
    rememberContinue(here);
    router.replace(signUpHref(here));
  }, [mustSignUp, router]);

  // Arrived signed in: whatever was waiting to bring them here is done.
  useEffect(() => {
    if (isAuthenticated) takeContinue();
  }, [isAuthenticated]);

  if (isLoading || (!isAuthenticated && status === undefined) || mustSignUp) return null;
  return <>{children}</>;
}
