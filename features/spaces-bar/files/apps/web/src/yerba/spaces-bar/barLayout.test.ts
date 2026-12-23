import { describe, expect, it } from "vite-plus/test";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import {
  EMPTY_BAR_LAYOUT,
  moveWithinSection,
  resolveBar,
  setHidden,
  type BarLayout,
} from "./barLayout";
import type { ResolvedSidebarSpace } from "./sidebarSpaces";

const project = (key: string, workspaceRoot = `/projects/${key}`) =>
  ({
    projectKey: key,
    displayName: key,
    workspaceRoot,
    memberProjects: [],
  }) as unknown as SidebarProjectSnapshot;
const space = (id: string, groups: readonly SidebarProjectSnapshot[]) =>
  ({
    id,
    kind: "saved",
    name: id,
    keys: groups.map((group) => group.projectKey),
    groups,
    isAvailable: true,
  }) as unknown as ResolvedSidebarSpace;

const web = project("web");
const api = project("api");
const copy = project("copy", "C:\\Users\\dev\\.t3\\worktrees\\web-fix");
const notes = project("notes");
const groups = [web, api, copy, notes];
const spaces = [space("Studio", [web, api, copy])];

function bar(layout: Partial<BarLayout>, scopeKeys: readonly string[] = [], own = spaces) {
  const resolved = resolveBar({
    layout: { ...EMPTY_BAR_LAYOUT, ...layout },
    spaces: own,
    groups,
    scopeKeys,
    lastSpaceId: null,
  });
  return {
    tiles: resolved.items.flatMap((item) =>
      item.kind === "project"
        ? [item.group.projectKey]
        : [item.space.id, ...(item.open ? item.groups.map((group) => `>${group.projectKey}`) : [])],
    ),
    outside: resolved.outside.map((group) => group.projectKey),
  };
}

describe("bar layout", () => {
  it("shows one kind of thing per view, and falls back to projects without spaces", () => {
    expect(bar({})).toEqual({ tiles: ["Studio"], outside: ["copy", "notes"] });
    expect(bar({ view: "projects" })).toEqual({
      tiles: ["web", "api", "notes"],
      outside: ["copy"],
    });
    expect(bar({ view: "spaces" }, [], []).tiles).toEqual(["web", "api", "notes"]);
  });

  it("starts worktree copies hidden and brings one back", () => {
    const shown = setHidden(EMPTY_BAR_LAYOUT, "copy", false);
    expect(bar({ ...shown, view: "projects" }).tiles).toContain("copy");
    expect(bar({ ...setHidden(shown, "copy", true), view: "projects" }).tiles).not.toContain(
      "copy",
    );
  });

  it("keeps a choice from the full list in the bar only while it is chosen", () => {
    expect(bar({}, ["notes"]).tiles).toEqual(["Studio", "notes"]);
    expect(bar({}, ["copy"]).tiles).toEqual(["Studio", ">web", ">api", ">copy"]);
    // The whole space includes the copy, but nobody asked for its tile.
    expect(bar({}, ["web", "api", "copy"]).tiles).toEqual(["Studio", ">web", ">api"]);
    expect(bar({ hidden: ["Studio"] })).toEqual({
      tiles: [],
      outside: ["web", "api", "copy", "notes"],
    });
    expect(bar({ hidden: ["Studio"] }, ["api"]).tiles).toEqual(["Studio", ">web", ">api"]);
    expect(bar({ view: "projects" }, ["web", "api", "copy"]).tiles).toEqual([
      "Studio",
      "web",
      "api",
      "notes",
    ]);
  });

  it("moves an item within its section and leaves the rest in place", () => {
    const order = moveWithinSection(["web", "notes", "api"], ["web", "api"], 1, 0);
    expect(order).toEqual(["api", "notes", "web"]);
    expect(bar({ view: "projects", order }).tiles).toEqual(["api", "notes", "web"]);
    // A project added later goes after the ones already placed.
    expect(bar({ view: "projects", order: ["notes"] }).tiles).toEqual(["notes", "web", "api"]);
  });
});
