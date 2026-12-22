import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed, threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import { useGT } from "gt-react";

import { resolveThreadLastVisitedAt, useSnoozeWakeClock } from "~/components/Sidebar.logic";
import { resolveSidebarThreadStatus } from "~/components/sidebar/SidebarThreadRow";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useUiStateStore } from "~/uiStateStore";

type ThreadStatus = NonNullable<ReturnType<typeof resolveSidebarThreadStatus>["topStatus"]>;
type StatusKind = ThreadStatus["icon"] | "limited" | "snoozed";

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

const PENDING_KINDS: ReadonlySet<StatusKind> = new Set(["input", "action", "approval"]);

export interface ThreadStatusEntry {
  readonly threadKey: string;
  readonly projectRefKey: string;
  readonly kind: StatusKind;
  readonly status: Pick<ThreadStatus, "label" | "className">;
  readonly rank: number;
}

export interface StatusCount {
  readonly kind: StatusKind;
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
        status: { label: input.snoozedLabel, className: "text-foreground" },
        rank: 8,
        kind: "snoozed",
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
    entries.push({
      threadKey,
      projectRefKey,
      status: topStatus,
      rank,
      kind: resolvedStatus === "limited" ? "limited" : topStatus.icon,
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

/** Entries of the given projects. Null means every project. */
export function entriesOf(
  entries: readonly ThreadStatusEntry[],
  groups: readonly SidebarProjectSnapshot[] | null,
): readonly ThreadStatusEntry[] {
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
  for (const { status, rank, kind } of entries) {
    const count = (byLabel.get(status.label)?.count ?? 0) + 1;
    byLabel.set(status.label, { status, rank, count, kind });
  }
  return [...byLabel.values()].sort((a, b) => a.rank - b.rank);
}

/** Threads waiting on the user: input, action or approval. */
export function pendingThreadKeys(entries: readonly ThreadStatusEntry[]): ReadonlySet<string> {
  return new Set(
    entries.filter((entry) => PENDING_KINDS.has(entry.kind)).map((entry) => entry.threadKey),
  );
}
