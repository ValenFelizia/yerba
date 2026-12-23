/* oxlint-disable t3code/no-untranslated-copy -- Spanish copy is fixed for this personal workspace switcher. */
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import { EllipsisIcon, FolderIcon, LayersIcon, PlusIcon, XIcon } from "lucide-react";
import { useGT } from "gt-react";
import * as Schema from "effect/Schema";
import {
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import type { ContextMenuItem } from "@t3tools/contracts";

import { contextMenuSourceOf } from "~/contextMenuSource";
import { getLocalStorageItem, useLocalStorage } from "~/hooks/useLocalStorage";
import { cn, randomUUID } from "~/lib/utils";
import { readLocalApi } from "~/localApi";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import {
  BAR_LAYOUT_STORAGE_KEY,
  BarLayoutSchema,
  EMPTY_BAR_LAYOUT,
  isProjectHidden,
  isSpaceHidden,
  moveWithinSection,
  resolveBar,
  setHidden,
  type BarItem,
  type BarView,
} from "./barLayout";
import { SpacesList } from "./SpacesList";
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
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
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
  | {
      readonly kind: "save";
      readonly name: string;
      readonly projectKeys: readonly string[];
      /** The projects leave the spaces they are in. */
      readonly move: boolean;
    }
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

/** Local storage that says so when a change could not be saved. */
function usePersisted<T, E>(
  key: string,
  initial: T,
  schema: Schema.Codec<T, E>,
  errorTitle: string,
): readonly [T, (update: (current: T) => T) => boolean] {
  const [value, setValue] = useLocalStorage(key, initial, schema);
  const persist = (update: (current: T) => T): boolean => {
    let written: T | undefined;
    setValue((current) => {
      const next = update(current);
      written = next;
      return next;
    });
    try {
      const stored = getLocalStorageItem(key, schema);
      if (written !== undefined && JSON.stringify(stored) === JSON.stringify(written)) return true;
    } catch {
      // A browser policy can deny reads as well as writes.
    }
    toastManager.add({
      type: "error",
      title: errorTitle,
      description: "El almacenamiento local no está disponible o está lleno.",
    });
    return false;
  };
  return [value, persist];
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

const PAN_THRESHOLD_PX = 5;

/** Lets a mouse drag the strip like a finger would, and turns a vertical wheel sideways. */
function scrollWithMouse(strip: HTMLDivElement) {
  let press: { readonly x: number; readonly scrollLeft: number } | null = null;
  let panning = false;
  const listeners = new AbortController();
  const { signal } = listeners;
  const onWheel = (event: WheelEvent) => {
    // Horizontal input scrolls natively.
    if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    if (strip.scrollWidth <= strip.clientWidth) return;
    let delta = event.deltaY;
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
    if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) delta *= strip.clientWidth;
    strip.scrollLeft += delta;
    event.preventDefault();
  };
  const onPointerDown = (event: PointerEvent) => {
    panning = false;
    press =
      event.pointerType === "mouse" && event.button === 0
        ? { x: event.clientX, scrollLeft: strip.scrollLeft }
        : null;
  };
  const onPointerMove = (event: PointerEvent) => {
    if (press === null) return;
    const distance = event.clientX - press.x;
    if (!panning) {
      if (Math.abs(distance) < PAN_THRESHOLD_PX) return;
      if (strip.scrollWidth <= strip.clientWidth) return;
      panning = true;
      strip.setPointerCapture(event.pointerId);
      strip.dataset["panning"] = "";
    }
    strip.scrollLeft = press.scrollLeft - distance;
  };
  const onPointerEnd = () => {
    press = null;
    delete strip.dataset["panning"];
  };
  const onClick = (event: MouseEvent) => {
    // The click that ends a drag chooses nothing.
    if (!panning) return;
    panning = false;
    event.preventDefault();
    event.stopPropagation();
  };
  // React's onWheel is passive, so it cannot keep the wheel from scrolling anything else.
  strip.addEventListener("wheel", onWheel, { passive: false, signal });
  strip.addEventListener("pointerdown", onPointerDown, { signal });
  strip.addEventListener("pointermove", onPointerMove, { signal });
  strip.addEventListener("pointerup", onPointerEnd, { signal });
  strip.addEventListener("pointercancel", onPointerEnd, { signal });
  strip.addEventListener("click", onClick, { capture: true, signal });
  // The browser's own image drag would take over the gesture.
  strip.addEventListener("dragstart", (event) => event.preventDefault(), { signal });
  return () => listeners.abort();
}

function initialsOf(name: string): string {
  const words = name.split(/[\s-]+/).filter((word) => word.length > 1);
  const letters = words.length > 1 ? words.slice(0, 2).map((word) => [...word][0]) : [...name];
  return letters.slice(0, 2).join("").toUpperCase();
}

function hueOf(id: string): number {
  let hash = 0;
  for (const character of id) hash = (hash * 31 + character.codePointAt(0)!) % 9973;
  // The golden angle keeps similar ids far apart.
  return (hash * 137.508) % 360;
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
  if (space.groups.length > 0) {
    // A project's icon would pass the space off as that project, which sits right beside it.
    const color = `color-mix(in oklab, oklch(0.65 0.16 ${hueOf(space.id)}) 75%, var(--foreground))`;
    return (
      <span
        aria-hidden
        className={cn(
          "flex shrink-0 items-center justify-center rounded-md font-semibold tracking-tight",
          size === "strip" ? "size-6 text-2xs" : "size-4 rounded-sm text-4xs",
        )}
        style={{ color, backgroundColor: `color-mix(in oklab, ${color} 20%, transparent)` }}
      >
        {initialsOf(space.name)}
      </span>
    );
  }
  return <FolderIcon className={size === "strip" ? "size-5" : "size-4"} aria-hidden />;
}

/**
 * The things used every day, in a single row: spaces, where the open one shows its projects beside
 * it, or plain projects. The full list has the rest.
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
  const [savedSpaces, persistSpaces] = usePersisted(
    SIDEBAR_SPACES_STORAGE_KEY,
    EMPTY_SAVED_SPACES,
    SavedSidebarSpacesSchema,
    "No se pudo guardar el espacio",
  );
  const [builtinOverrides, persistBuiltinOverrides] = usePersisted(
    SIDEBAR_SPACE_OVERRIDES_STORAGE_KEY,
    EMPTY_BUILTIN_OVERRIDES,
    BuiltinSidebarSpaceOverridesSchema,
    "No se pudo guardar el espacio",
  );
  const [logoRecords, persistLogoRecords] = usePersisted(
    SIDEBAR_SPACE_LOGOS_STORAGE_KEY,
    EMPTY_LOGO_RECORDS,
    SidebarSpaceLogoRecordsSchema,
    "No se pudo guardar el logo",
  );
  const [layout, persistLayout] = usePersisted(
    BAR_LAYOUT_STORAGE_KEY,
    EMPTY_BAR_LAYOUT,
    BarLayoutSchema,
    "No se pudo guardar la barra",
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
  const imageSpace = [...resolved.builtins, ...resolved.saved].find(
    (space) => space.id === editingSpace?.id,
  );
  const imageLogo = imageSpace && logoFor(imageSpace.id);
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
        : "Editar espacio";
  const dialogDescription =
    dialog?.kind === "save"
      ? "Guardá la selección actual del filtro de proyectos con un nombre."
      : dialog?.kind === "rename"
        ? "Cambiá el nombre visible de este espacio."
        : `Imagen y proyectos de "${editingSpace?.name ?? ""}".`;
  const dialogSubmitLabel =
    dialog?.kind === "save" ? "Guardar" : dialog?.kind === "rename" ? "Renombrar" : "Guardar";
  const dialogSubmitDisabled =
    dialog?.kind === "membership" ? !membershipHasAvailable : dialogNameError !== null;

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
    setDialog({
      kind: "save",
      name: "",
      projectKeys: uniqueKeys(currentScopeKeys),
      move: false,
    });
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

  /** Leaves the project in one space only, or in none. */
  function moveProject(key: string, targetId: string | null): boolean {
    const placed = (keys: readonly string[], spaceId: string) =>
      spaceId === targetId
        ? uniqueKeys([...keys, key])
        : keys.filter((candidate) => candidate !== key);
    const changed = resolved.builtins.filter(
      (space) => space.keys.includes(key) || space.id === targetId,
    );
    const builtinsSaved =
      changed.length === 0 ||
      persistBuiltinOverrides((current) => {
        let next = current;
        for (const space of changed) {
          const stored = current.find((override) => override.id === space.id)?.projectKeys;
          next = setBuiltinSidebarSpaceOverride(next, {
            id: space.id,
            projectKeys: placed(stored ?? space.keys, space.id),
          });
        }
        return next;
      });
    return (
      builtinsSaved &&
      (savedSpaces.length === 0 ||
        persistSpaces((current) =>
          current.map((space) => ({ ...space, projectKeys: placed(space.projectKeys, space.id) })),
        ))
    );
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
      if (dialog.move && !dialog.projectKeys.every((key) => moveProject(key, null))) return;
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

  const bar = resolveBar({
    layout,
    spaces: [...resolved.builtins, ...resolved.saved],
    groups: scopeGroups,
    scopeKeys: currentScopeKeys,
    lastSpaceId,
  });
  const chosenSpace =
    bar.spaces.find((space) => space.id === lastSpaceId && isWhole(space)) ??
    bar.spaces.find(isWhole);

  function isWhole(space: ResolvedSidebarSpace) {
    return currentScopeKeys.length > 0 && sameSidebarScopeKeys(space.keys, currentScopeKeys);
  }

  function setItemHidden(id: string, hidden: boolean) {
    persistLayout((current) => setHidden(current, id, hidden));
  }

  function moveItem(section: readonly string[], from: number, to: number) {
    const all = [
      ...bar.spaces.map((space) => space.id),
      ...bar.groups.map((group) => group.projectKey),
    ];
    persistLayout((current) => ({ ...current, order: moveWithinSection(all, section, from, to) }));
  }

  function pickProject(group: SidebarProjectSnapshot) {
    const parent = bar.spaces.find((space) => space.keys.includes(group.projectKey));
    if (parent) setLastSpaceId(parent.id);
    onSetProjectScopeKeys([group.projectKey]);
  }

  async function openMenu(
    event: ReactMouseEvent,
    items: readonly ContextMenuItem[],
    run: (action: string) => void,
  ) {
    event.preventDefault();
    const position = { x: event.clientX, y: event.clientY };
    const source = contextMenuSourceOf(event);
    try {
      const action = await readLocalApi()?.contextMenu.show(items, position, source);
      if (action) run(action);
    } catch {
      toastManager.add({ type: "error", title: "No se pudo abrir el menú" });
    }
  }

  function openProjectMenu(event: ReactMouseEvent, group: SidebarProjectSnapshot) {
    const key = group.projectKey;
    const hidden = isProjectHidden(layout, group);
    const inSpace = bar.spaces.some((space) => space.keys.includes(key));
    const items: ContextMenuItem[] = [
      { id: "visibility", label: hidden ? "Mostrar en la barra" : "Ocultar de la barra" },
      {
        id: "move",
        label: "Mover a espacio",
        children: [
          ...bar.spaces.map((space) => ({
            id: `space:${space.id}`,
            label: space.name,
            checked: space.keys.includes(key),
          })),
          { id: "none", label: "Sin espacio", checked: !inSpace, separatorBefore: true },
          { id: "new", label: "Espacio nuevo…" },
        ],
      },
      { id: "settings", label: gt`Project settings`, icon: "settings", separatorBefore: true },
    ];
    void openMenu(event, items, (action) => {
      if (action === "visibility") setItemHidden(key, !hidden);
      else if (action === "settings") onOpenProjectSettings(group);
      else if (action === "none") moveProject(key, null);
      else if (action === "new") {
        setDialog({ kind: "save", name: "", projectKeys: [key], move: true });
      } else if (action.startsWith("space:")) moveProject(key, action.slice("space:".length));
    });
  }

  function openSpaceMenu(event: ReactMouseEvent, space: ResolvedSidebarSpace) {
    const hidden = isSpaceHidden(layout, space);
    const items: ContextMenuItem[] = [
      { id: "visibility", label: hidden ? "Mostrar en la barra" : "Ocultar de la barra" },
      { id: "edit", label: "Editar espacio…" },
      ...(space.kind === "saved" ? [{ id: "rename", label: "Renombrar…" }] : []),
      ...(space.kind === "saved"
        ? [{ id: "delete", label: "Eliminar espacio", destructive: true, separatorBefore: true }]
        : space.isOverridden
          ? [{ id: "reset", label: "Restablecer espacio", separatorBefore: true }]
          : []),
    ];
    void openMenu(event, items, (action) => {
      if (action === "visibility") setItemHidden(space.id, !hidden);
      else if (action === "edit") openMembershipDialog(space);
      else if (action === "rename") openRenameDialog(space);
      else if (action === "delete") deleteSpace(space);
      else if (action === "reset") resetBuiltinSpace(space);
    });
  }

  const renderProjectIcon = (group: SidebarProjectSnapshot, className: string) => (
    <ProjectFavicon
      project={group}
      fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
      className={className}
      defer
    />
  );

  const renderSpaceTile = ({ space, groups, open, visiting }: BarItem & { kind: "space" }) => {
    const selected = chosenSpace?.id === space.id;
    return (
      <StatusTile
        key={space.id}
        name={space.name}
        statuses={countStatuses(entriesOf(entries, space.groups))}
        selected={selected}
        showName={visiting && !open}
        // Its projects show their own marks beside it, so a total would only repeat them.
        mark={selected || open ? null : topMark(entriesOf(entries, groups))}
        hint={space.isAvailable ? null : "Sin proyectos disponibles"}
        onClick={() => {
          if (selected) onSetProjectScopeKeys([]);
          else selectSpace(space);
        }}
        onContextMenu={(event) => openSpaceMenu(event, space)}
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
    const inWholeSpace = chosenSpace !== undefined && chosenSpace.keys.length > 1;
    const selected = !inWholeSpace && currentScopeKeys.includes(key);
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
        onContextMenu={(event) => openProjectMenu(event, group)}
      >
        {renderProjectIcon(group, "size-6")}
      </StatusTile>
    );
  };

  const renderItem = (item: BarItem) => {
    if (item.kind === "project") return renderProjectTile(item.group, null);
    if (!item.open) return renderSpaceTile(item);
    return (
      <div
        key={item.space.id}
        role="group"
        aria-label={item.space.name}
        data-open-space={item.space.id}
        className="flex shrink-0 gap-0.5 rounded-lg bg-sidebar-row-hover/60"
      >
        {renderSpaceTile(item)}
        {item.groups.map((group) => renderProjectTile(group, item.space))}
      </div>
    );
  };

  const outsideNeedsUser = topMark(entriesOf(entries, bar.outside)) === "pending";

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
        <StatusTile
          name={gt`All projects`}
          statuses={countStatuses(entries)}
          selected={currentScopeKeys.length === 0}
          // The rest of the bar already says it, project by project.
          mark={null}
          onClick={() => onSetProjectScopeKeys([])}
        >
          <LayersIcon className="size-4.5" aria-hidden />
        </StatusTile>
        <div
          ref={scrollWithMouse}
          data-testid="spaces-bar-strip"
          className="flex min-w-0 flex-1 select-none data-panning:cursor-grabbing data-panning:*:pointer-events-none scroll-pe-5 gap-0.5 overflow-x-auto overscroll-x-contain py-1 pe-5 [mask-image:linear-gradient(to_right,black_calc(100%-1.25rem),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {bar.items.map(renderItem)}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <SpacesList
            spaces={bar.spaces}
            groups={bar.groups}
            entries={entries}
            hiddenIds={
              new Set([
                ...bar.spaces.filter((space) => isSpaceHidden(layout, space)).map(({ id }) => id),
                ...bar.groups
                  .filter((group) => isProjectHidden(layout, group))
                  .map((group) => group.projectKey),
              ])
            }
            currentIds={new Set(chosenSpace ? [chosenSpace.id] : currentScopeKeys)}
            mark={outsideNeedsUser ? "pending" : null}
            nameOf={(group) => tileName(group, scopeGroups)}
            renderSpaceIcon={(space) => (
              <SpaceIcon space={space} logoSrc={logoFor(space.id).src} size="menu" />
            )}
            renderProjectIcon={(group) => renderProjectIcon(group, "size-4 shrink-0")}
            onPickAll={() => onSetProjectScopeKeys([])}
            onPickSpace={selectSpace}
            onPickProject={pickProject}
            onSetHidden={setItemHidden}
            onMove={moveItem}
            onSpaceMenu={openSpaceMenu}
            onProjectMenu={openProjectMenu}
          />
          <Menu>
            <SharedTooltipTrigger
              render={
                <MenuTrigger
                  render={
                    <SidebarMenuButton
                      type="button"
                      size="icon"
                      aria-label="Opciones de la barra"
                      className="relative size-7 shrink-0"
                    />
                  }
                />
              }
              label={
                <TooltipLabel
                  title="Opciones de la barra"
                  description="Cambiar la vista, filtrar y agregar."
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
              {bar.spaces.length > 0 ? (
                <>
                  <MenuGroup>
                    <MenuGroupLabel>Ver en la barra</MenuGroupLabel>
                    <MenuRadioGroup
                      value={bar.view}
                      onValueChange={(view: BarView) =>
                        persistLayout((current) => ({ ...current, view }))
                      }
                    >
                      <MenuRadioItem value="spaces" closeOnClick>
                        Espacios
                      </MenuRadioItem>
                      <MenuRadioItem value="projects" closeOnClick>
                        Proyectos
                      </MenuRadioItem>
                    </MenuRadioGroup>
                  </MenuGroup>
                  <MenuSeparator />
                </>
              ) : null}
              <MenuGroup>
                <MenuItem onClick={onOpenAddProject}>
                  <PlusIcon aria-hidden />
                  <MenuItemLabel>{gt`Add project`}</MenuItemLabel>
                </MenuItem>
                <MenuItem onClick={openSaveDialog}>
                  <LayersIcon aria-hidden />
                  <MenuItemLabel>Guardar selección como espacio…</MenuItemLabel>
                </MenuItem>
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
                  {imageSpace && imageLogo ? (
                    // Here and not in the native menu: a file picker needs a click in the page.
                    <div className="flex items-center gap-2 pb-2">
                      <SpaceIcon space={imageSpace} logoSrc={imageLogo.src} />
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => requestLogoUpload(imageSpace)}
                      >
                        {imageLogo.source === "none" ? "Elegir imagen…" : "Reemplazar imagen…"}
                      </Button>
                      {imageLogo.canRemove ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => removeLogo(imageSpace)}
                        >
                          Quitar
                        </Button>
                      ) : null}
                      {imageLogo.canRestore ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => restoreLogo(imageSpace)}
                        >
                          Restablecer
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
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
