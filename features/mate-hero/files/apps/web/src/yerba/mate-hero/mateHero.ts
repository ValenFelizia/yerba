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

const PHRASES: readonly MateHeroPhrase[] = PHRASE_SOURCES.map(buildPhrase);

// Picking a project can open that project's own draft, which remounts the heading. The phrase only
// changes when no heading was on screen for a moment, so it stays put across that navigation.
const REMOUNT_GRACE_MS = 1_000;
let index = Math.floor(Math.random() * PHRASES.length);
let mounted = 0;
let lastSeenAt = 0;

function currentPhrase(): MateHeroPhrase {
  if (mounted === 0 && Date.now() - lastSeenAt > REMOUNT_GRACE_MS) {
    // Any phrase but the last one.
    index = (index + 1 + Math.floor(Math.random() * (PHRASES.length - 1))) % PHRASES.length;
    lastSeenAt = Date.now();
  }
  return PHRASES[index]!;
}

/** The heading's phrase: picked when it appears and kept while it stays on screen. */
export function useMateHeroPhrase(): MateHeroPhrase {
  const [phrase] = useState(currentPhrase);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Counts the headings on screen, which only mounting and unmounting tell.
  useEffect(() => {
    mounted += 1;
    return () => {
      mounted -= 1;
      lastSeenAt = Date.now();
    };
  }, []);
  return phrase;
}
