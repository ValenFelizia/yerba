import "~/index.css";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { SidebarProvider } from "~/components/ui/sidebar";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { makeThreadFixture } from "~/test-fixtures";
import { render } from "../../../test/render";
import { SpacesBar } from "./SpacesBar";
import { useSpacesBar } from "./useSpacesBar";

vi.mock("../localConfig", () => ({
  LOCAL_SPACES: [{ id: "builtin:studio", name: "Studio", projectNames: ["web", "api"] }],
  LOCAL_SPACE_LOGOS: { "builtin:studio": "data:image/svg+xml,<svg/>" },
  LOCAL_BAR_STYLE: "marks",
}));

const environmentId = EnvironmentId.make("local");

function group(id: string, displayName = id): SidebarProjectSnapshot {
  const project = {
    id: ProjectId.make(id),
    environmentId,
    title: displayName,
    workspaceRoot: `/projects/${id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
  };
  return {
    ...project,
    projectKey: id,
    displayName,
    groupedProjectCount: 1,
    environmentPresence: "local-only",
    allRemoteMembersAreDesktopLocal: false,
    allRemoteMembersAreWsl: false,
    memberProjects: [{ ...project, physicalProjectKey: id, environmentLabel: "Laptop" }],
    memberProjectRefs: [{ environmentId, projectId: project.id }],
    remoteEnvironmentLabels: [],
    pinned: false,
    archived: false,
  };
}

function thread(projectId: string, name: string, state: Partial<EnvironmentThreadShell> = {}) {
  return {
    ...makeThreadFixture({
      id: ThreadId.make(`${projectId}-${name}`),
      environmentId,
      projectId: ProjectId.make(projectId),
      title: `${projectId} ${name}`,
    }),
    ...state,
  } as EnvironmentThreadShell;
}

const runtime = (status: string, lastErrorClass?: string) =>
  ({ status, lastErrorClass }) as unknown as EnvironmentThreadShell["runtime"];
const input = { hasPendingUserInput: true };
const NO_DELEGATES: ReadonlySet<string> = new Set();

const openSettings = vi.fn();
const projectActions = {
  newThread: vi.fn(),
  copyPath: vi.fn(),
  canPin: () => true,
  setPinned: vi.fn(),
};

function Harness(props: {
  barStyle?: "marks" | "glow";
  groups: readonly SidebarProjectSnapshot[];
  threads?: readonly EnvironmentThreadShell[];
}) {
  const [scope, setScope] = useState<readonly string[]>([]);
  const state = useSpacesBar({
    scopeGroups: props.groups,
    projectScopeKeys: scope,
    threads: props.threads ?? [],
    delegatedUnderParent: NO_DELEGATES,
  });
  return (
    <SidebarProvider>
      <div className="w-64">
        <SpacesBar
          state={state}
          scopeGroups={props.groups}
          projectScopeKeys={scope}
          onSetProjectScopeKeys={setScope}
          onToggleProjectScopeKey={(key) =>
            setScope((keys) =>
              keys.includes(key) ? keys.filter((item) => item !== key) : [...keys, key],
            )
          }
          onOpenProjectSettings={openSettings}
          projectActions={projectActions}
          {...(props.barStyle ? { barStyle: props.barStyle } : {})}
          onOpenAddProject={vi.fn()}
          onFocus={vi.fn()}
        />
      </div>
      <output data-testid="scope">{scope.join(",")}</output>
      <output data-testid="listed">{state.threads.map((item) => item.title).join(",")}</output>
    </SidebarProvider>
  );
}

const button = (name: RegExp) => page.getByRole("button", { name });
const expectText = (testId: "scope" | "listed", text: string) =>
  expect.poll(() => page.getByTestId(testId).element().textContent).toBe(text);

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("SpacesBar", () => {
  it("opens a space beside its projects and narrows to one of them", async () => {
    await using _screen = await render(
      <Harness groups={[group("web"), group("api"), group("notes")]} />,
    );
    // Closed, a space stands for its projects. A project outside every space stays in the row.
    await expect.element(button(/^web/)).not.toBeInTheDocument();
    await expect.element(button(/^notes/)).toBeVisible();

    await userEvent.click(button(/^Studio/));
    await expectText("scope", "web,api");
    await userEvent.click(button(/^api/));
    await expectText("scope", "api");
    await expect.element(button(/^web/)).toBeVisible();

    // The chosen project again returns to its space, and a loose one closes the space.
    await userEvent.click(button(/^api/));
    await expectText("scope", "web,api");
    await userEvent.click(button(/^notes/));
    await expectText("scope", "notes");
    await expect.element(button(/^web/)).not.toBeInTheDocument();
    await userEvent.click(button(/^notes/));
    await expectText("scope", "");
  });

  it("sums each project up in one mark, what needs the user first", async () => {
    await using _screen = await render(
      <Harness
        groups={["a", "b", "c", "d", "e"].map((id) => group(id))}
        threads={[
          thread("a", "waiting", { runtime: runtime("idle") }),
          thread("a", "working", { runtime: runtime("running") }),
          thread("a", "limited", { runtime: runtime("failed", "usage_limit") }),
          thread("a", "input", input),
          thread("a", "snoozed", {
            snoozedAt: "2026-01-01T00:00:00.000Z",
            snoozedUntil: "2099-01-01T00:00:00.000Z",
          }),
          thread("b", "failed", { runtime: runtime("failed") }),
          thread("b", "working", { runtime: runtime("running") }),
          thread("c", "working", { runtime: runtime("running") }),
          thread("c", "settled", { runtime: runtime("failed"), settledOverride: "settled" }),
          thread("d", "limited", { runtime: runtime("failed", "usage_limit") }),
          thread("d", "waiting", { runtime: runtime("idle") }),
          thread("e", "working", { runtime: runtime("running") }),
          thread("e", "done", {
            latestRun: { status: "completed", completedAt: "2026-01-02T00:00:00.000Z" },
            lastVisitedAt: "2026-01-01T00:00:00.000Z",
          } as Partial<EnvironmentThreadShell>),
        ]}
      />,
    );
    const marks = (name: RegExp) =>
      [...button(name).element().querySelectorAll("[data-mark]")].map((mark) =>
        mark.getAttribute("data-mark"),
      );
    expect(marks(/^a, /)).toEqual(["pending"]);
    expect(marks(/^b, /)).toEqual(["pending"]);
    expect(marks(/^c, /)).toEqual(["working"]);
    expect(marks(/^d, /)).toEqual([]);
    expect(marks(/^e, /)).toEqual(["done"]);
    expect(button(/^b, /).element().getAttribute("aria-label")).toContain("Failed 1");
    // The tile of every project would only repeat the others, and a chosen one has its list below.
    expect(marks(/^All projects/)).toEqual([]);
    await userEvent.click(button(/^c, /));
    expect(marks(/^c, /)).toEqual([]);
  });

  it("lists only pending threads until they resolve or the scope changes", async () => {
    const groups = [group("web"), group("api"), group("notes")];
    const threads = [
      thread("web", "input", input),
      thread("api", "quiet"),
      thread("notes", "input", input),
    ];
    await using screen = await render(<Harness groups={groups} threads={threads} />);
    const mark = () =>
      button(/^Studio/)
        .element()
        .querySelector("[data-mark]");
    const onlyPending = async () => {
      await userEvent.click(button(/^Manage spaces/));
      await userEvent.click(page.getByRole("menuitemcheckbox", { name: /^Only pending/ }));
    };
    // Closed, the space speaks for its projects. Open, they speak for themselves.
    expect(mark()?.getAttribute("data-mark")).toBe("pending");
    await userEvent.click(button(/^Studio/));
    expect(mark()).toBeNull();
    await onlyPending();
    await expectText("listed", "web input");
    await userEvent.click(button(/^Only pending/));
    await expectText("listed", "web input,api quiet,notes input");

    await onlyPending();
    await userEvent.click(button(/^notes/));
    await expectText("listed", "web input,api quiet,notes input");

    await userEvent.click(button(/^Studio/));
    await onlyPending();
    await expectText("listed", "web input");
    await screen.rerender(
      <Harness groups={groups} threads={[thread("web", "input"), threads[1]!]} />,
    );
    await expectText("listed", "web input,api quiet");
  });

  it("keeps edited members and an uploaded logo after a reload", async () => {
    const groups = [group("web"), group("api"), group("notes")];
    const menu = async (item: string) => {
      await userEvent.click(button(/^Manage spaces/));
      await userEvent.click(page.getByRole("menuitem", { name: /Studio/ }));
      await userEvent.click(page.getByRole("menuitem", { name: item }));
    };
    const logo = (root: Element) =>
      root.querySelector<HTMLImageElement>('[data-space-logo="builtin:studio"]')?.src;
    {
      await using screen = await render(<Harness groups={groups} />);
      await menu("Choose projects…");
      await userEvent.click(page.getByRole("checkbox", { name: "notes" }));
      await userEvent.click(page.getByRole("button", { name: "Save" }));

      const canvas = document.createElement("canvas");
      canvas.width = 6;
      canvas.height = 3;
      canvas.getContext("2d")!.fillRect(0, 0, 6, 3);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
      await menu("Replace image…");
      await userEvent.upload(
        page.getByTestId("space-logo-file-input"),
        new File([blob!], "logo.png", { type: "image/png" }),
      );
      await expect.poll(() => logo(screen.container)).toMatch(/^data:image\/png/);
    }
    await using screen = await render(<Harness groups={groups} />);
    expect(logo(screen.container)).toMatch(/^data:image\/png/);
    await userEvent.click(button(/^Studio/));
    await expectText("scope", "web,api,notes");
  });

  it("shows every status at once in the glow style, except on an open space", async () => {
    await using _screen = await render(
      <Harness
        barStyle="glow"
        groups={["web", "api", "notes", "misc"].map((id) => group(id))}
        threads={[
          thread("web", "input", input),
          thread("web", "working", { runtime: runtime("running") }),
          thread("web", "done", {
            latestRun: { status: "completed", completedAt: "2026-01-02T00:00:00.000Z" },
            lastVisitedAt: "2026-01-01T00:00:00.000Z",
          } as Partial<EnvironmentThreadShell>),
          thread("notes", "failed", { runtime: runtime("failed") }),
          thread("notes", "input", input),
          thread("notes", "snoozed", {
            snoozedAt: "2026-01-01T00:00:00.000Z",
            snoozedUntil: "2099-01-01T00:00:00.000Z",
          }),
        ]}
      />,
    );
    const shown = (name: RegExp) => {
      const tile = button(name).element();
      return [
        tile.querySelector("[data-glow]")?.getAttribute("data-glow"),
        ...[...tile.querySelectorAll("[data-symbol]")].map((item) =>
          item.getAttribute("data-symbol"),
        ),
      ];
    };
    expect(shown(/^All projects/)).toEqual(["failed", "snoozed", "working", "done"]);
    expect(shown(/^Studio/)).toEqual(["pending", "working", "done"]);
    expect(shown(/^notes/)).toEqual(["failed", "snoozed"]);
    expect(shown(/^misc/)).toEqual([undefined]);
    await userEvent.click(button(/^Studio/));
    expect(shown(/^Studio/)).toEqual([undefined]);
    await userEvent.click(button(/^web/));
    expect(shown(/^web/)).toEqual(["pending", "working", "done"]);
  });

  it("opens a menu with the counts on right click in the glow style only", async () => {
    const groups = [group("notes"), group("misc")];
    const threads = [thread("notes", "one", input), thread("notes", "two", input)];
    const item = (name: string) => page.getByRole("menuitem", { name });
    {
      await using _screen = await render(
        <Harness barStyle="glow" groups={groups} threads={threads} />,
      );
      await userEvent.click(button(/^notes/), { button: "right" });
      await expect
        .poll(() => page.getByRole("menu").element().textContent)
        .toMatch(/^notesInput2New thread/);
      await userEvent.click(item("New thread"));
      expect(projectActions.newThread).toHaveBeenCalledExactlyOnceWith(groups[0]);
      await userEvent.click(button(/^misc/), { button: "right" });
      await userEvent.click(item("Copy path"));
      expect(projectActions.copyPath).toHaveBeenCalledExactlyOnceWith(groups[1]);
      await userEvent.click(button(/^misc/), { button: "right" });
      await userEvent.click(item("Pin project"));
      expect(projectActions.setPinned).toHaveBeenCalledExactlyOnceWith(groups[1], true);
      await userEvent.click(button(/^misc/), { button: "right" });
      await userEvent.click(item("Project settings"));
      expect(openSettings).toHaveBeenCalledExactlyOnceWith(groups[1]);
    }
    await using _screen = await render(<Harness groups={groups} threads={threads} />);
    await userEvent.click(button(/^notes/), { button: "right" });
    expect(openSettings).toHaveBeenLastCalledWith(groups[0]);
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  });
});
