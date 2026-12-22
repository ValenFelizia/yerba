import type { MouseEvent, ReactNode } from "react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import type { StatusCount } from "./statusEntries";

function revealTile(tile: HTMLButtonElement | null) {
  tile?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

export function StatusTile(props: {
  readonly name: string;
  /** Threads waiting on the user. Shown as a number in place of the attention glow. */
  readonly pendingCount?: number;
  readonly pendingOnly?: boolean;
  readonly hint?: string | null;
  readonly statuses: readonly StatusCount[];
  readonly selected: boolean;
  readonly showName?: boolean;
  readonly onClick: (event: MouseEvent) => void;
  readonly onContextMenu?: (event: MouseEvent) => void;
  readonly children: ReactNode;
}) {
  const { name, statuses, selected, pendingCount = 0, pendingOnly = false } = props;
  const kinds = new Set(statuses.map((entry) => entry.kind));
  const highlight = kinds.has("failed")
    ? "failed"
    : pendingCount === 0 &&
        (["input", "action", "approval", "request"] as const).some((kind) => kinds.has(kind))
      ? "attention"
      : undefined;
  const top = (["snoozed", "limited"] as const).filter((kind) => kinds.has(kind));
  const bottom = (["waiting", "working", "done"] as const).filter(
    (kind) => kinds.has(kind) || (kind === "working" && kinds.has("woke")),
  );
  return (
    <SharedTooltipTrigger
      side="bottom"
      render={
        <button
          ref={selected ? revealTile : undefined}
          type="button"
          data-highlight={highlight}
          aria-pressed={selected}
          data-pending-only={pendingOnly || undefined}
          aria-label={[
            name,
            ...statuses.map(({ status, count }) => `${status.label} ${count}`),
          ].join(", ")}
          onClick={props.onClick}
          onContextMenu={props.onContextMenu}
          className={cn(
            "relative flex h-9 min-w-9 max-w-40 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-transparent text-sidebar-muted-foreground outline-hidden hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            selected && "border-border bg-sidebar-row-hover text-sidebar-foreground",
            pendingOnly && "border-warning-foreground",
            props.showName && "px-1.5",
          )}
        />
      }
      label={
        <span className="flex flex-col gap-0.5">
          <span>{name}</span>
          {statuses.map(({ status, count }) => (
            <span key={status.label} className="flex items-center gap-1.5 text-muted-foreground">
              <span className={cn("size-1.5 rounded-full bg-current", status.className)} />
              {status.label}
              <span className="tabular-nums">{count}</span>
            </span>
          ))}
          {props.hint ? <span className="text-muted-foreground">{props.hint}</span> : null}
        </span>
      }
    >
      <span className="relative flex shrink-0">
        {highlight ? (
          <span
            aria-hidden
            className="absolute inset-0 rounded-md opacity-85"
            style={{
              boxShadow: `0 0 9px 2px ${highlight === "failed" ? "var(--error)" : "var(--warning)"}`,
            }}
          />
        ) : null}
        {props.children}
        {top.map((kind, index) => (
          <span
            key={kind}
            aria-hidden
            data-dot={kind}
            className={cn(
              "absolute flex size-2.5 items-center justify-center rounded-full",
              kind === "limited" ? "bg-sidebar text-warning" : "text-foreground",
            )}
            style={{ top: -3, left: -3 + index * 6, zIndex: top.length - index }}
          >
            {kind === "snoozed" ? (
              <svg viewBox="0 0 24 24" className="size-3 shrink-0 overflow-visible">
                <path
                  d="M21 14.5A9.5 9.5 0 1 1 9.5 3a8 8 0 0 0 11.5 11.5z"
                  fill="currentColor"
                  stroke="var(--sidebar)"
                  strokeWidth={4}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                />
              </svg>
            ) : (
              <span className="size-2 rounded-full bg-current" />
            )}
          </span>
        ))}
        {bottom.map((kind, index) => (
          <span
            key={kind}
            aria-hidden
            data-dot={kind}
            className={cn(
              "absolute flex size-2.5 items-center justify-center rounded-full bg-sidebar",
              kind === "waiting"
                ? "text-muted-foreground"
                : kind === "working"
                  ? "text-info-foreground"
                  : "text-success-foreground",
            )}
            style={{ bottom: -3, right: -3 + index * 5, zIndex: bottom.length - index }}
          >
            <span className="size-2 rounded-full bg-current" />
          </span>
        ))}
      </span>
      {pendingCount > 0 ? (
        <span
          aria-hidden
          data-pending-count={pendingCount}
          className="pointer-events-none absolute -top-0.5 -right-0.5 z-10 flex h-4 min-w-4 items-center justify-center rounded-full bg-warning-foreground px-1 text-3xs leading-none font-semibold text-background tabular-nums ring-2 ring-sidebar"
        >
          {pendingCount > 99 ? "99+" : pendingCount}
        </span>
      ) : null}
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
