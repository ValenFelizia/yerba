/* oxlint-disable t3code/no-untranslated-copy -- The copy is English only: T3 Code's catalogs do not cover it. */
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import {
  EllipsisIcon,
  FolderIcon,
  ImageIcon,
  ImageOffIcon,
  LayersIcon,
  ListChecksIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useGT } from "gt-react";
import { useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { getLocalStorageItem, useLocalStorage } from "~/hooks/useLocalStorage";
import { cn, randomUUID } from "~/lib/utils";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import {
  DEFAULT_SIDEBAR_SPACE_LOGOS,
  SIDEBAR_SPACE_LOGOS_STORAGE_KEY,
  SidebarSpaceLogoRecordsSchema,
  normalizeSidebarSpaceLogoFile,
  removeSidebarSpaceLogo,
  resolveSidebarSpaceLogo,
  restoreSidebarSpaceDefaultLogo,
  setSidebarSpaceCustomLogo,
  type SidebarSpaceLogoRecord,
} from "./sidebarSpaceLogos";
import {
  BuiltinSidebarSpaceOverridesSchema,
  SIDEBAR_SPACE_NAME_MAX_LENGTH,
  SIDEBAR_SPACE_OVERRIDES_STORAGE_KEY,
  SIDEBAR_SPACES_STORAGE_KEY,
  SavedSidebarSpacesSchema,
  createSavedSidebarSpace,
  normalizeSidebarSpaceName,
  removeBuiltinSidebarSpaceOverride,
  resolveOpenSidebarSpace,
  resolveSidebarSpaces,
  sameSidebarScopeKeys,
  setBuiltinSidebarSpaceOverride,
  sidebarSpaceNameError,
  type BuiltinSidebarSpaceOverride,
  type ResolvedSidebarSpace,
  type SavedSidebarSpace,
} from "./sidebarSpaces";
import { textDirection } from "~/textDirection";
import { ProjectFavicon } from "~/components/ProjectFavicon";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemDetail,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { LOCAL_BAR_STYLE, type LocalBarStyle } from "../localConfig";
import { GlowTile } from "./GlowTile";
import { ProjectMenu, type ProjectMenuActions } from "./ProjectMenu";
import { StatusGlyph, StatusTile } from "./StatusTile";
import { countStatuses, entriesOf, topMark } from "./statusEntries";
import type { SpacesBarState } from "./useSpacesBar";
import { SidebarMenuButton } from "~/components/ui/sidebar";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { toastManager } from "~/components/ui/toast";

const EMPTY_SAVED_SPACES: ReadonlyArray<SavedSidebarSpace> = [];
const EMPTY_BUILTIN_OVERRIDES: ReadonlyArray<BuiltinSidebarSpaceOverride> = [];
const EMPTY_LOGO_RECORDS: ReadonlyArray<SidebarSpaceLogoRecord> = [];

type SpaceDialogState =
  | { readonly kind: "save"; readonly name: string; readonly projectKeys: readonly string[] }
  | { readonly kind: "rename"; readonly spaceId: string; readonly name: string }
  | {
      readonly kind: "membership";
      readonly spaceId: string;
      readonly selectedKeys: readonly string[];
    };

export interface SpacesBarProps {
  readonly state: SpacesBarState;
  readonly scopeGroups: readonly SidebarProjectSnapshot[];
  readonly projectScopeKeys: readonly string[];
  readonly onSetProjectScopeKeys: (keys: readonly string[]) => void;
  readonly onToggleProjectScopeKey: (key: string) => void;
  readonly onOpenProjectSettings: (project: SidebarProjectSnapshot) => void;
  readonly onOpenAddProject: () => void;
  readonly projectActions: ProjectMenuActions;
  readonly onFocus: () => void;
  readonly barStyle?: LocalBarStyle;
}

function uniqueKeys(keys: readonly string[]): string[] {
  return [...new Set(keys)];
}

function TooltipLabel({ title, description }: { title: string; description: string }) {
  return (
    <span className="flex max-w-64 flex-col gap-0.5 text-left">
      <span className="font-medium">{title}</span>
      <span className="text-muted-foreground">{description}</span>
    </span>
  );
}

/** Tells apart projects that share a name, by machine or else by folder. */
function tileName(project: SidebarProjectSnapshot, projects: readonly SidebarProjectSnapshot[]) {
  const namesakes = projects.filter((other) => other.displayName === project.displayName);
  if (namesakes.length < 2) return project.displayName;
  const machines = (group: SidebarProjectSnapshot) =>
    [...new Set(group.memberProjects.flatMap((member) => member.environmentLabel ?? []))].join(
      ", ",
    );
  const own = machines(project);
  const unique = own !== "" && namesakes.filter((other) => machines(other) === own).length === 1;
  return `${project.displayName} · ${unique ? own : project.workspaceRoot}`;
}

// Horizontal input scrolls natively; a vertical mouse wheel is translated.
function scrollWithWheel(strip: HTMLDivElement) {
  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    if (strip.scrollWidth <= strip.clientWidth) return;
    let delta = event.deltaY;
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
    if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) delta *= strip.clientWidth;
    strip.scrollLeft += delta;
    event.preventDefault();
  };
  // React's onWheel is passive, so it cannot keep the wheel from scrolling anything else.
  strip.addEventListener("wheel", onWheel, { passive: false });
  return () => strip.removeEventListener("wheel", onWheel);
}

