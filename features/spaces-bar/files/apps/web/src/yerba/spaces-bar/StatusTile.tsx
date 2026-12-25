import type { ComponentProps, MouseEvent, ReactNode } from "react";

import { Kbd } from "~/components/ui/kbd";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import type { StatusCount, StatusMark } from "./statusEntries";
import { TILE_DRAG_CLASS } from "./useTileDrag";

export function revealTile(tile: HTMLButtonElement | null) {
  tile?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/** Each meaning has its own shape, so color is never the only difference. */
export function StatusGlyph({ mark, className }: { mark: StatusMark; className?: string }) {
  return (
    <svg
      viewBox="0 0 10 10"
      aria-hidden
      className={cn(
        "size-2.5 shrink-0",
        mark === "pending" && "text-warning-foreground",
        mark === "done" && "text-success-foreground",
        mark === "working" && "text-info-foreground",
        className,
      )}
    >
      {mark === "pending" ? (
        <circle cx={5} cy={5} r={4} fill="currentColor" />
      ) : mark === "working" ? (
        <circle cx={5} cy={5} r={3} fill="none" stroke="currentColor" strokeWidth={1.75} />
      ) : (
        <path
          d="M1.5 5.25 4 7.75 8.5 2.5"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

export interface StatusTileProps {
  readonly name: string;
  /** The key that chooses this tile, shown beside its name in the tooltip. */
  readonly shortcut?: string | null;
  /** The one thing the tile says about its threads. The tooltip has every status. */
  readonly mark: StatusMark | null;
  readonly hint?: string | null;
  readonly statuses: readonly StatusCount[];
  readonly selected: boolean;
  readonly showName?: boolean;
  /** What the "glow" style shows on the tile. All of `statuses` when left out. */
  readonly shown?: readonly StatusCount[];
  readonly onClick: (event: MouseEvent) => void;
  readonly onContextMenu?: (event: MouseEvent) => void;
  /** From `useTileDrag`, when dragging a tile moves it. */
  readonly drag?: ComponentProps<"button"> | undefined;
  readonly children: ReactNode;
}

export function StatusTile(props: StatusTileProps) {
  const { name, mark, statuses, selected } = props;
  return (
    <SharedTooltipTrigger
      side="bottom"
      render={
        <button
          {...props.drag}
          ref={selected ? revealTile : undefined}
          type="button"
          aria-pressed={selected}
          aria-label={[
            name,
            ...statuses.map(({ status, count }) => `${status.label} ${count}`),
          ].join(", ")}
          onClick={props.onClick}
          onContextMenu={props.onContextMenu}
          className={cn(
            props.drag && TILE_DRAG_CLASS,
            "relative flex h-9 min-w-9 max-w-40 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-sidebar-muted-foreground outline-hidden hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            selected &&
              "bg-sidebar-row-hover text-sidebar-foreground ring-1 ring-inset ring-sidebar-foreground/45",
            props.showName && "px-2",
          )}
        />
      }
      label={
        <span className="flex flex-col gap-0.5">
          <span className="flex items-center gap-2">
            <span className="min-w-0">{name}</span>
            {props.shortcut ? (
              <Kbd className="ms-auto shrink-0 whitespace-nowrap">{props.shortcut}</Kbd>
            ) : null}
          </span>
          {statuses.map((entry) => (
            <span
              key={entry.status.label}
              className="flex items-center gap-1.5 text-muted-foreground"
            >
              {entry.mark ? <StatusGlyph mark={entry.mark} /> : <span className="size-2.5" />}
              {entry.status.label}
              <span className="ms-auto ps-3 tabular-nums">{entry.count}</span>
            </span>
          ))}
          {props.hint ? <span className="text-muted-foreground">{props.hint}</span> : null}
        </span>
      }
    >
      {props.children}
      {props.showName ? (
        <span aria-hidden className="min-w-0 truncate text-xs font-medium">
          {name}
        </span>
      ) : null}
      {mark ? (
        <span
          aria-hidden
          data-mark={mark}
          className="pointer-events-none absolute end-0 top-0 flex size-3.5 items-center justify-center rounded-full bg-sidebar"
        >
          <StatusGlyph mark={mark} />
        </span>
      ) : null}
    </SharedTooltipTrigger>
  );
}
