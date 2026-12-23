/* oxlint-disable t3code/no-untranslated-copy -- Spanish copy is fixed for this personal workspace switcher. */
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useGT } from "gt-react";
import { ChevronDownIcon, ChevronRightIcon, EyeIcon, EyeOffIcon, LayersIcon } from "lucide-react";
import { useId, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { SidebarMenuButton } from "~/components/ui/sidebar";
import { cn } from "~/lib/utils";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { textDirection } from "~/textDirection";
import type { ResolvedSidebarSpace } from "./sidebarSpaces";
import { StatusGlyph } from "./StatusTile";
import { entriesOf, topMark, type StatusMark, type ThreadStatusEntry } from "./statusEntries";

export interface SpacesListProps {
  readonly spaces: readonly ResolvedSidebarSpace[];
  readonly groups: readonly SidebarProjectSnapshot[];
  readonly entries: readonly ThreadStatusEntry[];
  /** Space ids and project keys that are out of the bar. */
  readonly hiddenIds: ReadonlySet<string>;
  /** Ids of what is chosen now. */
  readonly currentIds: ReadonlySet<string>;
  readonly renderSpaceIcon: (space: ResolvedSidebarSpace) => ReactNode;
  readonly renderProjectIcon: (group: SidebarProjectSnapshot) => ReactNode;
  readonly nameOf: (group: SidebarProjectSnapshot) => string;
  readonly onPickAll: () => void;
  readonly onPickSpace: (space: ResolvedSidebarSpace) => void;
  readonly onPickProject: (group: SidebarProjectSnapshot) => void;
  readonly onSetHidden: (id: string, hidden: boolean) => void;
  readonly onMove: (section: readonly string[], from: number, to: number) => void;
  readonly onSpaceMenu: (event: MouseEvent, space: ResolvedSidebarSpace) => void;
  readonly onProjectMenu: (event: MouseEvent, group: SidebarProjectSnapshot) => void;
}

interface Row {
  /** Unique in the list: a project can be in two spaces. */
  readonly rowId: string;
  readonly id: string;
  readonly name: string;
  readonly detail: string | null;
  readonly icon: ReactNode;
  readonly mark: StatusMark | null;
  readonly hidden: boolean;
  readonly nested: boolean;
  /** The ids it can trade places with. Empty when it cannot move. */
  readonly section: readonly string[];
  readonly pick: () => void;
  readonly menu?: (event: MouseEvent) => void;
}

const MARK_LABELS: Record<StatusMark, string> = {
  pending: "te necesita",
  done: "terminó",
  working: "trabajando",
};

const searchable = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Every space and project by name, with search. What is out of the bar is still here. */
export function SpacesList(props: SpacesListProps & { readonly mark: StatusMark | null }) {
  const [open, setOpen] = useState(false);
  const { mark, ...content } = props;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <SharedTooltipTrigger
        side="bottom"
        label={mark ? "Lista completa. Algo fuera de la barra te necesita." : "Lista completa"}
        render={
          <PopoverTrigger
            render={
              <SidebarMenuButton
                type="button"
                size="icon"
                aria-label={mark ? "Lista completa, con pendientes" : "Lista completa"}
                className="relative size-7 shrink-0"
              />
            }
          />
        }
      >
        <ChevronDownIcon className="size-4" aria-hidden />
        {mark ? (
          <span
            aria-hidden
            data-mark={mark}
            className="pointer-events-none absolute -end-0.5 -top-0.5 flex size-3.5 items-center justify-center rounded-full bg-sidebar"
          >
            <StatusGlyph mark={mark} />
          </span>
        ) : null}
      </SharedTooltipTrigger>
      <PopoverPopup align="end" padding="none" className="w-72" aria-label="Espacios y proyectos">
        <ListContent {...content} onClose={() => setOpen(false)} />
      </PopoverPopup>
    </Popover>
  );
}

