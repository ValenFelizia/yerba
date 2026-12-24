import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";

import { useClientSettings } from "~/hooks/useSettings";
import { resolveSidebarProjectScope, type SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { useUiStateStore } from "~/uiStateStore";

/**
 * The sidebar's project filter resolved against the groups the picker can show.
 * Null when there is no filter, or it resolves to no pickable project.
 */
export function useScopedNewThreadGroupKeys(
  groups: readonly SidebarProjectSnapshot[],
): ReadonlySet<string> | null {
  const scopeKeys = useUiStateStore((store) => store.sidebarProjectScopeKeys);
  const settings = useClientSettings(selectProjectGroupingSettings);
  if (scopeKeys.length === 0) return null;
  const scope = resolveSidebarProjectScope({ groups, keys: scopeKeys, settings });
  if (scope.projectGroups.length === 0) return null;
  return new Set(scope.projectGroups.map((group) => group.projectKey));
}
