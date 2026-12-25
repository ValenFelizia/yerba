import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import type { BarItem, BarView } from "./barLayout";
import type { ResolvedSidebarSpace } from "./sidebarSpaces";

/** Roots whose keys belong to themselves, not to the spaces bar. */
export const SPACE_SHORTCUT_IGNORED_SELECTOR =
  '[role="dialog"]:not([data-slot="sidebar"]), [aria-modal="true"]:not([data-slot="sidebar"]), [role="menu"], [role="listbox"], [role="combobox"], [data-slot$="popup"]:not([data-slot="sidebar"])';

/** Open modals that own the keyboard even when focus falls to document.body. */
export const SPACE_SHORTCUT_OPEN_MODAL_SELECTOR =
  '[data-slot="dialog-popup"][data-open], [data-slot="alert-dialog-popup"][data-open], [data-slot="sheet-popup"][data-open]:not([data-slot="sidebar"])';

export interface SpaceShortcutKeyEvent {
  readonly code: string;
  readonly key: string;
  readonly keyCode?: number | undefined;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly repeat: boolean;
  readonly isComposing: boolean;
  readonly defaultPrevented: boolean;
  getModifierState?: ((key: string) => boolean) | undefined;
}

export type SpaceShortcutTarget =
  | { readonly kind: "space"; readonly space: ResolvedSidebarSpace }
  | { readonly kind: "project"; readonly group: SidebarProjectSnapshot };

/**
 * The digit of an Alt+top-row-digit shortcut (0..9), or null when the event is not one or
 * belongs to something else (AltGr, the numeric keypad, macOS Option typing, key repeat, IME).
 */
export function spaceShortcutDigit(
  event: SpaceShortcutKeyEvent,
  options: { readonly isMac: boolean; readonly editableFocused: boolean },
): number | null {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229) {
    return null;
  }
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  if (event.getModifierState?.("AltGraph")) return null;
  // On macOS, Option+digit types printable ASCII in some layouts (UK `#`, German `[`).
  if (options.isMac && options.editableFocused && /^[!-/:-~]$/.test(event.key)) return null;
  const match = /^Digit([0-9])$/.exec(event.code);
  return match ? Number(match[1]) : null;
}

/** Tooltip label for a slot: `Alt+1`, or `⌥1` on macOS. */
export function spaceShortcutLabel(digit: number, isMac: boolean): string {
  return `${isMac ? "⌥" : "Alt+"}${digit}`;
}

/** The tiles Alt+1..Alt+9 choose, in bar order. Visiting hidden tiles keep no slot. */
export function spaceShortcutTargets(bar: {
  readonly view: BarView;
  readonly items: readonly BarItem[];
}): SpaceShortcutTarget[] {
  const targets: SpaceShortcutTarget[] = [];
  for (const item of bar.items) {
    if (targets.length === 9) break;
    if (item.visiting) continue;
    if (bar.view === "spaces" && item.kind === "space") {
      targets.push({ kind: "space", space: item.space });
    } else if (bar.view === "projects" && item.kind === "project") {
      targets.push({ kind: "project", group: item.group });
    }
  }
  return targets;
}
