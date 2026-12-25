import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useState } from "react";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import {
  entriesOf,
  pendingThreadKeys,
  resolveSettleFinishedThreadKeys,
  threadKeyOf,
  useLocalLastVisitedAtById,
  useThreadStatusEntries,
  type ThreadStatusEntry,
} from "./statusEntries";

export interface SpacesBarState {
  /** The threads the sidebar should list: all of them, or only the pending ones. */
  readonly threads: readonly EnvironmentThreadShell[];
  readonly entries: readonly ThreadStatusEntry[];
  /** Pending threads in the current scope. */
  readonly pendingCount: number;
  readonly pendingOnly: boolean;
  /** Finished, already-read threads in the current scope that settle together. */
  readonly settleFinishedThreadKeys: readonly string[];
  readonly togglePendingOnly: () => void;
}

/** The one hook the sidebar calls. It owns the statuses and the pending-only filter. */
export function useSpacesBar(input: {
  readonly scopeGroups: readonly SidebarProjectSnapshot[];
  readonly projectScopeKeys: readonly string[];
  readonly threads: readonly EnvironmentThreadShell[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly activeThreadKey?: string | null | undefined;
}): SpacesBarState {
  const { scopeGroups, projectScopeKeys, threads } = input;
  const entries = useThreadStatusEntries(threads, input.delegatedUnderParent);
  const localLastVisitedAtById = useLocalLastVisitedAtById();
  const [filteredScope, setFilteredScope] = useState<string | null>(null);
  const scope = JSON.stringify([...new Set(projectScopeKeys)].toSorted());
  const scopedGroups =
    projectScopeKeys.length === 0
      ? null
      : scopeGroups.filter((group) => projectScopeKeys.includes(group.projectKey));
  const pending = pendingThreadKeys(entriesOf(entries, scopedGroups));
  const settleFinishedThreadKeys = resolveSettleFinishedThreadKeys({
    threads,
    entries,
    delegatedUnderParent: input.delegatedUnderParent,
    localLastVisitedAtById,
    groups: scopedGroups,
    activeThreadKey: input.activeThreadKey ?? null,
  });
  // Changing the scope or resolving the last pending thread ends the filter.
  const pendingOnly = filteredScope === scope && pending.size > 0;
  if (filteredScope !== null && !pendingOnly) setFilteredScope(null);
  return {
    threads: pendingOnly ? threads.filter((thread) => pending.has(threadKeyOf(thread))) : threads,
    entries,
    pendingCount: pending.size,
    pendingOnly,
    settleFinishedThreadKeys,
    togglePendingOnly: () => setFilteredScope(pendingOnly ? null : scope),
  };
}
