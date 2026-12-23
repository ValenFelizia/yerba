/* oxlint-disable t3code/no-untranslated-copy -- Spanish copy is fixed for this personal workspace switcher. */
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
  readonly onFocus: () => void;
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
  size?: "strip" | "menu";
}) {
  const iconSize = size === "strip" ? "size-6" : "size-4";
  if (space.kind === "all") {
    return <LayersIcon className={size === "strip" ? "size-4.5" : "size-4"} aria-hidden />;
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
          size === "strip" ? "size-6" : "size-4 rounded-sm",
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
  return <FolderIcon className={size === "strip" ? "size-5" : "size-4"} aria-hidden />;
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
  onFocus,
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
      ? "Guardar espacio"
      : dialog?.kind === "rename"
        ? "Renombrar espacio"
        : "Elegir proyectos";
  const dialogDescription =
    dialog?.kind === "save"
      ? "Guardá la selección actual del filtro de proyectos con un nombre."
      : dialog?.kind === "rename"
        ? "Cambiá el nombre visible de este espacio."
        : `Elegí qué proyectos forman parte de "${editingSpace?.name ?? ""}".`;
  const dialogSubmitLabel =
    dialog?.kind === "save" ? "Guardar" : dialog?.kind === "rename" ? "Renombrar" : "Guardar";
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
      title: "No se pudo guardar el espacio",
      description: "El almacenamiento local no está disponible o está lleno.",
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
      title: "No se pudo guardar el espacio",
      description: "El almacenamiento local no está disponible o está lleno.",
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
      title: "No se pudo guardar el logo",
      description: "El almacenamiento local no está disponible o está lleno.",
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
        title: "Logo actualizado",
        description: space ? `Se guardó la imagen para "${space.name}".` : undefined,
      });
    } catch (error) {
      toastManager.add({
        type: "error",
        title: "No se pudo usar la imagen",
        description: error instanceof Error ? error.message : "El archivo no es una imagen válida.",
      });
    }
  }

  function removeLogo(space: ResolvedSidebarSpace) {
    if (!persistLogoRecords((current) => removeSidebarSpaceLogo(current, space.id))) return;
    toastManager.add({
      type: "success",
      title: `Logo de "${space.name}" quitado`,
      description: "Se muestra el icono de respaldo.",
    });
  }

  function restoreLogo(space: ResolvedSidebarSpace) {
    if (!persistLogoRecords((current) => restoreSidebarSpaceDefaultLogo(current, space.id))) return;
    toastManager.add({
      type: "success",
      title: "Logo restablecido",
      description: DEFAULT_SIDEBAR_SPACE_LOGOS[space.id]
        ? `"${space.name}" volvió a usar su logo predeterminado.`
        : `"${space.name}" volvió a usar su icono de respaldo.`,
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
        title: `No hay proyectos disponibles para ${space.name}`,
        description:
          space.kind === "builtin"
            ? `Agregá un proyecto llamado ${space.missingProjectNames.join(" o ")} para poder usar este espacio.`
            : "Los proyectos guardados en este espacio ya no están disponibles. Editalo desde el menú de espacios.",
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
        title: "No hay una selección para guardar",
        description: "Elegí uno o más proyectos en el filtro de proyectos y volvé a intentar.",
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
        title: "No hay una selección actual",
        description: "Elegí uno o más proyectos en el filtro de proyectos y volvé a intentar.",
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
      title: `Se actualizó "${space.name}"`,
      description: "El espacio ahora usa la selección actual de proyectos.",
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
      title: `Espacio "${space.name}" restablecido`,
      description: "Volvió a usar sus proyectos iniciales.",
    });
  }

  function deleteSpace(space: ResolvedSidebarSpace) {
    if (!persistSpaces((current) => current.filter((saved) => saved.id !== space.id))) return;
    persistLogoRecords((current) => current.filter((record) => record.id !== space.id));
    toastManager.add({
      type: "success",
      title: `Espacio "${space.name}" eliminado`,
      description: "La selección actual de proyectos no cambió.",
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
        title: `Espacio "${created.name}" guardado`,
        description: "Quedó disponible en la barra de espacios de este dispositivo.",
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
          title: "Ese espacio ya no existe",
          description: "No se guardó el nuevo nombre.",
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
        title: `Espacio renombrado a "${name}"`,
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
        title: "Proyectos del espacio actualizados",
      });
      return;
    }
    if (editingSavedSpace === null) {
      setDialog(null);
      toastManager.add({
        type: "warning",
        title: "Ese espacio ya no existe",
        description: "No se guardaron los proyectos elegidos.",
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
      title: "Proyectos del espacio actualizados",
    });
  }

  const spaces = [...resolved.builtins, ...resolved.saved];
  const openSpace = resolveOpenSidebarSpace(spaces, currentScopeKeys, lastSpaceId);
  const spacedKeys = new Set(spaces.flatMap((space) => space.keys));
  const looseGroups = scopeGroups.filter((group) => !spacedKeys.has(group.projectKey));

  const renderSpaceTile = (space: ResolvedSidebarSpace) => {
    const isAll = space.kind === "all";
    const selected = isAll
      ? currentScopeKeys.length === 0
      : openSpace?.id === space.id && sameSidebarScopeKeys(space.keys, currentScopeKeys);
    const spaceEntries = entriesOf(entries, isAll ? null : space.groups);
    // Its projects show their own marks beside it, so a total would only repeat them.
    const repeats = isAll || (openSpace?.id === space.id && space.groups.length > 1);
    return (
      <StatusTile
        key={space.id}
        name={isAll ? gt`All projects` : space.name}
        statuses={countStatuses(spaceEntries)}
        selected={selected}
        mark={selected || repeats ? null : topMark(spaceEntries)}
        hint={space.isAvailable ? null : "Sin proyectos disponibles"}
        onClick={() => {
          if (selected) onSetProjectScopeKeys([]);
          else selectSpace(space);
        }}
      >
        <SpaceIcon space={space} logoSrc={logoFor(space.id).src} />
      </StatusTile>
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
      <StatusTile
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
          onOpenProjectSettings(group);
        }}
      >
        <ProjectFavicon
          project={group}
          fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
          className="size-6"
          defer
        />
      </StatusTile>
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
              {logo.source === "none" ? "Elegir imagen…" : "Reemplazar imagen…"}
            </MenuItemLabel>
          </MenuItem>
          {logo.canRemove ? (
            <MenuItem onClick={() => removeLogo(space)}>
              <ImageOffIcon aria-hidden />
              <MenuItemLabel>Quitar imagen</MenuItemLabel>
            </MenuItem>
          ) : null}
          {logo.canRestore ? (
            <MenuItem onClick={() => restoreLogo(space)}>
              <RotateCcwIcon aria-hidden />
              <MenuItemLabel>Restablecer logo</MenuItemLabel>
            </MenuItem>
          ) : null}
          <MenuSeparator />
          {isBuiltin ? null : (
            <MenuItem onClick={() => openRenameDialog(space)}>
              <PencilIcon aria-hidden />
              <MenuItemLabel>Renombrar…</MenuItemLabel>
            </MenuItem>
          )}
          <MenuItem onClick={() => openMembershipDialog(space)}>
            <ListChecksIcon aria-hidden />
            <MenuItemLabel>Elegir proyectos…</MenuItemLabel>
          </MenuItem>
          <MenuItem
            disabled={!canSaveCurrentScope}
            onClick={() => updateMembershipFromCurrent(space)}
          >
            <RefreshCwIcon aria-hidden />
            <MenuItemLabel>Usar selección actual</MenuItemLabel>
          </MenuItem>
          {isBuiltin ? (
            space.isOverridden ? (
              <>
                <MenuSeparator />
                <MenuItem onClick={() => resetBuiltinSpace(space)}>
                  <RotateCcwIcon aria-hidden />
                  <MenuItemLabel>Restablecer espacio</MenuItemLabel>
                </MenuItem>
              </>
            ) : null
          ) : (
            <>
              <MenuSeparator />
              <MenuItem variant="destructive" onClick={() => deleteSpace(space)}>
                <Trash2Icon aria-hidden />
                <MenuItemLabel>Eliminar espacio</MenuItemLabel>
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
                      aria-label="Administrar espacios"
                      className="relative size-7 shrink-0"
                    />
                  }
                />
              }
              label={
                <TooltipLabel
                  title="Administrar espacios"
                  description="Agregar proyectos y crear o editar espacios."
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
                <MenuItemLabel>Sólo pendientes</MenuItemLabel>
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
                  <MenuItemLabel>Guardar selección como espacio…</MenuItemLabel>
                </MenuItem>
                <MenuSeparator />
                <MenuGroupLabel>Espacios</MenuGroupLabel>
                {spaces.length === 0 ? (
                  <p className="px-2 pb-1.5 text-xs leading-relaxed text-muted-foreground">
                    Elegí varios proyectos con Shift y guardalos como espacio.
                  </p>
                ) : (
                  spaces.map(renderSpaceManageItem)
                )}
              </MenuGroup>
            </MenuPopup>
          </Menu>
        </div>
      </div>
      {pendingOnly ? (
        <button
          type="button"
          onClick={togglePendingOnly}
          className="mt-0.5 flex h-6 w-fit cursor-pointer items-center gap-1.5 rounded-md bg-sidebar-row-hover px-2 text-xs text-sidebar-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <StatusGlyph mark="pending" />
          Sólo pendientes
          <XIcon className="size-3 text-sidebar-muted-foreground" aria-hidden />
          <span className="sr-only">: quitar filtro</span>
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
                  <Label htmlFor={inputId}>Nombre del espacio</Label>
                  <Input
                    id={inputId}
                    dir="auto"
                    autoFocus
                    value={dialog.name}
                    maxLength={SIDEBAR_SPACE_NAME_MAX_LENGTH}
                    placeholder="Mi espacio"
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
                    Proyectos incluidos:{" "}
                    {dialog.projectKeys
                      .map(
                        (key) => scopeGroups.find((group) => group.projectKey === key)?.displayName,
                      )
                      .filter((name): name is string => name !== undefined)
                      .join(", ") || `${dialog.projectKeys.length} proyecto(s)`}
                  </p>
                </div>
              ) : null}
              {dialog?.kind === "rename" ? (
                <div className="flex flex-col gap-2">
                  <Label htmlFor={inputId}>Nombre del espacio</Label>
                  <Input
                    id={inputId}
                    dir="auto"
                    autoFocus
                    value={dialog.name}
                    maxLength={SIDEBAR_SPACE_NAME_MAX_LENGTH}
                    placeholder="Mi espacio"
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
                    <Label id={membershipLabelId}>Proyectos</Label>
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
                      Usar selección actual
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
                        No hay proyectos disponibles.
                      </li>
                    ) : null}
                  </ul>
                  {membershipStaleCount > 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Hay {membershipStaleCount}{" "}
                      {membershipStaleCount === 1
                        ? "proyecto guardado que no está disponible"
                        : "proyectos guardados que no están disponibles"}{" "}
                      ahora. Se conservarán al guardar.
                    </p>
                  ) : null}
                  {!membershipHasAvailable ? (
                    <p id={errorId} className="text-sm text-destructive-foreground">
                      Elegí al menos un proyecto disponible.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </DialogPanel>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialog(null)}>
                Cancelar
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
