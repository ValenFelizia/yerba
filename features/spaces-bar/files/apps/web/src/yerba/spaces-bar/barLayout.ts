import * as Schema from "effect/Schema";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import {
  isIsolatedWorktreeWorkspaceRoot,
  resolveOpenSidebarSpace,
  sameSidebarScopeKeys,
  type ResolvedSidebarSpace,
} from "./sidebarSpaces";

export const BAR_LAYOUT_STORAGE_KEY = "t3.sidebar.bar.v1";

/** `order`, `hidden` and `shown` hold space ids and project keys. */
export const BarLayoutSchema = Schema.Struct({
  view: Schema.NullOr(Schema.Literals(["spaces", "projects"])),
  order: Schema.Array(Schema.String),
  hidden: Schema.Array(Schema.String),
  /** Worktree copies start hidden. These were brought back. */
  shown: Schema.Array(Schema.String),
});
export type BarLayout = typeof BarLayoutSchema.Type;
export type BarView = NonNullable<BarLayout["view"]>;

export const EMPTY_BAR_LAYOUT: BarLayout = { view: null, order: [], hidden: [], shown: [] };

function isWorktreeCopy(group: SidebarProjectSnapshot): boolean {
  const members = group.memberProjects.length > 0 ? group.memberProjects : [group];
  return members.every((member) => isIsolatedWorktreeWorkspaceRoot(member.workspaceRoot));
}

export function isSpaceHidden(layout: BarLayout, space: ResolvedSidebarSpace): boolean {
  return layout.hidden.includes(space.id);
}

export function isProjectHidden(layout: BarLayout, group: SidebarProjectSnapshot): boolean {
  if (layout.hidden.includes(group.projectKey)) return true;
  return isWorktreeCopy(group) && !layout.shown.includes(group.projectKey);
}

export function setHidden(layout: BarLayout, id: string, hidden: boolean): BarLayout {
  const without = (ids: readonly string[]) => ids.filter((other) => other !== id);
  return {
    ...layout,
    hidden: hidden ? [...without(layout.hidden), id] : without(layout.hidden),
    shown: hidden ? without(layout.shown) : [...without(layout.shown), id],
  };
}

/** Items the user placed, in that order, then the rest as T3 Code lists them. */
export function sortByOrder<T>(
  items: readonly T[],
  idOf: (item: T) => string,
  order: readonly string[],
): T[] {
  const rank = new Map(order.map((id, index) => [id, index]));
  const rankOf = (item: T) => rank.get(idOf(item)) ?? order.length;
  return items.toSorted((a, b) => rankOf(a) - rankOf(b));
}

/** Moves one item of a section. Everything outside the section keeps its place. */
export function moveWithinSection(
  all: readonly string[],
  section: readonly string[],
  from: number,
  to: number,
): string[] {
  const moved = [...section];
  moved.splice(to, 0, ...moved.splice(from, 1));
  const members = new Set(section);
  let next = 0;
  return all.map((id) => (members.has(id) ? moved[next++]! : id));
}

export type BarItem =
  | {
      readonly kind: "space";
      readonly space: ResolvedSidebarSpace;
      /** The projects it speaks for. Hidden ones are left to the full list. */
      readonly groups: readonly SidebarProjectSnapshot[];
      /** Whether those projects have their own tiles beside it. */
      readonly open: boolean;
      /** In the bar only while it is chosen. */
      readonly visiting: boolean;
    }
  | {
      readonly kind: "project";
      readonly group: SidebarProjectSnapshot;
      readonly visiting: boolean;
    };

/** What the bar shows, in order. A choice made elsewhere stays in it for as long as it is chosen. */
export function resolveBar(input: {
  readonly layout: BarLayout;
  readonly spaces: readonly ResolvedSidebarSpace[];
  readonly groups: readonly SidebarProjectSnapshot[];
  readonly scopeKeys: readonly string[];
  readonly lastSpaceId: string | null;
}) {
  const { layout, scopeKeys } = input;
  const keyOf = (group: SidebarProjectSnapshot) => group.projectKey;
  const spaces = sortByOrder(input.spaces, (space) => space.id, layout.order);
  const groups = sortByOrder(input.groups, keyOf, layout.order);
  // Without spaces, their view would be an empty bar.
  const view: BarView = spaces.length === 0 ? "projects" : (layout.view ?? "spaces");
  const openSpace = resolveOpenSidebarSpace(spaces, scopeKeys, input.lastSpaceId);
  const wholeSpace = openSpace !== null && sameSidebarScopeKeys(openSpace.keys, scopeKeys);
  const inBar = (group: SidebarProjectSnapshot) =>
    !isProjectHidden(layout, group) || (!wholeSpace && scopeKeys.includes(group.projectKey));

  const items: BarItem[] = [];
  if (view === "spaces") {
    for (const space of spaces) {
      const hidden = isSpaceHidden(layout, space);
      const chosen = openSpace?.id === space.id;
      if (hidden && !chosen) continue;
      const own = sortByOrder(space.groups, keyOf, layout.order).filter(inBar);
      const open = chosen && space.groups.length > 1 && own.length > 0;
      items.push({ kind: "space", space, groups: own, open, visiting: hidden });
    }
    if (openSpace === null) {
      for (const group of groups) {
        if (scopeKeys.includes(group.projectKey)) {
          items.push({ kind: "project", group, visiting: true });
        }
      }
    }
  } else {
    if (openSpace !== null && wholeSpace && openSpace.keys.length > 1) {
      items.push({
        kind: "space",
        space: openSpace,
        groups: openSpace.groups.filter(inBar),
        open: false,
        visiting: true,
      });
    }
    for (const group of groups) {
      if (inBar(group)) {
        items.push({ kind: "project", group, visiting: isProjectHidden(layout, group) });
      }
    }
  }
  const represented = new Set(
    items.flatMap((item) => (item.kind === "space" ? item.groups.map(keyOf) : [keyOf(item.group)])),
  );
  return {
    view,
    items,
    spaces,
    groups,
    /** The projects whose status the bar cannot show. */
    outside: groups.filter((group) => !represented.has(group.projectKey)),
  };
}
