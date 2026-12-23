/** Defaults. The build replaces this file from config.local.json, which stays out of Git. */
export interface LocalSpace {
  readonly id: string;
  readonly name: string;
  /** Exact project title or folder name. */
  readonly projectNames: readonly string[];
}

export const LOCAL_SPACES: readonly LocalSpace[] = [];
/** Space id to image URL. */
export const LOCAL_SPACE_LOGOS: Readonly<Record<string, string>> = {};

/** How spaces-bar shows statuses: one mark per tile, or a glow and every symbol at once. */
export type LocalBarStyle = "marks" | "glow";
export const LOCAL_BAR_STYLE: LocalBarStyle = "marks";

/** What dragging in the bar does: scroll it, or move the space or project under the pointer. */
export type LocalBarDrag = "scroll" | "reorder";
export const LOCAL_BAR_DRAG: LocalBarDrag = "scroll";
