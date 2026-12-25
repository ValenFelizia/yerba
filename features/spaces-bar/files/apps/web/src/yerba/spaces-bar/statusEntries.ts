import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  threadFollowsConnection,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed, threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useShallow } from "zustand/react/shallow";

import { resolveThreadLastVisitedAt, useSnoozeWakeClock } from "~/components/Sidebar.logic";
import { resolveSidebarThreadStatus } from "~/components/sidebar/SidebarThreadRow";
import { composerDraftHasUserContent, useComposerDraftStore } from "~/composerDraftStore";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { threadTriagePermitted } from "~/state/use-orchestration-command";
import { useThreadPopoutStore } from "~/threadPopoutStore";
import { useUiStateStore } from "~/uiStateStore";

type ThreadStatus = NonNullable<ReturnType<typeof resolveSidebarThreadStatus>["topStatus"]>;
export type StatusKind = ThreadStatus["icon"] | "limited" | "snoozed";

// Lower is more urgent. Connection states are left out: they describe the machine, not the work.
const STATUS_RANK: Partial<Record<ThreadStatus["icon"], number>> = {
  input: 0,
  action: 0,
  approval: 1,
  request: 2,
  failed: 3,
  working: 4,
  waiting: 5,
  woke: 6,
  done: 7,
};

/** What a status asks of the user: something from them, a result to read, or only patience. */
export type StatusMark = "pending" | "done" | "working";

// The rest stay in the tooltip: they ask for nothing now, or resume without the user.
const MARKS: Partial<Record<StatusKind, StatusMark>> = {
  input: "pending",
  action: "pending",
  approval: "pending",
  request: "pending",
  failed: "pending",
  woke: "pending",
  done: "done",
  working: "working",
};

export interface ThreadStatusEntry {
  readonly kind: StatusKind;
  readonly threadKey: string;
  readonly projectRefKey: string;
  readonly mark: StatusMark | null;
  readonly status: Pick<ThreadStatus, "label">;
  readonly rank: number;
}

export interface StatusCount {
  readonly kind: StatusKind;
  readonly mark: StatusMark | null;
  readonly status: ThreadStatusEntry["status"];
  readonly rank: number;
  readonly count: number;
}

export function threadKeyOf(thread: Pick<EnvironmentThreadShell, "environmentId" | "id">): string {
  return scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
}

/** The row status of each thread that is not settled. `clock` re-reads the time. */
function resolveStatusEntries(input: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly localLastVisitedAtById: Readonly<Record<string, string>>;
  readonly clock: number;
  readonly gt: ReturnType<typeof useGT>;
  readonly snoozedLabel: string;
}) {
  const now = new Date().toISOString();
  const entries: ThreadStatusEntry[] = [];
  for (const thread of filterVisibleThreadListThreads(input.threads, {
    delegatedUnderParent: input.delegatedUnderParent,
  })) {
    if (thread.settledOverride === "settled") continue;
    const threadKey = threadKeyOf(thread);
    const projectRefKey = `${thread.environmentId}:${thread.projectId}`;
    if (effectiveSnoozed(thread, { now })) {
      entries.push({
        threadKey,
        projectRefKey,
        status: { label: input.snoozedLabel },
        rank: 8,
        kind: "snoozed",
        mark: null,
      });
      continue;
    }
    const { topStatus, status: resolvedStatus } = resolveSidebarThreadStatus(
      thread,
      resolveThreadLastVisitedAt(thread.lastVisitedAt, input.localLastVisitedAtById[threadKey]),
      threadWokeAt(thread, { now }),
      input.gt,
    );
    const rank = topStatus ? STATUS_RANK[topStatus.icon] : undefined;
    if (!topStatus || rank === undefined) continue;
    const kind = resolvedStatus === "limited" ? "limited" : topStatus.icon;
    entries.push({
      threadKey,
      projectRefKey,
      kind,
      status: topStatus,
      rank,
      mark: MARKS[kind] ?? null,
    });
  }
  return entries;
}

// A hook of its own so the compiler caches the scan: the sidebar re-renders on every hover.
export function useThreadStatusEntries(
  threads: readonly EnvironmentThreadShell[],
  delegatedUnderParent: ReadonlySet<string>,
): readonly ThreadStatusEntry[] {
  const gt = useGT();
  const clock = useSnoozeWakeClock(threads);
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  return resolveStatusEntries({
    threads,
    delegatedUnderParent,
    localLastVisitedAtById,
    clock,
    gt,
    snoozedLabel: gt({ context: "thread status" })`Snoozed`,
  });
}

export interface SettleCandidate {
  readonly threadKey: string;
  readonly projectRefKey: string;
}

