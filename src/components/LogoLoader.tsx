"use client";

import { useId } from "react";
import { useT } from "@/lib/i18n";

/**
 * The Solar Switch logo, animated like the opening video: the sun's rays shimmer, a warm glow
 * breathes behind it and a light sweeps across the house and bolt. Drawn, not a video, so it is a
 * few KB, shows at once (also offline) and loops for as long as the wait lasts.
 */
export function AnimatedLogo({ size }: { size: number }) {
  // Ids must be unique per loader on the page, since several can show at once.
  const id = useId().replace(/:/g, "");
  return (
    <svg className="logo-anim" viewBox="0 0 512 512" width={size} height={size} aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0" stopColor="#FFD300" stopOpacity=".55" />
          <stop offset=".6" stopColor="#FFB000" stopOpacity=".18" />
          <stop offset="1" stopColor="#FFB000" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".75" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}-house`}>
          <path d="M38 268L246 112c7-6 17-6 24 0l174 156v44h-42v126H70V312H38z" />
        </clipPath>
      </defs>
      <circle className="logo-anim-glow" cx="256" cy="230" r="250" fill={`url(#${id}-glow)`} />
      <g className="logo-anim-rays" fill="#FFD300">
        <ellipse cx="256" cy="52" rx="18" ry="44" />
        <ellipse cx="150" cy="70" rx="18" ry="44" transform="rotate(-32 150 70)" />
        <ellipse cx="78" cy="130" rx="18" ry="44" transform="rotate(-62 78 130)" />
        <ellipse cx="54" cy="220" rx="18" ry="44" transform="rotate(-82 54 220)" />
        <ellipse cx="362" cy="70" rx="18" ry="44" transform="rotate(32 362 70)" />
        <ellipse cx="434" cy="130" rx="18" ry="44" transform="rotate(62 434 130)" />
        <ellipse cx="458" cy="220" rx="18" ry="44" transform="rotate(82 458 220)" />
      </g>
      <circle cx="256" cy="256" r="170" fill="#FFB000" />
      <circle cx="256" cy="256" r="164" fill="#FFD300" />
      <path fill="#002D63" d="M38 268L246 112c7-6 17-6 24 0l174 156v44h-42v126H70V312H38z" />
      <path fill="#0050A0" d="M70 260l176-132 156 132v156H96V260z" />
      <path fill="#F58B00" d="M82 250L246 128l128 122h-42v106H96V250z" />
      <path fill="#FFD300" d="M250 186l-112 132h82l-72 144 184-176h-86z" />
      <g clipPath={`url(#${id}-house)`}>
        {/* The moving group carries the animation; the rect keeps its own slant. */}
        <g className="logo-anim-shine">
          <rect x="-160" y="80" width="140" height="440" fill={`url(#${id}-shine)`} transform="skewX(-18)" />
        </g>
      </g>
    </svg>
  );
}

/**
 * What people see while something loads.
 * - "page": the whole page or main content is loading. The logo is large and centred with the app
 *   name and tagline, as in the opening video, and the message below.
 * - "inline": one section or list is loading. A small logo beside the message, so the rest of the
 *   page stays usable.
 * It fades in only after a short delay (CSS), so quick loads do not flash it.
 */
export function LogoLoader({ message, variant = "page" }: { message?: string; variant?: "page" | "inline" }) {
  const t = useT();
  const text = message ?? t("common.loading");
  if (variant === "inline") {
    return (
      <div className="logo-loader logo-loader-inline" role="status" aria-live="polite">
        <AnimatedLogo size={40} />
        <span>{text}</span>
      </div>
    );
  }
  return (
    <div className="logo-loader logo-loader-page" role="status" aria-live="polite">
      <AnimatedLogo size={120} />
      <p className="logo-loader-name">Solar Switch App</p>
      <p className="logo-loader-tagline">Be Powered by the Sun of God</p>
      <p className="logo-loader-message">{text}</p>
    </div>
  );
}

/** A whole screen that is loading before any page frame exists (sign-in check, workspace). */
export function LoadingScreen({ message }: { message?: string }) {
  return (
    <main className="auth-shell">
      <LogoLoader message={message} />
    </main>
  );
}
