"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

/** Goes to the page the person came from, or to `fallback` when there is nothing to go back to. */
export function useGoBack(fallback: string) {
  const router = useRouter();
  return () => {
    if (typeof window !== "undefined" && window.history.length > 1) router.back();
    else router.push(fallback);
  };
}

/**
 * "Question 2 of 4" above the one question on screen, with a Home button. With `titles` and
 * `onJump`, every question is a numbered step that can be tapped to go straight to it.
 */
export function StepProgress({
  step,
  total,
  label,
  titles,
  onJump,
  jumpLabel,
  homeLabel
}: {
  step: number;
  total: number;
  label: string;
  /** Short name of each question, in order. */
  titles?: string[];
  onJump?: (step: number) => void;
  /** Spoken name of a step button, e.g. "Go to question 2: Electricity". */
  jumpLabel?: (step: number, title: string) => string;
  homeLabel?: string;
}) {
  return (
    <div className="step-progress">
      <div className="step-progress-top">
        <p className="step-progress-label" aria-live="polite">{label}</p>
        {homeLabel ? (
          <Link className="step-home" href="/"><span aria-hidden="true">🏠</span> {homeLabel}</Link>
        ) : null}
      </div>
      {titles && onJump ? (
        <ol className="step-jump">
          {titles.map((title, i) => {
            const n = i + 1;
            const state = n === step ? " step-jump-current" : n < step ? " step-jump-done" : "";
            return (
              <li key={n}>
                <button
                  type="button"
                  className={`step-jump-button${state}`}
                  aria-current={n === step ? "step" : undefined}
                  aria-label={jumpLabel ? jumpLabel(n, title) : title}
                  onClick={() => onJump(n)}
                >
                  <span className="step-jump-num" aria-hidden="true">{n}</span>
                  <span className="step-jump-title" aria-hidden="true">{title}</span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="step-progress-bar" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={step} aria-label={label}>
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className={i < step ? "step-progress-dot step-progress-done" : "step-progress-dot"} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Back / Next under the question. The Next button glows when the question on screen is answered,
 * so people who are unsure what to do are drawn to it.
 */
export function StepButtons({
  onBack,
  backLabel,
  nextLabel,
  busy,
  glowNext,
  children
}: {
  onBack?: () => void;
  backLabel: string;
  nextLabel: string;
  busy?: boolean;
  glowNext?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="step-buttons">
      {onBack ? (
        <button type="button" className="button button-secondary" onClick={onBack} disabled={busy}>
          ← {backLabel}
        </button>
      ) : <span />}
      {children}
      <button type="submit" className={`button step-next${glowNext ? " guide-glow" : ""}`} disabled={busy}>
        {nextLabel} →
      </button>
    </div>
  );
}
