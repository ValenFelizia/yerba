import * as Schema from "effect/Schema";
import { describe, expect, it, vi } from "vite-plus/test";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import {
  BUILTIN_SIDEBAR_SPACES,
  BuiltinSidebarSpaceOverridesSchema,
  SIDEBAR_SPACE_NAME_MAX_LENGTH,
  SIDEBAR_SPACE_OVERRIDES_STORAGE_KEY,
  SIDEBAR_SPACES_STORAGE_KEY,
  createSavedSidebarSpace,
  removeBuiltinSidebarSpaceOverride,
  resolveOpenSidebarSpace,
  resolveSidebarSpaces,
  sameSidebarScopeKeys,
  setBuiltinSidebarSpaceOverride,
  sidebarSpaceNameError,
} from "./sidebarSpaces";

function snapshot(input: {
  readonly key: string;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly repositoryName?: string;
}): SidebarProjectSnapshot {
  const project = {
    id: input.key,
    environmentId: "environment-local",
    title: input.title,
    workspaceRoot: input.workspaceRoot,
    repositoryIdentity:
      input.repositoryName === undefined
        ? null
        : { name: input.repositoryName, displayName: input.repositoryName },
  };
  return {
    ...project,
    projectKey: input.key,
    displayName: input.title,
    groupedProjectCount: 1,
    memberProjects: [
      {
        ...project,
        physicalProjectKey: `${input.key}:physical`,
        environmentLabel: null,
      },
    ],
  } as unknown as SidebarProjectSnapshot;
}

const channel = snapshot({
  key: "channel",
  title: "Channel Site",
  workspaceRoot: "C:\\Users\\dev\\Proyectos\\Channel Site",
  repositoryName: "Channel Site",
});
const studioShorts = snapshot({
  key: "studio-shorts",
  title: "studio-shorts",
  workspaceRoot: "C:\\Users\\dev\\Proyectos\\studio-shorts",
});
const landing = snapshot({
  key: "studio-landing",
  title: "STUDIO Landing Page",
  workspaceRoot: "C:\\Users\\dev\\Proyectos\\STUDIO Landing Page",
});
const health = snapshot({
  key: "health",
  title: "Health Tool",
  workspaceRoot: "C:\\Users\\dev\\Proyectos\\Health Tool",
});

vi.mock("../localConfig", () => ({
  LOCAL_SPACES: [
    { id: "builtin:channel", name: "Channel", projectNames: ["Channel Site"] },
    { id: "builtin:studio", name: "STUDIO", projectNames: ["studio-shorts"] },
  ],
  LOCAL_SPACE_LOGOS: {
    "builtin:channel": "data:image/svg+xml,<svg/>",
    "builtin:studio": "data:image/svg+xml,<svg></svg>",
  },
}));

