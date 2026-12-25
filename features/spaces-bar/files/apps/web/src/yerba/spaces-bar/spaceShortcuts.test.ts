import { describe, expect, it } from "vite-plus/test";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import type { BarItem } from "./barLayout";
import type { ResolvedSidebarSpace } from "./sidebarSpaces";
import {
  spaceShortcutDigit,
  spaceShortcutLabel,
  spaceShortcutTargets,
  type SpaceShortcutKeyEvent,
} from "./spaceShortcuts";

function event(overrides: Partial<SpaceShortcutKeyEvent> = {}): SpaceShortcutKeyEvent {
  return {
    code: "Digit1",
    key: "1",
    altKey: true,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    repeat: false,
    isComposing: false,
    defaultPrevented: false,
    ...overrides,
  };
}

const desktop = { isMac: false, editableFocused: false };

describe("space shortcuts", () => {
  it("matches Alt and a top-row digit, including zero", () => {
    for (let digit = 0; digit <= 9; digit += 1) {
      expect(
        spaceShortcutDigit(event({ code: `Digit${digit}`, key: String(digit) }), desktop),
      ).toBe(digit);
    }
  });

  it("ignores other modifiers, AltGr, the numeric keypad, repeats and IME", () => {
    expect(spaceShortcutDigit(event({ altKey: false }), desktop)).toBeNull();
    expect(spaceShortcutDigit(event({ ctrlKey: true }), desktop)).toBeNull();
    expect(spaceShortcutDigit(event({ metaKey: true }), desktop)).toBeNull();
    expect(spaceShortcutDigit(event({ shiftKey: true }), desktop)).toBeNull();
    expect(spaceShortcutDigit(event({ code: "Numpad1" }), desktop)).toBeNull();
    expect(
      spaceShortcutDigit(event({ getModifierState: (key) => key === "AltGraph" }), desktop),
    ).toBeNull();
    expect(spaceShortcutDigit(event({ repeat: true }), desktop)).toBeNull();
    expect(spaceShortcutDigit(event({ isComposing: true }), desktop)).toBeNull();
    expect(spaceShortcutDigit(event({ defaultPrevented: true }), desktop)).toBeNull();
    expect(spaceShortcutDigit(event({ code: "KeyA", key: "a" }), desktop)).toBeNull();
  });

  it("reads physical digits, so non-US layouts and macOS Option typing work", () => {
    // AZERTY Alt+Digit1 reports "&" off macOS.
    expect(spaceShortcutDigit(event({ code: "Digit1", key: "&" }), desktop)).toBe(1);
    // On macOS a focused editor keeps printable ASCII from Option+digit (UK `#`, German `[`).
    const macEditing = { isMac: true, editableFocused: true };
    expect(spaceShortcutDigit(event({ code: "Digit3", key: "#" }), macEditing)).toBeNull();
    expect(spaceShortcutDigit(event({ code: "Digit7", key: "[" }), macEditing)).toBeNull();
    // Option+digit that types a non-ASCII symbol still picks.
    expect(spaceShortcutDigit(event({ code: "Digit1", key: "¡" }), macEditing)).toBe(1);
    // Outside an editor, or off macOS, printable ASCII still picks.
    expect(
      spaceShortcutDigit(event({ code: "Digit3", key: "#" }), {
        isMac: true,
        editableFocused: false,
      }),
    ).toBe(3);
    expect(
      spaceShortcutDigit(event({ code: "Digit3", key: "#" }), {
        isMac: false,
        editableFocused: true,
      }),
    ).toBe(3);
  });

  it("labels slots with Alt or the macOS Option symbol", () => {
    expect(spaceShortcutLabel(0, false)).toBe("Alt+0");
    expect(spaceShortcutLabel(9, false)).toBe("Alt+9");
    expect(spaceShortcutLabel(0, true)).toBe("⌥0");
    expect(spaceShortcutLabel(9, true)).toBe("⌥9");
  });

  it("numbers visible tiles in bar order, skipping visiting ones and stopping at 9", () => {
    const group = (key: string) => ({ projectKey: key }) as unknown as SidebarProjectSnapshot;
    const space = (id: string) => ({ id, name: id, keys: [] }) as unknown as ResolvedSidebarSpace;
    const spacesView: readonly BarItem[] = [
      { kind: "space", space: space("one"), groups: [], open: false, visiting: false },
      { kind: "space", space: space("hidden"), groups: [], open: false, visiting: true },
      { kind: "project", group: group("loose"), visiting: true },
      ...Array.from({ length: 9 }, (_, index) => ({
        kind: "space" as const,
        space: space(`s${index + 2}`),
        groups: [],
        open: false,
        visiting: false,
      })),
    ];
    const spaceTargets = spaceShortcutTargets({ view: "spaces", items: spacesView });
    expect(spaceTargets).toHaveLength(9);
    expect(
      spaceTargets.map((target) =>
        target.kind === "space" ? target.space.id : target.group.projectKey,
      ),
    ).toEqual(["one", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9"]);

    const projectsView: readonly BarItem[] = [
      { kind: "space", space: space("open"), groups: [], open: false, visiting: true },
      { kind: "project", group: group("web"), visiting: false },
      { kind: "project", group: group("hidden"), visiting: true },
      { kind: "project", group: group("api"), visiting: false },
    ];
    const projectTargets = spaceShortcutTargets({ view: "projects", items: projectsView });
    expect(
      projectTargets.map((target) =>
        target.kind === "project" ? target.group.projectKey : target.space.id,
      ),
    ).toEqual(["web", "api"]);
    expect(spaceShortcutTargets({ view: "spaces", items: projectsView })).toEqual([]);
  });
});
