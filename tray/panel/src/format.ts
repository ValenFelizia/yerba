import type { ErrorReason, PanelState, Row, Section, Status } from "./host";

/** Colour families used for row icons, side words and notice icons. Mapped to CSS variables in style.css. */
export type Tone = "amber" | "lavender" | "red" | "orange" | "green" | "blue" | "muted";

export interface StatusMeta {
  /** Short word shown at the right of a row that is asking for the user. */
  readonly label: string;
  readonly tone: Tone;
  /** The section this status normally lives in, which decides whether a side word is needed. */
  readonly section: Section;
}

export const STATUS_META: Record<Status, StatusMeta> = {
  approval: { label: "Approval", tone: "amber", section: "attention" },
  input: { label: "Input", tone: "lavender", section: "attention" },
  action: { label: "Action", tone: "amber", section: "attention" },
  request: { label: "Request", tone: "lavender", section: "attention" },
  failed: { label: "Failed", tone: "red", section: "attention" },
  limited: { label: "Limit reached", tone: "orange", section: "attention" },
  woke: { label: "Woke up", tone: "green", section: "attention" },
  done: { label: "Done", tone: "green", section: "done" },
  working: { label: "Working", tone: "blue", section: "working" },
  waiting: { label: "Waiting", tone: "muted", section: "working" },
};

export interface SectionMeta {
  readonly key: Section;
  readonly title: string;
}

/** Display order. Rows keep the order the host sent within each section. */
export const SECTIONS: readonly SectionMeta[] = [
  { key: "attention", title: "Needs attention" },
  { key: "done", title: "Done" },
  { key: "working", title: "Working" },
  { key: "recent", title: "Recently finished" },
];

export interface RowSide {
  readonly text: string;
  /** null for the plain muted time on recently finished rows. */
  readonly tone: Tone | null;
  /** Hover tooltip with the exact time, only for relative times. */
  readonly tooltip: string | null;
}

const EMPTY_SIDE: RowSide = { text: "", tone: null, tooltip: null };

/**
 * What sits at the right of a row.
 * - Needs attention: the coloured word ("Approval", "Input", "Failed"…).
 * - Done and Working: nothing; the status icon already says it. A status that
 *   does not belong in its section still gets its word so nothing hides.
 * - Recently finished: a relative time ("3m ago").
 */
export function rowSide(row: Row, nowMs: number): RowSide {
  const meta = STATUS_META[row.status];

  if (row.section === "recent") {
    const parsed = parseTime(row.finishedAt);
    if (parsed === null) return EMPTY_SIDE;
    return { text: relativeTime(parsed, nowMs), tone: null, tooltip: absoluteTime(parsed) };
  }

  if (row.section !== "attention" && meta.section === row.section) return EMPTY_SIDE;

  return { text: meta.label, tone: meta.tone, tooltip: null };
}

export type NoticeIcon = "power" | "spinner" | "alert" | "check" | "cup";

export interface Notice {
  readonly icon: NoticeIcon;
  readonly text: string;
  readonly tone: Tone;
}

const ERROR_COPY: Record<ErrorReason, Notice> = {
  "no-cli": {
    icon: "alert",
    text: "Install the t3 command from T3 Code's settings.",
    tone: "amber",
  },
  rejected: {
    icon: "alert",
    text: "T3 Code refused the connection. Restart T3 Code.",
    tone: "red",
  },
  protocol: {
    icon: "alert",
    text: "This T3 Code version is not supported yet. Update yerba.",
    tone: "amber",
  },
};

/** The message shown instead of rows, or null when rows should be shown. */
export function noticeFor(state: PanelState): Notice | null {
  switch (state.kind) {
    case "closed":
      return { icon: "power", text: "T3 Code is closed", tone: "muted" };
    case "connecting":
      return { icon: "spinner", text: "Connecting to T3 Code…", tone: "muted" };
    case "error":
      return ERROR_COPY[state.reason];
    case "live":
      if (state.rows.length > 0) return null;
      return { icon: "cup", text: "All quiet. Put the kettle on.", tone: "muted" };
  }
}

function parseTime(iso: string | null): number | null {
  if (iso === null) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/** "3m ago", "2h ago", "4d ago", then "Dec 12" (with the year once it is not this year). */
export function relativeTime(ms: number, nowMs: number): string {
  const diff = Math.max(0, nowMs - ms);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date(nowMs).getFullYear();
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(date);
}

/** Exact local time for the hover tooltip. */
export function absoluteTime(ms: number): string {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
}
