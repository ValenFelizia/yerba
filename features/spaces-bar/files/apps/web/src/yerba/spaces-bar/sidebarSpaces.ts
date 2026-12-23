/* oxlint-disable t3code/no-untranslated-copy -- The copy is English only: T3 Code's catalogs do not cover it. */
import * as Schema from "effect/Schema";

import {
  resolveSidebarProjectScopeKey,
  type SidebarProjectSnapshot,
} from "~/sidebarProjectGrouping";
import { LOCAL_SPACES } from "../localConfig";

export const SIDEBAR_SPACES_STORAGE_KEY = "t3.sidebar.spaces.v1";
export const SIDEBAR_SPACE_OVERRIDES_STORAGE_KEY = "t3.sidebar.spaces.overrides.v1";
export const SIDEBAR_SPACE_NAME_MAX_LENGTH = 40;
export const ALL_PROJECTS_SPACE_ID = "all";

export const SavedSidebarSpaceSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  projectKeys: Schema.Array(Schema.String),
});
export type SavedSidebarSpace = typeof SavedSidebarSpaceSchema.Type;
export const SavedSidebarSpacesSchema = Schema.Array(SavedSidebarSpaceSchema);

export const BuiltinSidebarSpaceOverrideSchema = Schema.Struct({
  id: Schema.String,
  projectKeys: Schema.Array(Schema.String),
});
export type BuiltinSidebarSpaceOverride = typeof BuiltinSidebarSpaceOverrideSchema.Type;
export const BuiltinSidebarSpaceOverridesSchema = Schema.Array(BuiltinSidebarSpaceOverrideSchema);

export interface BuiltinSidebarSpaceDefinition {
  readonly id: string;
  readonly name: string;
  /** Exact project title or folder name. Never a substring or fuzzy match. */
  readonly projectNames: readonly string[];
}

export const BUILTIN_SIDEBAR_SPACES: readonly BuiltinSidebarSpaceDefinition[] = LOCAL_SPACES;

const RESERVED_SPACE_NAMES = ["All projects", ...BUILTIN_SIDEBAR_SPACES.map((space) => space.name)];

export interface ResolvedSidebarSpace {
  readonly id: string;
  readonly kind: "all" | "builtin" | "saved";
  readonly name: string;
  readonly keys: readonly string[];
  readonly groups: readonly SidebarProjectSnapshot[];
  /** Exact built-in project names that are not in the current project list. */
  readonly missingProjectNames: readonly string[];
  /** Built-in spaces whose membership was saved as an explicit project-key override. */
  readonly isOverridden: boolean;
  readonly isAvailable: boolean;
}

function normalizeMatchName(value: string): string {
  return value.trim().normalize("NFC").replace(/\s+/g, " ").toLowerCase();
}

export function normalizeSidebarSpaceName(name: string): string {
  return name.trim().normalize("NFC").replace(/\s+/g, " ");
}

export function workspaceFolderName(workspaceRoot: string): string {
  const trimmed = workspaceRoot.trim().replace(/[\\/]+$/, "");
  if (trimmed.length === 0) return "";
  return trimmed.split(/[\\/]/).at(-1) ?? "";
}

export function isIsolatedWorktreeWorkspaceRoot(workspaceRoot: string): boolean {
  const normalized = workspaceRoot.trim().replaceAll("\\", "/").toLowerCase();
  return (
    /(?:^|\/)\.t3\/worktrees(?:\/|$)/.test(normalized) ||
    /(?:^|\/)\.worktrees(?:\/|$)/.test(normalized)
  );
}

function projectMatchNames(
  project: Pick<SidebarProjectSnapshot, "title" | "workspaceRoot" | "repositoryIdentity">,
): string[] {
  const names: Array<string | null | undefined> = [
    project.title,
    workspaceFolderName(project.workspaceRoot),
    project.repositoryIdentity?.name,
    project.repositoryIdentity?.displayName,
    project.repositoryIdentity?.origin?.displayName,
  ];
  return names.flatMap((name) => {
    if (name == null) return [];
    const normalized = normalizeMatchName(name);
    return normalized.length > 0 ? [normalized] : [];
  });
}