function SpaceIcon({
  space,
  logoSrc,
  size = "strip",
}: {
  space: ResolvedSidebarSpace;
  logoSrc: string | null;
  size?: "strip" | "large" | "menu";
}) {
  const iconSize = size === "large" ? "size-7" : size === "strip" ? "size-6" : "size-4";
  if (space.kind === "all") {
    return (
      <LayersIcon
        className={size === "large" ? "size-5" : size === "strip" ? "size-4.5" : "size-4"}
        aria-hidden
      />
    );
  }
  if (logoSrc !== null) {
    return (
      <img
        src={logoSrc}
        alt=""
        aria-hidden
        draggable={false}
        data-space-logo={space.id}
        className={cn(
          "shrink-0 rounded-md object-contain",
          iconSize,
          size === "menu" && "rounded-sm",
        )}
      />
    );
  }
  const group = space.groups[0];
  if (group !== undefined) {
    return (
      <ProjectFavicon
        project={group}
        fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
        className={cn(iconSize, "shrink-0")}
      />
    );
  }
  return <FolderIcon className={size === "menu" ? "size-4" : "size-5"} aria-hidden />;
}

/**
 * Spaces on one level, their projects on the next, in a single row. The open space shows its projects
 * beside it. Projects outside every space follow, so without spaces this is a plain project bar.
 */
