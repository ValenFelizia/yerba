import type { CSSProperties } from "react";

import { Kbd } from "~/components/ui/kbd";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import type { StatusCount, StatusKind } from "./statusEntries";
import { revealTile, StatusGlyph, type StatusTileProps } from "./StatusTile";
import { TILE_DRAG_CLASS } from "./useTileDrag";

type Symbol = "failed" | "pending" | "done" | "working" | "limited" | "waiting" | "snoozed";

const SYMBOLS: Partial<Record<StatusKind, Symbol>> = {
  input: "pending",
  action: "pending",
  approval: "pending",
  request: "pending",
  failed: "failed",
  limited: "limited",
  // Back from snooze with nothing running, so it is the user's turn.
  woke: "pending",
  working: "working",
  waiting: "waiting",
  done: "done",
  snoozed: "snoozed",
};

function SymbolGlyph({ symbol }: { symbol: Symbol }) {
  if (symbol === "pending" || symbol === "done" || symbol === "working") {
    return <StatusGlyph mark={symbol} />;
  }
  return (
    <svg
      viewBox="0 0 10 10"
      aria-hidden
      className={cn(
        "size-2.5 shrink-0",
        symbol === "failed" && "text-error-foreground",
        symbol === "limited" && "text-warning",
        symbol === "waiting" && "text-muted-foreground",
        symbol === "snoozed" && "text-foreground",
      )}
    >
      {symbol === "failed" ? (
        <path
          d="M2 2 8 8M8 2 2 8"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
        />
      ) : symbol === "limited" ? (
        <path
          d="M3.25 2v6M6.75 2v6"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
        />
      ) : symbol === "snoozed" ? (
        <path d="M8.6 6.2A4 4 0 1 1 3.8 1.4a3.3 3.3 0 0 0 4.8 4.8z" fill="currentColor" />
      ) : (
        <circle cx={5} cy={5} r={4} fill="currentColor" />
      )}
    </svg>
  );
}

/** One line per status: its symbol, its name and how many threads have it. */
function StatusRows({ statuses }: { statuses: readonly StatusCount[] }) {
  return statuses.map((entry) => {
    const symbol = SYMBOLS[entry.kind];
    return (
      <span key={entry.status.label} className="flex items-center gap-1.5 text-muted-foreground">
        {symbol ? <SymbolGlyph symbol={symbol} /> : <span className="size-2.5" />}
        {entry.status.label}
        <span className="ms-auto ps-3 tabular-nums">{entry.count}</span>
      </span>
    );
  });
}

/**
 * The "glow" style: a glow for what needs the user, and a symbol for each other status at once.
 * A tile without a mark to show in the "marks" style can still show its statuses here.
 */
export function GlowTile(props: StatusTileProps) {
  const { name, statuses, selected } = props;
  const symbols = new Set((props.shown ?? statuses).map((entry) => SYMBOLS[entry.kind]));
  const glow = symbols.has("failed") ? "failed" : symbols.has("pending") ? "pending" : null;
  const top = (["snoozed", "limited"] as const).filter((symbol) => symbols.has(symbol));
  const bottom = (["waiting", "working", "done"] as const).filter((symbol) => symbols.has(symbol));
  const badge = (symbol: Symbol, style: CSSProperties) => (
    <span
      key={symbol}
      aria-hidden
      data-symbol={symbol}
      style={style}
      className={cn(
        // The tile's own fill goes over the sidebar's, so the backing matches what is behind it.
        "absolute flex size-3.5 items-center justify-center rounded-full bg-sidebar from-sidebar-row-hover to-sidebar-row-hover group-hover/tile:bg-linear-to-r",
        selected && "bg-linear-to-r",
      )}
    >
      <SymbolGlyph symbol={symbol} />
    </span>
  );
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
            "group/tile relative flex h-9 min-w-9 max-w-40 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border border-transparent text-sidebar-muted-foreground outline-hidden hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            selected && "border-border bg-sidebar-row-hover text-sidebar-foreground",
            props.showName && "ps-1 pe-2",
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
          <StatusRows statuses={statuses} />
          {props.hint ? <span className="text-muted-foreground">{props.hint}</span> : null}
        </span>
      }
    >
      <span className="relative flex size-7 shrink-0 items-center justify-center">
        {glow ? (
          <span
            aria-hidden
            data-glow={glow}
            className="absolute inset-0 rounded-md opacity-85"
            style={{
              boxShadow: `0 0 9px 2px ${glow === "failed" ? "var(--error)" : "var(--warning)"}`,
            }}
          />
        ) : null}
        {props.children}
        {top.map((symbol, index) =>
          badge(symbol, { top: -5, left: -5 + index * 9, zIndex: top.length - index }),
        )}
        {bottom.map((symbol, index) =>
          badge(symbol, { bottom: -5, right: -5 + index * 9, zIndex: index + 1 }),
        )}
      </span>
      {props.showName ? (
        <span aria-hidden className="min-w-0 truncate text-xs font-medium">
          {name}
        </span>
      ) : null}
      {selected ? (
        <span aria-hidden className="absolute bottom-0 h-0.5 w-4 rounded-full bg-current" />
      ) : null}
    </SharedTooltipTrigger>
  );
}
