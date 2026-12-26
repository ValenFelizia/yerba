import type { PanelState, Row, Section, Status, TrayHost, UpdateRun, UpdateState } from "./host";

/**
 * Stand-in host for development and screenshots. The built page
 * uses the Tauri host instead. Pick a scenario with `?scenario=` and `?update=` in the URL, push
 * new states with `window.__yerbaMock.emit(state)` and `emitUpdate(state)`, and read the recorded clicks from
 * `window.__yerbaMock.calls`. Every name below is invented.
 */

export type MockCall =
  | { readonly type: "open-thread"; readonly row: Row }
  | { readonly type: "open-app" }
  | { readonly type: "update" }
  | { readonly type: "dismiss-update" }
  | { readonly type: "hide" };

export interface MockHost extends TrayHost {
  /** Every call the panel made, oldest first. */
  readonly calls: readonly MockCall[];
  /** The state the panel is showing: the scenario's, or the last one emitted. */
  readonly state: PanelState;
  /** Pushes a state to the panel, exactly like the Rust side will. */
  emit(state: PanelState): void;
  emitUpdate(state: UpdateState): void;
}

declare global {
  interface Window {
    __yerbaMock?: MockHost;
  }
}

interface Seed {
  readonly title: string;
  readonly project: string;
  readonly status: Status;
  readonly section: Section;
  /** Only for "recent" rows: minutes before the mock was created. */
  readonly minutesAgo?: number;
}

const ENVIRONMENT = "mock-local";

const LIVE: readonly Seed[] = [
  { title: "Add CSV export to the reports page", project: "harbor-cli", status: "approval", section: "attention" },
  { title: "Pick a name for the new workspace", project: "kettle-web", status: "input", section: "attention" },
  { title: "Write the migration guide for plugins", project: "lantern-api", status: "done", section: "done" },
  { title: "Refactor the billing webhook retries", project: "meadow-notes", status: "working", section: "working" },
  { title: "Speed up the image upload queue", project: "oriole-desktop", status: "working", section: "working" },
  { title: "Fix the flaky login redirect", project: "lantern-api", status: "done", section: "recent", minutesAgo: 3 },
  { title: "Update the onboarding checklist", project: "kettle-web", status: "done", section: "recent", minutesAgo: 17 },
];

const THIRTY: readonly Seed[] = [
  // Needs attention (8): every attention status shows up.
  { title: "Approve the release notes for version 2.4", project: "harbor-cli", status: "approval", section: "attention" },
  { title: "Allow the new usage analytics endpoint", project: "lantern-api", status: "approval", section: "attention" },
  { title: "Choose between SQLite and Postgres for local dev", project: "meadow-notes", status: "input", section: "attention" },
  { title: "Which colour should the empty state use?", project: "kettle-web", status: "input", section: "attention" },
  { title: "Rotate the staging API key before the demo", project: "lantern-api", status: "action", section: "attention" },
  { title: "Review the onboarding copy before Friday", project: "oriole-desktop", status: "request", section: "attention" },
  { title: "Nightly build of the desktop app failed", project: "oriole-desktop", status: "failed", section: "attention" },
  { title: "Usage limit reached on the design workspace", project: "papermill", status: "limited", section: "attention" },
  // Done (5).
  { title: "Add keyboard shortcuts to the command palette", project: "harbor-cli", status: "done", section: "done" },
  { title: "Write tests for the date picker", project: "kettle-web", status: "done", section: "done" },
  { title: "Polish the spacing in the settings dialog", project: "oriole-desktop", status: "done", section: "done" },
  { title: "Summarize the support thread about exports", project: "meadow-notes", status: "woke", section: "done" },
  { title: "Move the changelog to its own page", project: "lantern-api", status: "done", section: "done" },
  // Working (8).
  { title: "Draft a migration plan for the search index", project: "lantern-api", status: "working", section: "working" },
  { title: "Implement offline sync for draft notes", project: "meadow-notes", status: "working", section: "working" },
  { title: "Tidy the icon set in the toolbar", project: "kettle-web", status: "working", section: "working" },
  { title: "Add pagination to the audit log", project: "harbor-cli", status: "working", section: "working" },
  { title: "Rewrite the setup guide introduction", project: "papermill", status: "working", section: "working" },
  {
    title: "Investigate why the nightly export sometimes drops the last row of the summary table",
    project: "meadow-notes",
    status: "working",
    section: "working",
  },
  { title: "Split the invoice PDF template into sections", project: "meadow-notes", status: "working", section: "working" },
  { title: "Rename the sample fixtures to match the new schema", project: "harbor-cli", status: "working", section: "working" },
  // Recently finished (9).
  { title: "Fix the flaky login redirect", project: "lantern-api", status: "done", section: "recent", minutesAgo: 2 },
  { title: "Update the onboarding checklist", project: "kettle-web", status: "done", section: "recent", minutesAgo: 11 },
  { title: "Rename the export button in the toolbar", project: "harbor-cli", status: "done", section: "recent", minutesAgo: 26 },
  { title: "Bump the desktop app's packaging scripts", project: "oriole-desktop", status: "done", section: "recent", minutesAgo: 48 },
  { title: "Explain the retry logic in a comment block", project: "meadow-notes", status: "done", section: "recent", minutesAgo: 75 },
  { title: "Tighten the wording of the invite email", project: "papermill", status: "done", section: "recent", minutesAgo: 140 },
  { title: "Drop the unused colour tokens from the theme", project: "kettle-web", status: "done", section: "recent", minutesAgo: 310 },
  { title: "Add a note about backups to the README", project: "lantern-api", status: "done", section: "recent", minutesAgo: 1560 },
  { title: "Prepare the workshop demo script", project: "papermill", status: "done", section: "recent", minutesAgo: 4380 },
];