export function SpacesBar({
  state,
  scopeGroups,
  projectScopeKeys: currentScopeKeys,
  onSetProjectScopeKeys,
  onToggleProjectScopeKey,
  onOpenProjectSettings,
  onOpenAddProject,
  projectActions,
  onFocus,
  barStyle = LOCAL_BAR_STYLE,
}: SpacesBarProps) {
  const gt = useGT();
  const { entries, pendingCount, pendingOnly, togglePendingOnly } = state;
  const [lastSpaceId, setLastSpaceId] = useState<string | null>(null);
  const [savedSpaces, setSavedSpaces] = useLocalStorage(
    SIDEBAR_SPACES_STORAGE_KEY,
    EMPTY_SAVED_SPACES,
    SavedSidebarSpacesSchema,
  );
  const [builtinOverrides, setBuiltinOverrides] = useLocalStorage(
    SIDEBAR_SPACE_OVERRIDES_STORAGE_KEY,
    EMPTY_BUILTIN_OVERRIDES,
    BuiltinSidebarSpaceOverridesSchema,
  );
  const [logoRecords, setLogoRecords] = useLocalStorage(
    SIDEBAR_SPACE_LOGOS_STORAGE_KEY,
    EMPTY_LOGO_RECORDS,
    SidebarSpaceLogoRecordsSchema,
  );
  const [projectMenu, setProjectMenu] = useState<{
    readonly projectKey: string;
    readonly position: { readonly x: number; readonly y: number };
  } | null>(null);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<SpaceDialogState | null>(null);
  const inputId = useId();
  const errorId = useId();
  const membershipLabelId = useId();
  const logoFileInputRef = useRef<HTMLInputElement>(null);
  const logoTargetSpaceRef = useRef<string | null>(null);

  const resolved = resolveSidebarSpaces(savedSpaces, scopeGroups, builtinOverrides);
  const logoFor = (spaceId: string) =>
    resolveSidebarSpaceLogo({
      spaceId,
      records: logoRecords,
      defaultSrc: DEFAULT_SIDEBAR_SPACE_LOGOS[spaceId],
    });
  const scopeGroupKeys = new Set(scopeGroups.map((group) => group.projectKey));
  const canSaveCurrentScope = currentScopeKeys.length > 0;

  const editingSavedSpace =
    dialog !== null && dialog.kind !== "save"
      ? (savedSpaces.find((space) => space.id === dialog.spaceId) ?? null)
      : null;
  const editingBuiltinSpace =
    dialog !== null && dialog.kind !== "save"
      ? (resolved.builtins.find((space) => space.id === dialog.spaceId) ?? null)
      : null;
  const editingSpace = editingSavedSpace ?? editingBuiltinSpace;
  const dialogOpen = dialog !== null && (dialog.kind === "save" || editingSpace !== null);
  const dialogNameError =
    dialog?.kind === "save" || dialog?.kind === "rename"
      ? sidebarSpaceNameError({
          name: dialog.name,
          spaces: savedSpaces,
          editingId: dialog.kind === "rename" ? dialog.spaceId : null,
        })
      : null;

  const membershipSelected = dialog?.kind === "membership" ? uniqueKeys(dialog.selectedKeys) : [];
  const membershipHasAvailable = membershipSelected.some((key) => scopeGroupKeys.has(key));
  const membershipStaleCount = membershipSelected.filter((key) => !scopeGroupKeys.has(key)).length;

  const dialogTitle =
    dialog?.kind === "save"
      ? "Save space"
      : dialog?.kind === "rename"
        ? "Rename space"
        : "Choose projects";
  const dialogDescription =
    dialog?.kind === "save"
      ? "Save the current project selection under a name."
      : dialog?.kind === "rename"
        ? "Change the name shown for this space."
        : `Choose which projects belong to "${editingSpace?.name ?? ""}".`;
  const dialogSubmitLabel =
    dialog?.kind === "save" ? "Save" : dialog?.kind === "rename" ? "Rename" : "Save";
  const dialogSubmitDisabled =
    dialog?.kind === "membership" ? !membershipHasAvailable : dialogNameError !== null;

  function persistSpaces(
    update: (current: ReadonlyArray<SavedSidebarSpace>) => ReadonlyArray<SavedSidebarSpace>,
  ): boolean {
    let written: ReadonlyArray<SavedSidebarSpace> | undefined;
    setSavedSpaces((current) => {
      const next = update(current);
      written = next;
      return next;
    });
    try {
      if (
        written !== undefined &&
        JSON.stringify(
          getLocalStorageItem(SIDEBAR_SPACES_STORAGE_KEY, SavedSidebarSpacesSchema),
        ) === JSON.stringify(written)
      ) {
        return true;
      }
    } catch {
      // A browser policy can deny reads as well as writes.
    }
    toastManager.add({
      type: "error",
      title: "Could not save the space",
      description: "Local storage is unavailable or full.",
    });
    return false;
  }

  function persistBuiltinOverrides(
    update: (
      current: ReadonlyArray<BuiltinSidebarSpaceOverride>,
    ) => ReadonlyArray<BuiltinSidebarSpaceOverride>,
  ): boolean {
    let written: ReadonlyArray<BuiltinSidebarSpaceOverride> | undefined;
    setBuiltinOverrides((current) => {
      const next = update(current);
      written = next;
      return next;
    });
    try {
      if (
        written !== undefined &&
        JSON.stringify(
          getLocalStorageItem(
            SIDEBAR_SPACE_OVERRIDES_STORAGE_KEY,
            BuiltinSidebarSpaceOverridesSchema,
          ),
        ) === JSON.stringify(written)
      ) {
        return true;
      }
    } catch {
      // A browser policy can deny reads as well as writes.
    }
    toastManager.add({
      type: "error",
      title: "Could not save the space",
      description: "Local storage is unavailable or full.",
    });
    return false;
  }

  function persistLogoRecords(
    update: (
      current: ReadonlyArray<SidebarSpaceLogoRecord>,
    ) => ReadonlyArray<SidebarSpaceLogoRecord>,
  ): boolean {
    let written: ReadonlyArray<SidebarSpaceLogoRecord> | undefined;
    setLogoRecords((current) => {
      const next = update(current);
      written = next;
      return next;
    });
    try {
      if (
        written !== undefined &&
        JSON.stringify(
          getLocalStorageItem(SIDEBAR_SPACE_LOGOS_STORAGE_KEY, SidebarSpaceLogoRecordsSchema),
        ) === JSON.stringify(written)
      ) {
        return true;
      }
    } catch {
      // A browser policy can deny reads as well as writes.
    }
    toastManager.add({
      type: "error",
      title: "Could not save the logo",
      description: "Local storage is unavailable or full.",
    });
    return false;
  }

  function requestLogoUpload(space: ResolvedSidebarSpace) {
    logoTargetSpaceRef.current = space.id;
    logoFileInputRef.current?.click();
  }

  async function handleLogoFileChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const spaceId = logoTargetSpaceRef.current;
    const file = input.files?.[0] ?? null;
    logoTargetSpaceRef.current = null;
    input.value = "";
    if (spaceId === null || file === null) return;
    const space = [...resolved.builtins, ...resolved.saved].find(
      (candidate) => candidate.id === spaceId,
    );
    try {
      const image = await normalizeSidebarSpaceLogoFile(file);
      if (!persistLogoRecords((current) => setSidebarSpaceCustomLogo(current, spaceId, image))) {
        return;
      }
      toastManager.add({
        type: "success",
        title: "Logo updated",
        description: space ? `Saved the image for "${space.name}".` : undefined,
      });
    } catch (error) {
      toastManager.add({
        type: "error",
        title: "Could not use the image",
        description: error instanceof Error ? error.message : "The file is not a valid image.",
      });
    }
  }

  function removeLogo(space: ResolvedSidebarSpace) {
    if (!persistLogoRecords((current) => removeSidebarSpaceLogo(current, space.id))) return;
    toastManager.add({
      type: "success",
      title: `Removed the logo of "${space.name}"`,
      description: "It shows its fallback icon.",
    });
  }

  function restoreLogo(space: ResolvedSidebarSpace) {
    if (!persistLogoRecords((current) => restoreSidebarSpaceDefaultLogo(current, space.id))) return;
    toastManager.add({
      type: "success",
      title: "Logo reset",
      description: DEFAULT_SIDEBAR_SPACE_LOGOS[space.id]
        ? `"${space.name}" is back to its default logo.`
        : `"${space.name}" is back to its fallback icon.`,
    });
  }

  function selectSpace(space: ResolvedSidebarSpace) {
    if (space.kind === "all") {
      onSetProjectScopeKeys([]);
      return;
    }
    if (!space.isAvailable) {
      toastManager.add({
        type: "warning",
        title: `No projects available for ${space.name}`,
        description:
          space.kind === "builtin"
            ? `Add a project named ${space.missingProjectNames.join(" or ")} to use this space.`
            : "The projects saved in this space are no longer available. Edit it from the spaces menu.",
      });
      return;
    }
    setLastSpaceId(space.id);
    // Never pass an empty array here: for the native scope, [] means "all projects".
    onSetProjectScopeKeys(space.keys);
  }

  function openSaveDialog() {
    if (!canSaveCurrentScope) {
      toastManager.add({
        type: "info",
        title: "No selection to save",
        description: "Choose one or more projects and try again.",
      });
      return;
    }
    setDialog({ kind: "save", name: "", projectKeys: uniqueKeys(currentScopeKeys) });
  }

  function openRenameDialog(space: ResolvedSidebarSpace) {
    setDialog({ kind: "rename", spaceId: space.id, name: space.name });
  }

  function openMembershipDialog(space: ResolvedSidebarSpace) {
    const storedKeys =
      space.kind === "builtin"
        ? (builtinOverrides.find((override) => override.id === space.id)?.projectKeys ?? space.keys)
        : (savedSpaces.find((candidate) => candidate.id === space.id)?.projectKeys ?? space.keys);
    setDialog({
      kind: "membership",
      spaceId: space.id,
      selectedKeys: uniqueKeys(storedKeys),
    });
  }

  function toggleMembershipKey(key: string, checked: boolean) {
    setDialog((current) => {
      if (current?.kind !== "membership") return current;
      const nextKeys = checked
        ? uniqueKeys([...current.selectedKeys, key])
        : current.selectedKeys.filter((candidate) => candidate !== key);
      return { ...current, selectedKeys: nextKeys };
    });
  }

  function updateMembershipFromCurrent(space: ResolvedSidebarSpace) {
    if (!canSaveCurrentScope) {
      toastManager.add({
        type: "info",
        title: "No current selection",
        description: "Choose one or more projects and try again.",
      });
      return;
    }
    const stored =
      space.kind === "builtin"
        ? persistBuiltinOverrides((current) =>
            setBuiltinSidebarSpaceOverride(current, {
              id: space.id,
              projectKeys: currentScopeKeys,
            }),
          )
        : persistSpaces((current) =>
            current.map((saved) =>
              saved.id === space.id
                ? { ...saved, projectKeys: uniqueKeys(currentScopeKeys) }
                : saved,
            ),
          );
    if (!stored) {
      return;
    }
    toastManager.add({
      type: "success",
      title: `Updated "${space.name}"`,
      description: "The space now uses the current project selection.",
    });
  }

  function resetBuiltinSpace(space: ResolvedSidebarSpace) {
    if (
      !persistBuiltinOverrides((current) => removeBuiltinSidebarSpaceOverride(current, space.id))
    ) {
      return;
    }
    toastManager.add({
      type: "success",
      title: `Reset "${space.name}"`,
      description: "It is back to its original projects.",
    });
  }

  function deleteSpace(space: ResolvedSidebarSpace) {
    if (!persistSpaces((current) => current.filter((saved) => saved.id !== space.id))) return;
    persistLogoRecords((current) => current.filter((record) => record.id !== space.id));
    toastManager.add({
      type: "success",
      title: `Deleted "${space.name}"`,
      description: "The current project selection did not change.",
    });
  }

  function handleDialogSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog) return;
    if (dialog.kind === "save") {
      const error = sidebarSpaceNameError({ name: dialog.name, spaces: savedSpaces });
      if (error !== null) return;
      const created = createSavedSidebarSpace({
        id: randomUUID(),
        name: dialog.name,
        projectKeys: dialog.projectKeys,
      });
      if (!persistSpaces((current) => [...current, created])) return;
      setDialog(null);
      toastManager.add({
        type: "success",
        title: `Saved "${created.name}"`,
        description: "It is now in the spaces bar on this device.",
      });
      return;
    }
    if (dialog.kind === "rename") {
      const error = sidebarSpaceNameError({
        name: dialog.name,
        spaces: savedSpaces,
        editingId: dialog.spaceId,
      });
      if (error !== null) return;
      if (!savedSpaces.some((space) => space.id === dialog.spaceId)) {
        setDialog(null);
        toastManager.add({
          type: "warning",
          title: "That space no longer exists",
          description: "The new name was not saved.",
        });
        return;
      }
      const name = normalizeSidebarSpaceName(dialog.name);
      if (
        !persistSpaces((current) =>
          current.map((space) => (space.id === dialog.spaceId ? { ...space, name } : space)),
        )
      ) {
        return;
      }
      setDialog(null);
      toastManager.add({
        type: "success",
        title: `Renamed the space to "${name}"`,
      });
      return;
    }
    const selectedKeys = uniqueKeys(dialog.selectedKeys);
    if (!selectedKeys.some((key) => scopeGroupKeys.has(key))) return;
    if (editingBuiltinSpace !== null) {
      if (
        !persistBuiltinOverrides((current) =>
          setBuiltinSidebarSpaceOverride(current, {
            id: editingBuiltinSpace.id,
            projectKeys: selectedKeys,
          }),
        )
      ) {
        return;
      }
      setDialog(null);
      toastManager.add({
        type: "success",
        title: "Space projects updated",
      });
      return;
    }
    if (editingSavedSpace === null) {
      setDialog(null);
      toastManager.add({
        type: "warning",
        title: "That space no longer exists",
        description: "The chosen projects were not saved.",
      });
      return;
    }
    if (
      !persistSpaces((current) =>
        current.map((space) =>
          space.id === dialog.spaceId ? { ...space, projectKeys: selectedKeys } : space,
        ),
      )
    ) {
      return;
    }
    setDialog(null);
    toastManager.add({
      type: "success",
      title: "Space projects updated",
    });
  }

  const spaces = [...resolved.builtins, ...resolved.saved];
  const openSpace = resolveOpenSidebarSpace(spaces, currentScopeKeys, lastSpaceId);
  const spacedKeys = new Set(spaces.flatMap((space) => space.keys));
  const looseGroups = scopeGroups.filter((group) => !spacedKeys.has(group.projectKey));

  const glowing = barStyle === "glow";
  const Tile = glowing ? GlowTile : StatusTile;
  const menuGroup = scopeGroups.find((group) => group.projectKey === projectMenu?.projectKey);

  const renderSpaceTile = (space: ResolvedSidebarSpace) => {
    const isAll = space.kind === "all";
    const selected = isAll
      ? currentScopeKeys.length === 0
      : openSpace?.id === space.id && sameSidebarScopeKeys(space.keys, currentScopeKeys);
    const spaceEntries = entriesOf(entries, isAll ? null : space.groups);
    // Its projects show their own marks beside it, so a total would only repeat them.
    const isOpen = openSpace?.id === space.id && space.groups.length > 1;
    return (
      <Tile
        key={space.id}
        name={isAll ? gt`All projects` : space.name}
        statuses={countStatuses(spaceEntries)}
        selected={selected}
        mark={selected || isAll || isOpen ? null : topMark(spaceEntries)}
        quiet={isOpen}
        hint={space.isAvailable ? null : "No projects available"}
        onClick={() => {
          if (selected) onSetProjectScopeKeys([]);
          else selectSpace(space);
        }}
      >
        <SpaceIcon
          space={space}
          logoSrc={logoFor(space.id).src}
          size={glowing ? "large" : "strip"}
        />
      </Tile>
    );
  };

  const renderProjectTile = (
    group: SidebarProjectSnapshot,
    parent: ResolvedSidebarSpace | null,
  ) => {
    const key = group.projectKey;
    // With its whole space selected, the space is what stands out, not each project.
    const wholeSpace = parent !== null && sameSidebarScopeKeys(parent.keys, currentScopeKeys);
    const selected = !wholeSpace && currentScopeKeys.includes(key);
    const projectEntries = entriesOf(entries, [group]);
    return (
      <Tile
        key={key}
        name={tileName(group, scopeGroups)}
        statuses={countStatuses(projectEntries)}
        selected={selected}
        // The list below already shows the threads of a chosen project.
        mark={selected ? null : topMark(projectEntries)}
        // Inside a space the name would push the space itself out of view. The tooltip has it.
        showName={selected && parent === null}
        onClick={(event) => {
          if (event.shiftKey) onToggleProjectScopeKey(key);
          else if (selected && currentScopeKeys.length === 1) {
            onSetProjectScopeKeys(parent?.keys ?? []);
          } else {
            if (parent !== null) setLastSpaceId(parent.id);
            onSetProjectScopeKeys([key]);
          }
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          if (!glowing) {
            onOpenProjectSettings(group);
            return;
          }
          setProjectMenu({ projectKey: key, position: { x: event.clientX, y: event.clientY } });
          setProjectMenuOpen(true);
        }}
      >
        <ProjectFavicon
          project={group}
          fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
          className={glowing ? "size-7" : "size-6"}
          defer
        />
      </Tile>
    );
  };

  const renderSpace = (space: ResolvedSidebarSpace) =>
    openSpace?.id === space.id && space.groups.length > 1 ? (
      <div
        key={space.id}
        role="group"
        aria-label={space.name}
        data-open-space={space.id}
        className="flex shrink-0 gap-0.5 rounded-lg bg-sidebar-row-hover/60"
      >
        {renderSpaceTile(space)}
        {space.groups.map((group) => renderProjectTile(group, space))}
      </div>
    ) : (
      renderSpaceTile(space)
    );

  const renderSpaceManageItem = (space: ResolvedSidebarSpace) => {
    const isBuiltin = space.kind === "builtin";
    const logo = logoFor(space.id);
    return (
      <MenuSub key={space.id}>
        <MenuSubTrigger>
          <SpaceIcon space={space} logoSrc={logo.src} size="menu" />
          <span className="min-w-0 flex-1 truncate" dir={textDirection(space.name)}>
            {space.name}
          </span>
        </MenuSubTrigger>
        <MenuSubPopup className="w-56">
          <MenuItem onClick={() => requestLogoUpload(space)}>
            <ImageIcon aria-hidden />
            <MenuItemLabel>
              {logo.source === "none" ? "Choose image…" : "Replace image…"}
            </MenuItemLabel>
          </MenuItem>
          {logo.canRemove ? (
            <MenuItem onClick={() => removeLogo(space)}>
              <ImageOffIcon aria-hidden />
              <MenuItemLabel>Remove image</MenuItemLabel>
            </MenuItem>
          ) : null}
          {logo.canRestore ? (
            <MenuItem onClick={() => restoreLogo(space)}>
              <RotateCcwIcon aria-hidden />
              <MenuItemLabel>Reset logo</MenuItemLabel>
            </MenuItem>
          ) : null}
          <MenuSeparator />
          {isBuiltin ? null : (
            <MenuItem onClick={() => openRenameDialog(space)}>
              <PencilIcon aria-hidden />
              <MenuItemLabel>Rename…</MenuItemLabel>
            </MenuItem>
          )}
          <MenuItem onClick={() => openMembershipDialog(space)}>
            <ListChecksIcon aria-hidden />
            <MenuItemLabel>Choose projects…</MenuItemLabel>
          </MenuItem>
          <MenuItem
            disabled={!canSaveCurrentScope}
            onClick={() => updateMembershipFromCurrent(space)}
          >
            <RefreshCwIcon aria-hidden />
            <MenuItemLabel>Use current selection</MenuItemLabel>
          </MenuItem>
          {isBuiltin ? (
            space.isOverridden ? (
              <>
                <MenuSeparator />
                <MenuItem onClick={() => resetBuiltinSpace(space)}>
                  <RotateCcwIcon aria-hidden />
                  <MenuItemLabel>Reset space</MenuItemLabel>
                </MenuItem>
              </>
            ) : null
          ) : (
            <>
              <MenuSeparator />
              <MenuItem variant="destructive" onClick={() => deleteSpace(space)}>
                <Trash2Icon aria-hidden />
                <MenuItemLabel>Delete space</MenuItemLabel>
              </MenuItem>
            </>
          )}
        </MenuSubPopup>
      </MenuSub>
    );
  };

  return (
    <>
      <input
        ref={logoFileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="space-logo-file-input"
        onChange={(event) => {
          void handleLogoFileChange(event);
        }}
      />
      <div
        role="group"
        aria-label={gt`Projects`}
        className="flex min-w-0 items-center gap-0.5 pt-1"
        onFocus={onFocus}
      >
        {renderSpaceTile(resolved.all)}
        <div
          ref={scrollWithWheel}
          data-testid="spaces-bar-strip"
          className="flex min-w-0 flex-1 scroll-pe-5 gap-0.5 overflow-x-auto overscroll-x-contain py-1 pe-5 [mask-image:linear-gradient(to_right,black_calc(100%-1.25rem),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {spaces.map(renderSpace)}
          {looseGroups.map((group) => renderProjectTile(group, null))}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Menu>
            <SharedTooltipTrigger
              render={
                <MenuTrigger
                  render={
                    <SidebarMenuButton
                      type="button"
                      size="icon"
                      aria-label="Manage spaces"
                      className="relative size-7 shrink-0"
                    />
                  }
                />
              }
              label={
                <TooltipLabel
                  title="Manage spaces"
                  description="Add projects and create or edit spaces."
                />
              }
              side="bottom"
            >
              <EllipsisIcon className="size-4" aria-hidden />
            </SharedTooltipTrigger>
            <MenuPopup align="end" className="w-60">
              <MenuCheckboxItem
                closeOnClick
                checked={pendingOnly}
                disabled={pendingCount === 0}
                onCheckedChange={togglePendingOnly}
              >
                <MenuItemLabel>Only pending</MenuItemLabel>
                <MenuItemDetail>{pendingCount}</MenuItemDetail>
              </MenuCheckboxItem>
              <MenuSeparator />
              <MenuGroup>
                <MenuItem onClick={onOpenAddProject}>
                  <PlusIcon aria-hidden />
                  <MenuItemLabel>{gt`Add project`}</MenuItemLabel>
                </MenuItem>
                <MenuItem onClick={openSaveDialog}>
                  <LayersIcon aria-hidden />
                  <MenuItemLabel>Save selection as space…</MenuItemLabel>
                </MenuItem>
                <MenuSeparator />
                <MenuGroupLabel>Spaces</MenuGroupLabel>
                {spaces.length === 0 ? (
                  <p className="px-2 pb-1.5 text-xs leading-relaxed text-muted-foreground">
                    Shift+click several projects and save them as a space.
                  </p>
                ) : (
                  spaces.map(renderSpaceManageItem)
                )}
              </MenuGroup>
            </MenuPopup>
          </Menu>
        </div>
      </div>
      {projectMenu && menuGroup ? (
        <ProjectMenu
          project={menuGroup}
          name={tileName(menuGroup, scopeGroups)}
          statuses={countStatuses(entriesOf(entries, [menuGroup]))}
          position={projectMenu.position}
          open={projectMenuOpen}
          onOpenChange={setProjectMenuOpen}
          actions={projectActions}
          onOpenSettings={onOpenProjectSettings}
        />
      ) : null}
      {pendingOnly ? (
        <button
          type="button"
          onClick={togglePendingOnly}
          className="mt-0.5 flex h-6 w-fit cursor-pointer items-center gap-1.5 rounded-md bg-sidebar-row-hover px-2 text-xs text-sidebar-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <StatusGlyph mark="pending" />
          Only pending
          <XIcon className="size-3 text-sidebar-muted-foreground" aria-hidden />
          <span className="sr-only">: remove filter</span>
        </button>
      ) : null}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
      >
        <DialogPopup>
          <form className="flex min-h-0 flex-col" onSubmit={handleDialogSubmit}>
            <DialogHeader>
              <DialogTitle>{dialogTitle}</DialogTitle>
              <DialogDescription>{dialogDescription}</DialogDescription>
            </DialogHeader>
            <DialogPanel>
              {dialog?.kind === "save" ? (
                <div className="flex flex-col gap-2">
                  <Label htmlFor={inputId}>Space name</Label>
                  <Input
                    id={inputId}
                    dir="auto"
                    autoFocus
                    value={dialog.name}
                    maxLength={SIDEBAR_SPACE_NAME_MAX_LENGTH}
                    placeholder="My space"
                    aria-invalid={Boolean(dialog.name && dialogNameError)}
                    aria-describedby={dialogNameError && dialog.name ? errorId : undefined}
                    onChange={(event) =>
                      setDialog((current) =>
                        current?.kind === "save"
                          ? { ...current, name: event.target.value }
                          : current,
                      )
                    }
                  />
                  {dialogNameError && dialog.name ? (
                    <p id={errorId} className="text-sm text-destructive-foreground">
                      {dialogNameError}
                    </p>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    Included projects:{" "}
                    {dialog.projectKeys
                      .map(
                        (key) => scopeGroups.find((group) => group.projectKey === key)?.displayName,
                      )
                      .filter((name): name is string => name !== undefined)
                      .join(", ") || `${dialog.projectKeys.length} project(s)`}
                  </p>
                </div>
              ) : null}
              {dialog?.kind === "rename" ? (
                <div className="flex flex-col gap-2">
                  <Label htmlFor={inputId}>Space name</Label>
                  <Input
                    id={inputId}
                    dir="auto"
                    autoFocus
                    value={dialog.name}
                    maxLength={SIDEBAR_SPACE_NAME_MAX_LENGTH}
                    placeholder="My space"
                    aria-invalid={Boolean(dialog.name && dialogNameError)}
                    aria-describedby={dialogNameError && dialog.name ? errorId : undefined}
                    onChange={(event) =>
                      setDialog((current) =>
                        current?.kind === "rename"
                          ? { ...current, name: event.target.value }
                          : current,
                      )
                    }
                  />
                  {dialogNameError && dialog.name ? (
                    <p id={errorId} className="text-sm text-destructive-foreground">
                      {dialogNameError}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {dialog?.kind === "membership" ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label id={membershipLabelId}>Projects</Label>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={!canSaveCurrentScope}
                      onClick={() =>
                        setDialog((current) =>
                          current?.kind === "membership"
                            ? { ...current, selectedKeys: uniqueKeys(currentScopeKeys) }
                            : current,
                        )
                      }
                    >
                      Use current selection
                    </Button>
                  </div>
                  <ul
                    aria-labelledby={membershipLabelId}
                    className="flex max-h-64 flex-col gap-0.5 overflow-y-auto rounded-md border border-border p-1.5"
                  >
                    {scopeGroups.map((group) => {
                      const checked = dialog.selectedKeys.includes(group.projectKey);
                      return (
                        <li key={group.projectKey}>
                          <label className="flex cursor-pointer items-center gap-2 rounded-sm px-1.5 py-1 text-sm hover:bg-accent/50">
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(value) =>
                                toggleMembershipKey(group.projectKey, value === true)
                              }
                              aria-label={group.displayName}
                            />
                            <ProjectFavicon
                              project={group}
                              fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
                              className="size-4 shrink-0"
                              defer
                            />
                            <span
                              className="min-w-0 flex-1 truncate"
                              dir={textDirection(group.displayName)}
                            >
                              {group.displayName}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                    {scopeGroups.length === 0 ? (
                      <li className="px-1.5 py-2 text-xs text-muted-foreground">
                        No projects available.
                      </li>
                    ) : null}
                  </ul>
                  {membershipStaleCount > 0 ? (
                    <p className="text-xs text-muted-foreground">
                      {membershipStaleCount}{" "}
                      {membershipStaleCount === 1
                        ? "saved project is unavailable right now. It stays in the space when you save."
                        : "saved projects are unavailable right now. They stay in the space when you save."}
                    </p>
                  ) : null}
                  {!membershipHasAvailable ? (
                    <p id={errorId} className="text-sm text-destructive-foreground">
                      Choose at least one available project.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </DialogPanel>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={dialogSubmitDisabled}>
                {dialogSubmitLabel}
              </Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>
    </>
  );
}