/**
 * Finished threads whose result was already opened, that nothing holds: no status entry (which
 * snoozed ones have), pin, plan to approve, running work or pull request watch. Settling ends
 * running work and watches, and Undo does not bring those back.
 */
function resolveSettleCandidates(input: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly entries: readonly ThreadStatusEntry[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly localLastVisitedAtById: Readonly<Record<string, string>>;
  readonly serverConfigs: ReadonlyMap<EnvironmentId, unknown>;
}): readonly SettleCandidate[] {
  const entryKeys = new Set(input.entries.map((entry) => entry.threadKey));
  const candidates: SettleCandidate[] = [];
  for (const thread of filterVisibleThreadListThreads(input.threads, {
    delegatedUnderParent: input.delegatedUnderParent,
  })) {
    const threadKey = threadKeyOf(thread);
    if (thread.pinnedAt != null || thread.settledOverride === "settled") continue;
    if (entryKeys.has(threadKey)) continue;
    // Working threads have no entry while their machine is out of reach: it hides their status.
    if (threadFollowsConnection(thread) || thread.pendingBackgroundTasks.length > 0) continue;
    if (thread.interactionMode === "plan" && thread.hasActionableProposedPlan) continue;
    if (!input.serverConfigs.has(thread.environmentId)) continue;
    if (!threadTriagePermitted(thread.environmentId)) continue;
    const run = thread.latestRun;
    if (run?.status !== "completed" || run.completedAt === null) continue;
    const visitedAt = resolveThreadLastVisitedAt(
      thread.lastVisitedAt,
      input.localLastVisitedAtById[threadKey],
    );
    // Without a valid visit and completion time this is false, and the thread stays.
    if (!(Date.parse(visitedAt ?? "") >= Date.parse(run.completedAt))) continue;
    candidates.push({ threadKey, projectRefKey: `${thread.environmentId}:${thread.projectId}` });
  }
  return candidates;
}

// A hook of its own for the same reason as `useThreadStatusEntries`.
export function useSettleCandidates(
  threads: readonly EnvironmentThreadShell[],
  entries: readonly ThreadStatusEntry[],
  delegatedUnderParent: ReadonlySet<string>,
  serverConfigs: ReadonlyMap<EnvironmentId, unknown>,
): readonly SettleCandidate[] {
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  return resolveSettleCandidates({
    threads,
    entries,
    delegatedUnderParent,
    localLastVisitedAtById,
    serverConfigs,
  });
}

/** Threads the user has in hand: open in any window, or with an unsent message. */
export function useThreadKeysInHand(activeThreadKey: string | null): ReadonlySet<string> {
  const popouts = useThreadPopoutStore((state) => state.popouts);
  const draftKeys = useComposerDraftStore(
    useShallow(({ draftsByThreadKey }) =>
      Object.keys(draftsByThreadKey).filter((key) =>
        composerDraftHasUserContent(draftsByThreadKey[key]),
      ),
    ),
  );
  const keys = new Set([...popouts.map((popout) => popout.key), ...draftKeys]);
  if (activeThreadKey !== null) keys.add(activeThreadKey);
  return keys;
}

/** Entries of the given projects. Null means every project. */
export function entriesOf<T extends { readonly projectRefKey: string }>(
  entries: readonly T[],
  groups: readonly SidebarProjectSnapshot[] | null,
): readonly T[] {
  if (groups === null) return entries;
  const refKeys = new Set(
    groups.flatMap((group) =>
      group.memberProjectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`),
    ),
  );
  return entries.filter((entry) => refKeys.has(entry.projectRefKey));
}

/** Each status among the entries with how many threads have it, most urgent first. */
export function countStatuses(entries: readonly ThreadStatusEntry[]): StatusCount[] {
  const byLabel = new Map<string, StatusCount>();
  for (const { kind, status, rank, mark } of entries) {
    const count = (byLabel.get(status.label)?.count ?? 0) + 1;
    byLabel.set(status.label, { kind, status, rank, count, mark });
  }
  return [...byLabel.values()].sort((a, b) => a.rank - b.rank);
}

/** The one mark that speaks for all the entries: what needs the user goes first. */
export function topMark(entries: readonly ThreadStatusEntry[]): StatusMark | null {
  const marks = new Set(entries.map((entry) => entry.mark));
  return (["pending", "done", "working"] as const).find((mark) => marks.has(mark)) ?? null;
}

/** The threads behind the pending mark. */
export function pendingThreadKeys(entries: readonly ThreadStatusEntry[]): ReadonlySet<string> {
  return new Set(
    entries.filter((entry) => entry.mark === "pending").map((entry) => entry.threadKey),
  );
}