function groupMatchesExactProjectName(group: SidebarProjectSnapshot, targetName: string): boolean {
  const target = normalizeMatchName(targetName);
  if (target.length === 0) return false;
  const projects = group.memberProjects.length > 0 ? group.memberProjects : [group];
  return projects.some((project) => {
    // Worktree checkouts frequently share a repository identity but are not the named workspace.
    // Their folder titles and paths must not match an exact built-in space by accident.
    if (isIsolatedWorktreeWorkspaceRoot(project.workspaceRoot)) return false;
    return projectMatchNames(project).includes(target);
  });
}

function uniqueKeys(keys: readonly string[]): string[] {
  return [...new Set(keys)];
}

export function resolveAllProjectsSpace(): ResolvedSidebarSpace {
  return {
    id: ALL_PROJECTS_SPACE_ID,
    kind: "all",
    name: "All projects",
    keys: [],
    groups: [],
    missingProjectNames: [],
    isOverridden: false,
    isAvailable: true,
  };
}

function resolveGroupsForStoredKeys(
  projectKeys: readonly string[],
  scopeGroups: readonly SidebarProjectSnapshot[],
): SidebarProjectSnapshot[] {
  const groups: SidebarProjectSnapshot[] = [];
  const resolvedKeySet = new Set<string>();
  for (const key of uniqueKeys(projectKeys)) {
    const resolvedKey = resolveSidebarProjectScopeKey({
      groups: scopeGroups,
      key,
      canClearMissingScope: true,
    });
    if (resolvedKey === null) continue;
    const group = scopeGroups.find((candidate) => candidate.projectKey === resolvedKey);
    if (group === undefined || resolvedKeySet.has(group.projectKey)) continue;
    resolvedKeySet.add(group.projectKey);
    groups.push(group);
  }
  return groups;
}

export function resolveBuiltinSidebarSpace(
  definition: BuiltinSidebarSpaceDefinition,
  scopeGroups: readonly SidebarProjectSnapshot[],
  override?: BuiltinSidebarSpaceOverride | undefined,
): ResolvedSidebarSpace {
  if (override !== undefined) {
    const groups = resolveGroupsForStoredKeys(override.projectKeys, scopeGroups);
    const keys = groups.map((group) => group.projectKey);
    return {
      id: definition.id,
      kind: "builtin",
      name: definition.name,
      keys,
      groups,
      missingProjectNames: [],
      isOverridden: true,
      isAvailable: keys.length > 0,
    };
  }
  const projects = scopeGroups.filter((group) =>
    definition.projectNames.some((name) => groupMatchesExactProjectName(group, name)),
  );
  // A worktree copy joins only by its own full title, when no project answers to that name.
  const copies = scopeGroups.filter((group) =>
    definition.projectNames.some(
      (name) =>
        isIsolatedWorktreeWorkspaceRoot(group.workspaceRoot) &&
        normalizeMatchName(group.title) === normalizeMatchName(name) &&
        !projects.some((project) => groupMatchesExactProjectName(project, name)),
    ),
  );
  const groups = [...projects, ...copies];
  const keys = uniqueKeys(groups.map((group) => group.projectKey));
  const missingProjectNames = definition.projectNames.filter(
    (name) =>
      !projects.some((group) => groupMatchesExactProjectName(group, name)) &&
      !copies.some((group) => normalizeMatchName(group.title) === normalizeMatchName(name)),
  );
  return {
    id: definition.id,
    kind: "builtin",
    name: definition.name,
    keys,
    groups,
    missingProjectNames,
    isOverridden: false,
    isAvailable: keys.length > 0,
  };
}

