import { useEffect, useState } from "react";

export interface MateHeroPhrase {
  /** Heading text before the project name, in the inline layout. */
  readonly before: string;
  /** Heading text after the project name, in the inline layout. Its leading space stays. */
  readonly after: string;
  /** Heading without the project name, for the stacked layout. */
  readonly short: string;
  /** Heading for a draft without a project. */
  readonly plain: string;
}

interface PhraseSource {
  readonly project: string;
  readonly short: string;
  readonly plain?: string;
}

const PHRASE_SOURCES: readonly PhraseSource[] = [
  {
    // T3 Code's own heading.
    project: "What should we build in {project}?",
    short: "What should we build?",
    plain: "What should we work on?",
  },
  {
    project: "Water's ready. What are we building in {project}?",
    short: "Water's ready. What are we building?",
  },
  {
    project: "The gourd's warm. What are we making in {project}?",
    short: "The gourd's warm. What are we making?",
  },
  {
    project: "Steam's rising. What's on the list for {project}?",
    short: "Steam's rising. What's on the list?",
  },
  {
    project: "Fresh yerba. What are we working on in {project}?",
    short: "Fresh yerba. What are we working on?",
  },
  {
    project: "The kettle's on. What should {project} get today?",
    short: "The kettle's on. What should we build today?",
    plain: "The kettle's on. What should we work on today?",
  },
];

function buildPhrase(source: PhraseSource): MateHeroPhrase {
  const [before = "", after = ""] = source.project.split("{project}");
  return {
    before: before.trim(),
    after: after.trimEnd(),
    short: source.short,
    plain: source.plain ?? source.short,
  };
}

export const MATE_HERO_PHRASES: readonly MateHeroPhrase[] = PHRASE_SOURCES.map(buildPhrase);

// Picking a project from an empty draft opens that project's draft, which remounts the view.
// Carry the phrase across that one navigation so it stays put while picking a project.
let carried: { readonly phrase: MateHeroPhrase; readonly until: number } | null = null;
let lastIndex = -1;

export function carryMateHeroPhrase(phrase: MateHeroPhrase): void {
  carried = { phrase, until: Date.now() + 5_000 };
}

export function forgetCarriedMateHeroPhrase(phrase: MateHeroPhrase): void {
  if (carried?.phrase === phrase) carried = null;
}

function pickPhrase(): MateHeroPhrase {
  const offset = Math.floor(Math.random() * (MATE_HERO_PHRASES.length - 1)) + 1;
  const index =
    lastIndex < 0
      ? Math.floor(Math.random() * MATE_HERO_PHRASES.length)
      : (lastIndex + offset) % MATE_HERO_PHRASES.length;
  lastIndex = index;
  return MATE_HERO_PHRASES[index]!;
}

/** One phrase for the draft: picked when its view mounts and kept across re-renders. */
export function useMateHeroPhrase(): MateHeroPhrase {
  const [phrase] = useState<MateHeroPhrase>(() => {
    if (carried !== null && carried.until >= Date.now()) {
      lastIndex = MATE_HERO_PHRASES.indexOf(carried.phrase);
      return carried.phrase;
    }
    return pickPhrase();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Releases the one-shot carried phrase once the hero that uses it has mounted.
  useEffect(() => {
    forgetCarriedMateHeroPhrase(phrase);
  }, [phrase]);
  return phrase;
}
