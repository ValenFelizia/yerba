import { newThreadNoProjectIndex } from "~/components/CommandPalette.logic";

export const SCOPED_NEW_THREAD_FILTER_GROUP = "projects:filter";
export const SCOPED_NEW_THREAD_OTHER_GROUP = "projects:other";

/** Groups rendered by the New thread picker, including the sidebar-filtered ones. */
export function isNewThreadPickerGroupValue(value: string): boolean {
  const base = value.endsWith("-exact") ? value.slice(0, -"-exact".length) : value;
  return (
    base === "projects" ||
    base === SCOPED_NEW_THREAD_FILTER_GROUP ||
    base === SCOPED_NEW_THREAD_OTHER_GROUP
  );
}

export interface ScopedNewThreadPickerEntry {
  readonly projectKey: string;
  readonly targetKey: string;
  readonly pinned: boolean;
  readonly isPreferred: boolean;
  readonly isScratch: boolean;
}

export interface ScopedNewThreadSplit<TItem> {
  readonly filtered: readonly TItem[];
  readonly rest: readonly TItem[];
}

/**
 * Splits the picker rows into the sidebar's filtered projects and the rest.
 * Both keep the picker's relative order, and "No project" sits where it would
 * among the rest. Null means leave today's single-group picker alone.
 */
export function splitScopedNewThreadItems<TItem extends { readonly value: string }>(input: {
  readonly items: readonly TItem[];
  readonly entries: readonly ScopedNewThreadPickerEntry[];
  readonly scopedGroupKeys: ReadonlySet<string>;
  readonly valuePrefix: string;
  readonly noProjectValue: string;
}): ScopedNewThreadSplit<TItem> | null {
  const { items, entries, scopedGroupKeys, valuePrefix, noProjectValue } = input;
  if (scopedGroupKeys.size === 0) return null;
  const entryByItemValue = new Map<string, ScopedNewThreadPickerEntry>(
    entries.map((entry) => [`${valuePrefix}:${entry.targetKey}`, entry]),
  );
  const isInFilter = (item: TItem) => {
    const entry = entryByItemValue.get(item.value);
    return entry !== undefined && scopedGroupKeys.has(entry.projectKey);
  };
  const filtered = items.filter((item) => item.value !== noProjectValue && isInFilter(item));
  // A filter that resolves to nothing the picker can show leaves today's picker alone.
  if (filtered.length === 0) return null;
  const restProjects = items.filter((item) => item.value !== noProjectValue && !isInFilter(item));
  const noProjectItem = items.find((item) => item.value === noProjectValue);
  if (noProjectItem === undefined) return { filtered, rest: restProjects };
  const restEntries = entries.filter((entry) => !scopedGroupKeys.has(entry.projectKey));
  const noProjectIndex = newThreadNoProjectIndex(
    restEntries.map((entry) => ({
      isScratch: entry.isScratch,
      pinned: entry.pinned,
      isPreferred: entry.isPreferred,
    })),
  );
  return {
    filtered,
    rest: [
      ...restProjects.slice(0, noProjectIndex),
      noProjectItem,
      ...restProjects.slice(noProjectIndex),
    ],
  };
}