export function resolveSavedSidebarSpace(
  space: SavedSidebarSpace,
  scopeGroups: readonly SidebarProjectSnapshot[],
): ResolvedSidebarSpace {
  const groups = resolveGroupsForStoredKeys(space.projectKeys, scopeGroups);
  const keys = groups.map((group) => group.projectKey);
  return {
    id: space.id,
    kind: "saved",
    name: space.name,
    keys,
    groups,
    missingProjectNames: [],
    isOverridden: false,
    isAvailable: keys.length > 0,
  };
}

export function setBuiltinSidebarSpaceOverride(
  overrides: readonly BuiltinSidebarSpaceOverride[],
  input: {
    readonly id: string;
    readonly projectKeys: readonly string[];
  },
): BuiltinSidebarSpaceOverride[] {
  return [
    ...overrides.filter((override) => override.id !== input.id),
    { id: input.id, projectKeys: uniqueKeys(input.projectKeys) },
  ];
}

export function removeBuiltinSidebarSpaceOverride(
  overrides: readonly BuiltinSidebarSpaceOverride[],
  spaceId: string,
): BuiltinSidebarSpaceOverride[] {
  return overrides.filter((override) => override.id !== spaceId);
}

export function resolveSidebarSpaces(
  savedSpaces: readonly SavedSidebarSpace[],
  scopeGroups: readonly SidebarProjectSnapshot[],
  builtinOverrides: readonly BuiltinSidebarSpaceOverride[] = [],
): {
  readonly all: ResolvedSidebarSpace;
  readonly builtins: readonly ResolvedSidebarSpace[];
  readonly saved: readonly ResolvedSidebarSpace[];
} {
  return {
    all: resolveAllProjectsSpace(),
    builtins: BUILTIN_SIDEBAR_SPACES.map((definition) =>
      resolveBuiltinSidebarSpace(
        definition,
        scopeGroups,
        builtinOverrides.find((override) => override.id === definition.id),
      ),
    ),
    saved: savedSpaces.map((space) => resolveSavedSidebarSpace(space, scopeGroups)),
  };
}

export function sameSidebarScopeKeys(left: readonly string[], right: readonly string[]): boolean {
  const a = uniqueKeys(left).toSorted();
  const b = uniqueKeys(right).toSorted();
  return a.length === b.length && a.every((key, index) => key === b[index]);
}

/**
 * The space the bar shows open: the smallest one holding the whole selection. `preferredId` breaks
 * ties between spaces that share projects.
 */
export function resolveOpenSidebarSpace(
  spaces: readonly ResolvedSidebarSpace[],
  scopeKeys: readonly string[],
  preferredId: string | null,
): ResolvedSidebarSpace | null {
  if (scopeKeys.length === 0) return null;
  const holding = spaces.filter((space) => scopeKeys.every((key) => space.keys.includes(key)));
  return (
    holding.find((space) => space.id === preferredId) ??
    holding.toSorted((a, b) => a.keys.length - b.keys.length)[0] ??
    null
  );
}

export function sidebarSpaceNameError(input: {
  readonly name: string;
  readonly spaces: readonly SavedSidebarSpace[];
  readonly editingId?: string | null | undefined;
}): string | null {
  const normalized = normalizeSidebarSpaceName(input.name);
  if (normalized.length === 0) return "Enter a name.";
  if ([...normalized].length > SIDEBAR_SPACE_NAME_MAX_LENGTH) {
    return `Use up to ${SIDEBAR_SPACE_NAME_MAX_LENGTH} characters.`;
  }
  const key = normalizeMatchName(normalized);
  if (RESERVED_SPACE_NAMES.some((name) => normalizeMatchName(name) === key)) {
    return "That name is reserved.";
  }
  if (
    input.spaces.some(
      (space) => space.id !== input.editingId && normalizeMatchName(space.name) === key,
    )
  ) {
    return "A space with that name already exists.";
  }
  return null;
}

export function createSavedSidebarSpace(input: {
  readonly id: string;
  readonly name: string;
  readonly projectKeys: readonly string[];
}): SavedSidebarSpace {
  return {
    id: input.id,
    name: normalizeSidebarSpaceName(input.name),
    projectKeys: uniqueKeys(input.projectKeys),
  };
}
