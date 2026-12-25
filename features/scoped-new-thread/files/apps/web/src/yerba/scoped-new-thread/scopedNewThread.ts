import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";

import { useClientSettings } from "~/hooks/useSettings";
import { resolveSidebarProjectScope, type SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useUiStateStore } from "~/uiStateStore";

export const FILTERED_PROJECTS_GROUP = "projects:filter";
export const OTHER_PROJECTS_GROUP = "projects:other";

/** The project groups chosen in the sidebar's filter. Empty when there is no filter. */
export function useSidebarFilterKeys(
  groups: readonly SidebarProjectSnapshot[],
): ReadonlySet<string> {
  const keys = useUiStateStore((store) => store.sidebarProjectScopeKeys);
  const settings = useClientSettings(selectProjectGroupingSettings);
  const { projectGroups } = resolveSidebarProjectScope({ groups, keys, settings });
  return new Set(projectGroups.map((group) => group.projectKey));
}

/**
 * Splits the picker's rows into the filtered projects and the rest. Rows keep the order they came
 * in, so pinning one while the picker is open moves nothing. Null leaves T3 Code's single group.
 */
export function splitByFilter<TItem>(
  items: readonly TItem[],
  filterKeys: ReadonlySet<string>,
  keyOf: (item: TItem) => string,
): { readonly filtered: TItem[]; readonly rest: TItem[] } | null {
  const filtered = items.filter((item) => filterKeys.has(keyOf(item)));
  if (filtered.length === 0) return null;
  return { filtered, rest: items.filter((item) => !filterKeys.has(keyOf(item))) };
}
