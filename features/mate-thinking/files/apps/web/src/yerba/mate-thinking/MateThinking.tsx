/* oxlint-disable t3code/no-untranslated-copy -- The copy is English only: T3 Code's catalogs do not cover it. */
import { secondTick } from "@t3tools/client-runtime/clock";
import { useSyncExternalStore } from "react";

import { useMediaQuery } from "~/hooks/useMediaQuery";
import { MateIcon } from "../Mate";

const PHRASES = [
  "Packing the gourd…",
  "Heating the water…",
  "Settling the yerba…",
  "Pouring slowly…",
  "Taking a sip…",
  "Passing the mate…",
] as const;

const PERIOD_MS = 4_000;

// Read from the clock, so a remounted row and the shimmer's copy of it stay in step.
const phraseNow = () => PHRASES[Math.floor(secondTick.getSnapshot() / PERIOD_MS) % PHRASES.length];
const firstPhrase = () => PHRASES[0];
const never = () => () => {};

/**
 * The rotating words alone, so only this component re-renders when the phrase changes.
 * Screen readers hear the word T3 Code used before, once, and never the rotation.
 */
export function MateThinkingPhrase() {
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  const phrase = useSyncExternalStore(
    still ? never : secondTick.subscribe,
    still ? firstPhrase : phraseNow,
    firstPhrase,
  );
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