function buildRows(seeds: readonly Seed[], nowMs: number): Row[] {
  return seeds.map((seed, index) => ({
    id: `mock-${index + 1}`,
    environmentId: ENVIRONMENT,
    title: seed.title,
    project: seed.project,
    status: seed.status,
    section: seed.section,
    finishedAt:
      seed.minutesAgo === undefined ? null : new Date(nowMs - seed.minutesAgo * 60_000).toISOString(),
  }));
}

function countsFor(rows: readonly Row[]): { attention: number; done: number; working: number } {
  return {
    attention: rows.filter((row) => row.section === "attention").length,
    done: rows.filter((row) => row.section === "done").length,
    working: rows.filter((row) => row.section === "working").length,
  };
}

function liveState(seeds: readonly Seed[], nowMs: number): PanelState {
  const rows = buildRows(seeds, nowMs);
  return { kind: "live", rows, counts: countsFor(rows) };
}

/** Scenario names accepted by `?scenario=`. Unknown names fall back to "live". */
export function stateForScenario(scenario: string | null, nowMs: number): PanelState {
  switch ((scenario ?? "live").toLowerCase()) {
    case "live":
      return liveState(LIVE, nowMs);
    case "thirty":
      return liveState(THIRTY, nowMs);
    case "empty":
      return { kind: "live", rows: [], counts: { attention: 0, done: 0, working: 0 } };
    case "closed":
      return { kind: "closed" };
    case "connecting":
      return { kind: "connecting" };
    case "no-cli":
      return { kind: "error", reason: "no-cli" };
    case "rejected":
      return { kind: "error", reason: "rejected" };
    case "protocol":
      return { kind: "error", reason: "protocol" };
    default:
      return liveState(LIVE, nowMs);
  }
}

const UP_TO_DATE: UpdateState = {
  installed: "0.1.17",
  built: "0.1.17",
  mismatch: false,
  canUpdate: true,
  run: { kind: "idle" },
};
const MISMATCH: UpdateState = { ...UP_TO_DATE, installed: "0.1.18", mismatch: true };
const DONE: Extract<UpdateRun, { kind: "done" }> = {
  kind: "done",
  version: "0.1.18",
  features: ["compact-status", "mate-hero", "mate-thinking", "open-in-repo", "spaces-bar"],
  skipped: [],
  needsReselect: false,
  output: "C:\\Users\\someone\\.t3\\yerba\\current",
};

/** Names accepted by `?update=`. Unknown names mean that there is nothing to tell. */
export function updateForScenario(scenario: string | null): UpdateState {
  const rebuilt = { ...MISMATCH, built: "0.1.18", mismatch: false };
  switch (scenario?.toLowerCase()) {
    case "mismatch":
      return MISMATCH;
    case "unbuilt":
      return { ...MISMATCH, built: null };
    case "running":
      return { ...MISMATCH, run: { kind: "running", step: "Verifying" } };
    case "done":
      return { ...rebuilt, run: DONE };
    case "skipped":
      return {
        ...rebuilt,
        run: {
          ...DONE,
          skipped: [
            { name: "scoped-new-thread", reason: "its tests or types failed" },
            {
              name: "home-heatmap",
              reason: "the patch conflicts: error: apps/web/src/components/Home.tsx: patch does not apply",
            },
          ],
        },
      };
    case "reselect":
      return { ...rebuilt, run: { ...DONE, needsReselect: true } };
    case "failed":
      return { ...MISMATCH, run: { kind: "failed", message: "Installing dependencies failed." } };
    case "no-repo":
      return { ...MISMATCH, canUpdate: false };
    default:
      return UP_TO_DATE;
  }
}

export function createMockHost(scenario: string | null, updateScenario: string | null): MockHost {
  let state = stateForScenario(scenario, Date.now());
  let update = updateForScenario(updateScenario);
  const updateListeners = new Set<(state: UpdateState) => void>();
  const emitUpdate = (next: UpdateState): void => {
    update = next;
    for (const listener of updateListeners) listener(update);
  };
  const listeners = new Set<(state: PanelState) => void>();
  const calls: MockCall[] = [];

  return {
    calls,
    get state() {
      return state;
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(state);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(next) {
      state = next;
      for (const listener of listeners) listener(state);
    },
    subscribeUpdate(listener) {
      updateListeners.add(listener);
      listener(update);
      return () => {
        updateListeners.delete(listener);
      };
    },
    emitUpdate,
    openThread(row) {
      calls.push({ type: "open-thread", row });
    },
    openApp() {
      calls.push({ type: "open-app" });
    },
    update() {
      calls.push({ type: "update" });
      emitUpdate({ ...update, run: { kind: "running", step: "Pulling changes…" } });
    },
    dismissUpdate() {
      calls.push({ type: "dismiss-update" });
      emitUpdate({ ...update, run: { kind: "idle" } });
    },
    hide() {
      calls.push({ type: "hide" });
    },
  };
}
