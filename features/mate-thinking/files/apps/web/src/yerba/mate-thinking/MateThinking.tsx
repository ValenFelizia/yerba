/* oxlint-disable t3code/no-untranslated-copy -- The copy is English only: T3 Code's catalogs do not cover it. */
import { useSyncExternalStore } from "react";
import { MateIcon } from "../Mate";

export const MATE_THINKING_PHRASES = [
  "Heating the water…",
  "Packing the gourd…",
  "Pouring slowly…",
  "Taking a sip…",
  "Passing the mate…",
  "Settling the yerba…",
] as const;

export const MATE_THINKING_PERIOD_MS = 4_000;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}

function currentBucket(): number {
  return Math.floor(Date.now() / MATE_THINKING_PERIOD_MS);
}

let bucket = currentBucket();
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
let listening = false;

function emit(): void {
  for (const listener of listeners) listener();
}

function stopTimer(): void {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
}

function startTimer(): void {
  stopTimer();
  if (listeners.size === 0 || prefersReducedMotion()) return;
  if (typeof document === "undefined" || document.visibilityState !== "visible") return;
  timer = setTimeout(() => {
    timer = null;
    bucket = currentBucket();
    emit();
    startTimer();
  }, MATE_THINKING_PERIOD_MS - (Date.now() % MATE_THINKING_PERIOD_MS));
}

function handleVisibilityChange(): void {
  if (document.visibilityState === "visible") {
    const next = currentBucket();
    if (next !== bucket) {
      bucket = next;
      emit();
    }
    startTimer();
  } else {
    stopTimer();
  }
}

function handleMotionChange(): void {
  bucket = currentBucket();
  emit();
  startTimer();
}

function subscribe(listener: () => void): () => void {
  const wasEmpty = listeners.size === 0;
  listeners.add(listener);
  if (!listening && typeof window !== "undefined" && typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window
      .matchMedia?.("(prefers-reduced-motion: reduce)")
      .addEventListener?.("change", handleMotionChange);
    listening = true;
  }
  if (wasEmpty) bucket = currentBucket();
  startTimer();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopTimer();
      if (listening && typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
        window
          .matchMedia?.("(prefers-reduced-motion: reduce)")
          .removeEventListener?.("change", handleMotionChange);
        listening = false;
      }
    }
  };
}

function snapshot(): number {
  return prefersReducedMotion() ? 0 : bucket;
}

/** The current ritual phrase, taken from the clock so a remounted row resumes in step. */
export function useMateThinkingPhrase(): string {
  const index = useSyncExternalStore(subscribe, snapshot, () => 0);
  return (
    MATE_THINKING_PHRASES[index % MATE_THINKING_PHRASES.length] ?? MATE_THINKING_PHRASES[0]
  );
}

/**
 * The rotating words alone, so only this component re-renders when the phrase changes.
 * Screen readers hear the word T3 Code used before, once, and never the rotation.
 */
export function MateThinkingPhrase() {
  const phrase = useMateThinkingPhrase();
  return (
    <>
      <span aria-hidden="true">{phrase}</span>
      <span className="sr-only">Thinking</span>
    </>
  );
}

/** The mate in place of the brain icon, at the icon's size and the row's height. */
export function MateThinkingIcon() {
  return <MateIcon className="size-4 shrink-0" steamStrokeWidth={6} steamOpacity={1} />;
}
