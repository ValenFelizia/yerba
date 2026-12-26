// oxlint-disable t3code/no-mock-soup-in-tests -- The picker reads these directly; there is no fixture seam for them.
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { openCommandPalette } from "~/commandPaletteBus";
import { CommandPalette } from "~/components/CommandPalette";
import type { Project } from "~/types";
import { useUiStateStore } from "~/uiStateStore";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({ projects: [] as ReadonlyArray<Project> }));
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useProjects: () => state.projects,
}));
vi.mock("~/state/server", async (original) => {
  const { Atom } = await import("effect/reactivity");
  const { THREAD_JUMP_KEYBINDING_COMMANDS } = await import("@t3tools/contracts/keybindings");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  // T3 Code's own jump keys, which it only turns on in the desktop app.
  const keybindings = compileResolvedKeybindingsConfig(
    THREAD_JUMP_KEYBINDING_COMMANDS.map((command, index) => ({ key: `mod+${index + 1}`, command })),
  );
  return {
    ...(await original<typeof import("~/state/server")>()),
    primaryServerKeybindingsAtom: Atom.make(keybindings),
  };
});
vi.mock("~/hooks/useScratchProject", () => ({
  useScratchProject: () => ({
    scratchEnvironmentId: () => "local",
    scratchWorkspaceRootFor: () => "/scratch",
  }),
}));

const makeProject = (title: string, pinnedAt: string | null = null): Project => ({
  id: ProjectId.make(title),
  environmentId: EnvironmentId.make("local"),
  title,
  workspaceRoot: `/work/${title}`,
  repositoryIdentity: null,
  defaultModelSelection: null,
  createdAt: "2026-03-01T00:00:00.000Z",
  updatedAt: "2026-03-01T00:00:00.000Z",
  scripts: [],
  pinnedAt,
});

const NAMES = ["alder", "birch", "cedar", "dogwood", "elm"];
const shownRows = () =>
  page
    .getByRole("option")
    .elements()
    .map((row) => [...NAMES, "No project"].find((name) => row.textContent?.includes(name)));
/** The digit of each project row's jump shortcut, top to bottom. */
const shownNumbers = () =>
  page
    .getByRole("option")
    .elements()
    .filter((row) => !row.textContent?.includes("No project"))
    .map((row) => row.querySelector("[data-slot=command-shortcut]")?.textContent?.slice(-1));

it("lists the filtered projects first and holds every row in place when one is pinned", async () => {
  state.projects = NAMES.map((name) => makeProject(name));
  useUiStateStore.setState({ sidebarProjectScopeKeys: [] });
  await using screen = await render(<CommandPalette>{null}</CommandPalette>);

  openCommandPalette({ open: "new-thread-in" });
  await expect.element(page.getByText("In your filter")).not.toBeInTheDocument();
  await vi.waitFor(() => expect(shownRows()).toHaveLength(6));
  const unfiltered = shownRows();

  useUiStateStore.setState({
    sidebarProjectScopeKeys: ["local:/work/dogwood", "local:/work/birch"],
  });
  await expect.element(page.getByText("In your filter")).toBeInTheDocument();
  const inFilter = (name: string | undefined) => name === "birch" || name === "dogwood";
  const expected = [
    ...unfiltered.filter(inFilter),
    ...unfiltered.filter((name) => !inFilter(name)),
  ];
  expect(shownRows()).toEqual(expected);
  expect(shownNumbers()).toEqual(["1", "2", "3", "4", "5"]);

  state.projects = NAMES.map((name) =>
    makeProject(name, name === "elm" ? "2026-03-02T00:00:00.000Z" : null),
  );
  await screen.rerender(<CommandPalette>{null}</CommandPalette>);
  await userEvent.keyboard("{ArrowDown}");
  expect(shownRows()).toEqual(expected);
});