// Mounted only while open, so the search starts empty every time.
function ListContent(props: SpacesListProps & { readonly onClose: () => void }) {
  const gt = useGT();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const { spaces, groups, entries, hiddenIds } = props;

  const markOf = (own: readonly SidebarProjectSnapshot[]) => topMark(entriesOf(entries, own));
  const orderOf = new Map(groups.map((group, index) => [group.projectKey, index]));
  const ownGroups = (space: ResolvedSidebarSpace) =>
    space.groups
      .filter((group) => !hiddenIds.has(group.projectKey))
      .toSorted((a, b) => orderOf.get(a.projectKey)! - orderOf.get(b.projectKey)!);
  const keysOf = (own: readonly SidebarProjectSnapshot[]) => own.map((group) => group.projectKey);

  const allRow: Row = {
    rowId: "all",
    id: "all",
    name: gt`All projects`,
    detail: null,
    icon: <LayersIcon className="size-4 shrink-0" aria-hidden />,
    mark: null,
    hidden: false,
    nested: false,
    section: [],
    pick: props.onPickAll,
  };
  const spaceRow = (space: ResolvedSidebarSpace, section: readonly string[]): Row => ({
    rowId: `space|${space.id}`,
    id: space.id,
    name: space.name,
    detail: null,
    icon: props.renderSpaceIcon(space),
    mark: markOf(space.groups),
    hidden: hiddenIds.has(space.id),
    nested: false,
    section,
    pick: () => props.onPickSpace(space),
    menu: (event) => props.onSpaceMenu(event, space),
  });
  const projectRow = (
    group: SidebarProjectSnapshot,
    space: ResolvedSidebarSpace | null,
    section: readonly string[],
  ): Row => ({
    rowId: `${space?.id ?? ""}|${group.projectKey}`,
    id: group.projectKey,
    name: props.nameOf(group),
    detail: space?.name ?? null,
    icon: props.renderProjectIcon(group),
    mark: markOf([group]),
    hidden: hiddenIds.has(group.projectKey),
    nested: space !== null,
    section,
    pick: () => props.onPickProject(group),
    menu: (event) => props.onProjectMenu(event, group),
  });

  const spaceSection = (space: ResolvedSidebarSpace, section: readonly string[]) => {
    const own = ownGroups(space);
    return {
      head: spaceRow(space, section),
      rows: own.map((group) => projectRow(group, space, keysOf(own))),
    };
  };
  const visibleSpaces = spaces.filter((space) => !hiddenIds.has(space.id));
  const sections = visibleSpaces.map((space) =>
    spaceSection(
      space,
      visibleSpaces.map((other) => other.id),
    ),
  );
  const spaceOf = (group: SidebarProjectSnapshot) =>
    spaces.find((space) => space.keys.includes(group.projectKey)) ?? null;
  const looseGroups = groups.filter(
    (group) => !hiddenIds.has(group.projectKey) && spaceOf(group) === null,
  );
  const loose = looseGroups.map((group) => projectRow(group, null, keysOf(looseGroups)));
  const hidden = [
    ...spaces
      .filter((space) => hiddenIds.has(space.id))
      .flatMap((space) => {
        const { head, rows } = spaceSection(space, []);
        return [head, ...rows];
      }),
    ...groups
      .filter((group) => hiddenIds.has(group.projectKey))
      .map((group) => ({ ...projectRow(group, spaceOf(group), []), nested: false })),
  ];

  const needle = searchable(query.trim());
  const everything = [
    allRow,
    ...sections.flatMap(({ head, rows }) => [head, ...rows]),
    ...loose,
    ...hidden,
  ];
  const results =
    needle === ""
      ? null
      : everything.filter((row) => searchable(`${row.name} ${row.detail ?? ""}`).includes(needle));
  const reachable =
    results ??
    (showHidden ? everything : everything.slice(0, everything.length - hidden.length));
  const activeRow =
    reachable.find((row) => row.rowId === activeRowId) ?? (results ? results[0] : undefined);
  const optionId = (row: Row) => `${listId}-${everything.indexOf(row)}`;

  const pick = (row: Row) => {
    row.pick();
    props.onClose();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (activeRow) pick(activeRow);
      return;
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step === 0 || reachable.length === 0) return;
    event.preventDefault();
    if (event.altKey) {
      // The keyboard's way of dragging a row.
      if (!activeRow || results) return;
      const from = activeRow.section.indexOf(activeRow.id);
      const to = from + step;
      if (from !== -1 && to >= 0 && to < activeRow.section.length) {
        props.onMove(activeRow.section, from, to);
      }
      return;
    }
    const index = activeRow ? reachable.indexOf(activeRow) : step === 1 ? -1 : 0;
    const next = reachable[(index + step + reachable.length) % reachable.length]!;
    setActiveRowId(next.rowId);
    document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
  };

  const renderRow = (row: Row, nested = row.nested) => (
    <ListRow
      row={row}
      optionId={optionId(row)}
      nested={nested}
      detail={results || !nested ? row.detail : null}
      active={row === activeRow}
      current={props.currentIds.has(row.id) || (row.id === "all" && props.currentIds.size === 0)}
      onActivate={() => setActiveRowId(row.rowId)}
      onPick={() => pick(row)}
      onSetHidden={props.onSetHidden}
    />
  );

  return (
    <div className="flex min-h-0 flex-col">
      <input
        autoFocus
        role="combobox"
        aria-expanded
        aria-controls={listId}
        aria-activedescendant={activeRow ? optionId(activeRow) : undefined}
        aria-label="Buscar espacio o proyecto"
        placeholder="Buscar espacio o proyecto…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActiveRowId(null);
        }}
        onKeyDown={onKeyDown}
        className="h-9 shrink-0 border-b border-border bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground"
      />
      <div
        id={listId}
        role="listbox"
        aria-label="Espacios y proyectos"
        // Typing searches wherever the last click was.
        onMouseDown={(event) => event.preventDefault()}
        className="max-h-[min(28rem,60vh)] overflow-y-auto overscroll-contain p-1"
      >
        {results ? (
          results.length === 0 ? (
            <p className="px-2 py-3 text-center text-sm text-muted-foreground">Sin resultados.</p>
          ) : (
            results.map((row) => <div key={row.rowId}>{renderRow(row, false)}</div>)
          )
        ) : (
          <>
            {renderRow(allRow)}
            <Sortable ids={sections.map(({ head }) => head.id)} onMove={props.onMove}>
              {sections.map(({ head, rows }) => (
                <SortableItem
                  key={head.rowId}
                  id={head.id}
                  className="mt-1"
                  handle={renderRow(head)}
                >
                  <Sortable ids={rows.map((row) => row.id)} onMove={props.onMove}>
                    {rows.map((row) => (
                      <SortableItem key={row.rowId} id={row.id} handle={renderRow(row)} />
                    ))}
                  </Sortable>
                </SortableItem>
              ))}
            </Sortable>
            {loose.length > 0 ? (
              <>
                {sections.length > 0 ? (
                  <p className="px-2 pt-3 pb-1 text-xs font-medium text-muted-foreground">
                    Sin espacio
                  </p>
                ) : null}
                <Sortable ids={loose.map((row) => row.id)} onMove={props.onMove}>
                  {loose.map((row) => (
                    <SortableItem key={row.rowId} id={row.id} handle={renderRow(row)} />
                  ))}
                </Sortable>
              </>
            ) : null}
            {hidden.length > 0 ? (
              <div className="mt-1 border-t border-border pt-1">
                <button
                  type="button"
                  aria-expanded={showHidden}
                  onClick={() => setShowHidden(!showHidden)}
                  className="flex h-7 w-full cursor-pointer items-center gap-2 rounded-sm px-2 text-sm text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <ChevronRightIcon
                    aria-hidden
                    className={cn("size-4 shrink-0", showHidden && "rotate-90")}
                  />
                  Ocultos
                  <span className="tabular-nums">{hidden.filter((row) => row.hidden).length}</span>
                  {!showHidden && hidden.some((row) => row.mark === "pending") ? (
                    <StatusGlyph mark="pending" className="ms-auto" />
                  ) : null}
                </button>
                {showHidden
                  ? hidden.map((row) => <div key={row.rowId}>{renderRow(row)}</div>)
                  : null}
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function ListRow(props: {
  readonly row: Row;
  readonly optionId: string;
  readonly nested: boolean;
  readonly detail: string | null;
  readonly active: boolean;
  readonly current: boolean;
  readonly onActivate: () => void;
  readonly onPick: () => void;
  readonly onSetHidden: (id: string, hidden: boolean) => void;
}) {
  const { row, active } = props;
  const action = row.hidden ? "Mostrar en la barra" : "Ocultar de la barra";
  return (
    <div
      id={props.optionId}
      role="option"
      aria-selected={props.current}
      aria-label={[row.name, row.detail, row.mark && MARK_LABELS[row.mark]].filter(Boolean).join(", ")}
      data-row={row.id}
      onPointerMove={active ? undefined : props.onActivate}
      onClick={props.onPick}
      onContextMenu={row.menu}
      className={cn(
        "group/row flex h-7 cursor-pointer items-center gap-2 rounded-sm px-2 text-sm select-none",
        props.nested && "ps-8",
        active && "bg-accent text-accent-foreground",
        props.current && "font-medium",
      )}
    >
      {row.icon}
      <span
        className={cn("min-w-0 truncate", row.hidden && "text-muted-foreground")}
        dir={textDirection(row.name)}
      >
        {row.name}
      </span>
      {props.detail ? (
        <span className="min-w-0 shrink-[2] truncate text-xs text-muted-foreground">
          {props.detail}
        </span>
      ) : null}
      <span className="ms-auto flex shrink-0 items-center gap-1.5">
        {row.menu ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label={`${action}: ${row.name}`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              props.onSetHidden(row.id, !row.hidden);
            }}
            className={cn(
              "flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:text-foreground",
              !active && "opacity-0",
            )}
          >
            {row.hidden ? <EyeIcon className="size-3.5" /> : <EyeOffIcon className="size-3.5" />}
          </button>
        ) : null}
        <span className="flex size-2.5">{row.mark ? <StatusGlyph mark={row.mark} /> : null}</span>
      </span>
    </div>
  );
}

function Sortable(props: {
  readonly ids: readonly string[];
  readonly onMove: SpacesListProps["onMove"];
  readonly children: ReactNode;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over === null || active.id === over.id) return;
    const from = props.ids.indexOf(String(active.id));
    const to = props.ids.indexOf(String(over.id));
    if (from !== -1 && to !== -1) props.onMove(props.ids, from, to);
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis, restrictToParentElement]}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={[...props.ids]} strategy={verticalListSortingStrategy}>
        <div role="presentation">{props.children}</div>
      </SortableContext>
    </DndContext>
  );
}

/** The handle drags the item. A space carries its projects along. */
function SortableItem(props: {
  readonly id: string;
  readonly className?: string;
  readonly handle: ReactNode;
  readonly children?: ReactNode;
}) {
  const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: props.id });
  return (
    <div
      ref={setNodeRef}
      role="presentation"
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(props.className, isDragging && "relative z-10 rounded-sm bg-popover shadow-md")}
    >
      <div ref={setActivatorNodeRef} role="presentation" {...listeners}>
        {props.handle}
      </div>
      {props.children}
    </div>
  );
}