describe("sidebar spaces", () => {
  it("resolves only exact built-in names and never adds landing or Health Tool automatically", () => {
    const worktreeWithSameTitle = snapshot({
      key: "channel-worktree",
      title: "Channel Site",
      workspaceRoot: "C:\\Users\\dev\\.t3\\worktrees\\Channel Site\\fix",
    });
    const confidential = snapshot({
      key: "confidential",
      title: "Channel Site - contable confidencial",
      workspaceRoot: "C:\\Users\\dev\\Proyectos\\Channel Site - contable confidencial",
    });
    const studioArchive = snapshot({
      key: "studio-archive",
      title: "studio-shorts-archive",
      workspaceRoot: "C:\\Users\\dev\\Proyectos\\studio-shorts-archive",
    });

    const resolved = resolveSidebarSpaces(
      [],
      [channel, studioShorts, landing, health, worktreeWithSameTitle, confidential, studioArchive],
    );

    const channelSpace = resolved.builtins.find((space) => space.id === "builtin:channel");
    const studio = resolved.builtins.find((space) => space.id === "builtin:studio");
    expect(channelSpace?.keys).toEqual(["channel"]);
    expect(channelSpace?.isAvailable).toBe(true);
    expect(channelSpace?.isOverridden).toBe(false);
    expect(studio?.keys).toEqual(["studio-shorts"]);
    expect(studio?.missingProjectNames).toEqual([]);
    expect(studio?.isOverridden).toBe(false);
    expect(studio?.isAvailable).toBe(true);
  });

  it("lets STUDIO default start with only studio-shorts even when optional projects already exist", () => {
    const resolved = resolveSidebarSpaces([], [channel, studioShorts, landing, health]);
    const studio = resolved.builtins.find((space) => space.id === "builtin:studio");
    expect(studio?.keys).toEqual(["studio-shorts"]);
    expect(studio?.isAvailable).toBe(true);
    expect(studio?.missingProjectNames).toEqual([]);
  });

  it("saves editable built-in overrides that win over defaults on reload without duplicates or reversion", () => {
    const studioEdited = setBuiltinSidebarSpaceOverride([], {
      id: "builtin:studio",
      projectKeys: ["studio-shorts", "studio-landing", "studio-shorts"],
    });
    expect(studioEdited).toEqual([
      { id: "builtin:studio", projectKeys: ["studio-shorts", "studio-landing"] },
    ]);

    const channelEdited = setBuiltinSidebarSpaceOverride(studioEdited, {
      id: "builtin:channel",
      projectKeys: ["channel", "studio-shorts"],
    });
    const firstReload = resolveSidebarSpaces(
      [],
      [channel, studioShorts, landing, health],
      channelEdited,
    );
    const studio = firstReload.builtins.find((space) => space.id === "builtin:studio");
    const channelSpace = firstReload.builtins.find((space) => space.id === "builtin:channel");
    expect(studio?.keys).toEqual(["studio-shorts", "studio-landing"]);
    expect(studio?.isOverridden).toBe(true);
    expect(channelSpace?.keys).toEqual(["channel", "studio-shorts"]);
    expect(channelSpace?.isOverridden).toBe(true);

    const updatedStudio = setBuiltinSidebarSpaceOverride(channelEdited, {
      id: "builtin:studio",
      projectKeys: ["studio-landing"],
    });
    expect(updatedStudio.filter((override) => override.id === "builtin:studio")).toHaveLength(1);
    expect(updatedStudio).toHaveLength(2);

    const secondReload = resolveSidebarSpaces(
      [],
      [channel, studioShorts, landing, health],
      updatedStudio,
    );
    expect(secondReload.builtins.find((space) => space.id === "builtin:studio")?.keys).toEqual([
      "studio-landing",
    ]);
    expect(secondReload.builtins.find((space) => space.id === "builtin:channel")?.keys).toEqual([
      "channel",
      "studio-shorts",
    ]);
  });

  it("keeps an applied override win even when its stored projects are temporarily unavailable", () => {
    const overrides = setBuiltinSidebarSpaceOverride([], {
      id: "builtin:studio",
      projectKeys: ["health", "gone"],
    });
    const resolved = resolveSidebarSpaces([], [channel, studioShorts, landing], overrides);
    const studio = resolved.builtins.find((space) => space.id === "builtin:studio");
    expect(studio?.keys).toEqual([]);
    expect(studio?.isAvailable).toBe(false);
    expect(studio?.isOverridden).toBe(true);
    expect(studio?.kind).toBe("builtin");
    expect(overrides).toEqual([{ id: "builtin:studio", projectKeys: ["health", "gone"] }]);
  });

  it("resets a built-in override back to exact-name defaults", () => {
    const overrides = setBuiltinSidebarSpaceOverride([], {
      id: "builtin:studio",
      projectKeys: ["health"],
    });
    const reset = removeBuiltinSidebarSpaceOverride(overrides, "builtin:studio");
    expect(reset).toEqual([]);
    const resolved = resolveSidebarSpaces([], [channel, studioShorts, landing, health], reset);
    const studio = resolved.builtins.find((space) => space.id === "builtin:studio");
    expect(studio?.keys).toEqual(["studio-shorts"]);
    expect(studio?.isOverridden).toBe(false);
  });

  it("round-trips persisted override records through their JSON schema under a separate key", () => {
    const overrides = [
      { id: "builtin:studio", projectKeys: ["studio-shorts", "studio-landing"] },
      { id: "builtin:channel", projectKeys: ["channel"] },
    ];
    const codec = Schema.fromJsonString(BuiltinSidebarSpaceOverridesSchema);
    const encoded = Schema.encodeSync(codec)(overrides);
    expect(Schema.decodeSync(codec)(encoded)).toEqual(overrides);
    expect(SIDEBAR_SPACE_OVERRIDES_STORAGE_KEY).not.toBe(SIDEBAR_SPACES_STORAGE_KEY);
  });

  it("marks built-ins with no matching projects unavailable without turning them into all projects", () => {
    const resolved = resolveSidebarSpaces([], [channel]);
    const studio = resolved.builtins.find((space) => space.id === "builtin:studio");
    expect(studio?.keys).toEqual([]);
    expect(studio?.isAvailable).toBe(false);
    expect(studio?.kind).toBe("builtin");
    expect(studio?.missingProjectNames).toEqual(BUILTIN_SIDEBAR_SPACES[1]!.projectNames);
    expect(studio?.missingProjectNames).toEqual(["studio-shorts"]);
    expect(resolved.all.kind).toBe("all");
  });

  it("resolves saved native scope keys and drops unavailable members", () => {
    const saved = createSavedSidebarSpace({
      id: "saved-1",
      name: "  Trabajo   diario ",
      projectKeys: ["channel", "studio-shorts", "gone", "channel"],
    });
    expect(saved.name).toBe("Trabajo diario");
    expect(saved.projectKeys).toEqual(["channel", "studio-shorts", "gone"]);

    const resolved = resolveSidebarSpaces([saved], [channel, studioShorts]);
    expect(resolved.saved[0]?.keys).toEqual(["channel", "studio-shorts"]);
    expect(resolved.saved[0]?.isAvailable).toBe(true);
  });

  it("keeps an unmatched saved space empty and unavailable instead of matching every project", () => {
    const legacySaved = {
      id: "saved-stale",
      name: "Viejo",
      projectKeys: ["missing-key"],
    };
    const emptySaved = { id: "saved-empty", name: "Vacío", projectKeys: [] };
    const resolved = resolveSidebarSpaces([legacySaved, emptySaved], [channel, studioShorts]);
    expect(resolved.saved[0]?.keys).toEqual([]);
    expect(resolved.saved[0]?.isAvailable).toBe(false);
    expect(resolved.saved[1]?.keys).toEqual([]);
    expect(resolved.saved[1]?.isAvailable).toBe(false);
  });

  it("opens the space that holds the selection, preferring the one clicked last", () => {
    const save = (id: string, projectKeys: string[]) =>
      createSavedSidebarSpace({ id, name: id, projectKeys });
    const { saved } = resolveSidebarSpaces(
      [
        save("wide", ["channel", "studio-shorts", "health"]),
        save("narrow", ["channel", "studio-shorts"]),
      ],
      [channel, studioShorts, health, landing],
    );
    const open = (keys: string[], preferred: string | null = null) =>
      resolveOpenSidebarSpace(saved, keys, preferred)?.id ?? null;
    expect(open([])).toBeNull();
    expect(open(["channel"])).toBe("narrow");
    expect(open(["channel"], "wide")).toBe("wide");
    expect(open(["health"], "narrow")).toBe("wide");
    expect(open(["channel", "studio-landing"])).toBeNull();
  });

  it("compares scopes without depending on key order", () => {
    expect(sameSidebarScopeKeys(["channel", "studio-shorts"], ["studio-shorts", "channel"])).toBe(
      true,
    );
    expect(sameSidebarScopeKeys(["channel", "channel"], ["channel"])).toBe(true);
    expect(sameSidebarScopeKeys(["channel"], ["studio-shorts"])).toBe(false);
    expect(sameSidebarScopeKeys([], [])).toBe(true);
  });

  it("validates saved space names", () => {
    const spaces = [{ id: "one", name: "Clientes", projectKeys: ["channel"] }];
    expect(sidebarSpaceNameError({ name: "   ", spaces })).toBe("Escribí un nombre.");
    expect(sidebarSpaceNameError({ name: "clientes", spaces })).toBe(
      "Ya existe un espacio con ese nombre.",
    );
    expect(sidebarSpaceNameError({ name: "Clientes", spaces, editingId: "one" })).toBeNull();
    expect(sidebarSpaceNameError({ name: "Todos", spaces })).toBe("Ese nombre está reservado.");
    expect(sidebarSpaceNameError({ name: "Channel", spaces })).toBe("Ese nombre está reservado.");
    expect(
      sidebarSpaceNameError({
        name: "x".repeat(SIDEBAR_SPACE_NAME_MAX_LENGTH + 1),
        spaces,
      }),
    ).toBe(`Usá hasta ${SIDEBAR_SPACE_NAME_MAX_LENGTH} caracteres.`);
    expect(sidebarSpaceNameError({ name: "Nuevo espacio", spaces })).toBeNull();
  });
});
