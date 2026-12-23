import { useState, type ComponentProps, type DragEvent } from "react";

type Side = "before" | "after";

const DRAG_TYPE = "application/x-yerba-bar-tile";

/** The index that puts an item on one side of another, once it is out of the list. */
export function dropIndex(from: number, target: number, side: Side): number {
  const slot = side === "before" ? target : target + 1;
  return from < slot ? slot - 1 : slot;
}

/**
 * Lets tiles trade places by dragging. A tile only lands beside one of its own section: spaces
 * among spaces, and projects among the ones they are listed with.
 */
export function useTileDrag(
  onMove: (section: readonly string[], from: number, to: number) => void,
) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ readonly tile: string; readonly side: Side } | null>(null);
  const end = () => {
    setDragged(null);
    setDrop(null);
  };
  return (scope: string, id: string, section: readonly string[]): ComponentProps<"button"> => {
    // A project can be in two spaces, so its id alone does not name a tile.
    const prefix = `${scope}|`;
    const tile = `${prefix}${id}`;
    const sideAt = (event: DragEvent<HTMLElement>): Side => {
      const box = event.currentTarget.getBoundingClientRect();
      const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
      return event.clientX < box.left + box.width / 2 !== rtl ? "before" : "after";
    };
    const from = dragged?.startsWith(prefix) ? section.indexOf(dragged.slice(prefix.length)) : -1;
    const accepts = (event: DragEvent) =>
      from !== -1 && dragged !== tile && event.dataTransfer.types.includes(DRAG_TYPE);
    const state = {
      "data-dragging": dragged === tile ? "" : undefined,
      "data-drop": drop?.tile === tile ? drop.side : undefined,
    };
    return {
      ...state,
      draggable: true,
      onDragStart: (event) => {
        event.dataTransfer.setData(DRAG_TYPE, "");
        event.dataTransfer.effectAllowed = "move";
        setDragged(tile);
      },
      onDragEnd: end,
      onDragOver: (event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        const side = sideAt(event);
        if (drop?.tile !== tile || drop.side !== side) setDrop({ tile, side });
      },
      onDragLeave: () => setDrop((current) => (current?.tile === tile ? null : current)),
      onDrop: (event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        const to = dropIndex(from, section.indexOf(id), sideAt(event));
        if (to !== from) onMove(section, from, to);
        end();
      },
    };
  };
}

/** Classes for a tile that can be dragged: faded while it is, with a line where one would land. */
export const TILE_DRAG_CLASS =
  "*:pointer-events-none data-dragging:opacity-40 data-drop:after:absolute data-drop:after:inset-y-1 data-drop:after:w-0.5 data-drop:after:rounded-full data-drop:after:bg-primary data-[drop=before]:after:-start-0.5 data-[drop=after]:after:-end-0.5";
