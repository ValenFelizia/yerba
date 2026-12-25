import "~/index.css";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { isMacPlatform } from "@t3tools/shared/keybindings";
import { useState, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { commands, page, userEvent } from "vite-plus/test/browser";

import { useCommandPalettePopupMount } from "~/commandPaletteStore";
import { dismissContextMenu } from "~/contextMenuFallback";
import { SidebarProvider } from "~/components/ui/sidebar";
import { SharedTooltipProvider } from "~/components/ui/shared-tooltip";
import { useComposerDraftStore } from "~/composerDraftStore";
import { registerModelPickerContent } from "~/modelPickerVisibility";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { makeThreadFixture } from "~/test-fixtures";
import { type ThreadPopout, useThreadPopoutStore } from "~/threadPopoutStore";
import { act, render } from "../../../test/render";
import { SpacesBar } from "./SpacesBar";
import { threadKeyOf } from "./statusEntries";
import { useSpacesBar } from "./useSpacesBar";

vi.mock("../localConfig", () => ({
  LOCAL_SPACES: [{ id: "builtin:studio", name: "Studio", projectNames: ["web", "api"] }],
  LOCAL_SPACE_LOGOS: { "builtin:studio": "data:image/svg+xml,<svg/>" },
  LOCAL_BAR_STYLE: "marks",
  LOCAL_BAR_DRAG: "scroll",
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
const LOADED_CONFIGS = new Map([[environmentId, {}]]);

const openSettings = vi.fn();
const projectActions = {
  newThread: vi.fn(),
  copyPath: vi.fn(),
  canPin: () => true,
  setPinned: vi.fn(),
};

function Harness(props: {
  barStyle?: "marks" | "glow";
  barDrag?: "scroll" | "reorder";
  groups: readonly SidebarProjectSnapshot[];
  threads?: readonly EnvironmentThreadShell[];
  initialScope?: readonly string[];
  activeThreadKey?: string | null;
  onSettleThreads?: (threadKeys: readonly string[]) => void;
  sharedTooltip?: boolean;
  extra?: ReactNode;
}) {
  const [scope, setScope] = useState<readonly string[]>(props.initialScope ?? []);
  const state = useSpacesBar({
    scopeGroups: props.groups,
    projectScopeKeys: scope,
    threads: props.threads ?? [],
    delegatedUnderParent: NO_DELEGATES,
    activeThreadKey: props.activeThreadKey ?? null,
    serverConfigs: LOADED_CONFIGS,
  });
  const content = (
    <>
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
          onSettleThreads={props.onSettleThreads ?? vi.fn()}
          {...(props.barStyle ? { barStyle: props.barStyle } : {})}
          {...(props.barDrag ? { barDrag: props.barDrag } : {})}
          onOpenAddProject={vi.fn()}
          onFocus={vi.fn()}
        />
      </div>
      <output data-testid="scope">{scope.join(",")}</output>
      <output data-testid="listed">{state.threads.map((item) => item.title).join(",")}</output>
      {props.extra}
    </>
  );
  return (
    <SidebarProvider>
      {props.sharedTooltip ? <SharedTooltipProvider>{content}</SharedTooltipProvider> : content}
    </SidebarProvider>
  );
}

function PaletteMarker() {
  useCommandPalettePopupMount();
  return null;
}

const button = (name: RegExp) => page.getByRole("button", { name });
const expectText = (testId: "scope" | "listed", text: string) =>
  expect.poll(() => page.getByTestId(testId).element().textContent).toBe(text);

const saveSpaces = (
  spaces: ReadonlyArray<{ id: string; name: string; projectKeys: readonly string[] }>,
) => localStorage.setItem("t3.sidebar.spaces.v1", JSON.stringify(spaces));
const saveLayout = (layout: {
  view?: "spaces" | "projects";
  hidden?: readonly string[];
  order?: readonly string[];
}) =>
  localStorage.setItem(
    "t3.sidebar.bar.v1",
    JSON.stringify({ view: null, order: [], hidden: [], shown: [], ...layout }),
  );
const shortcutLabel = (digit: number) =>
  `${isMacPlatform(navigator.platform) ? "⌥" : "Alt+"}${digit}`;
const pressAlt = (digit: number) => userEvent.keyboard(`{Alt>}${digit}{/Alt}`);

async function dispatchKey(target: EventTarget, init: KeyboardEventInit) {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  await act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function mockNavigatorPlatform(platform: string): () => void {
  const own = Object.getOwnPropertyDescriptor(navigator, "platform");
  Object.defineProperty(navigator, "platform", { configurable: true, get: () => platform });
  return () => {
    if (own) Object.defineProperty(navigator, "platform", own);
    else Reflect.deleteProperty(navigator, "platform");
  };
}

const tooltipShortcut = () =>
  document.querySelector('[data-slot="tooltip-popup"] [data-slot="kbd"]')?.textContent ?? null;

const openList = () => userEvent.click(button(/^Full list/));
const row = (name: RegExp) => page.getByRole("option", { name });
const menuItem = (name: string | RegExp) => page.getByRole("menuitem", { name });
const rightClick = (name: RegExp) => userEvent.click(button(name), { button: "right" });

beforeEach(() => {
  localStorage.clear();
  useThreadPopoutStore.setState({ popouts: [] });
  vi.clearAllMocks();
  // A test that opens a context menu without choosing an item must not leak it into the next one.
  dismissContextMenu();
});

describe("SpacesBar", () => {
  it("opens a space beside its projects and narrows to one of them", async () => {
    await using _screen = await render(
      <Harness groups={[group("web"), group("api"), group("notes")]} />,
    );
    // Closed, a space stands for its projects.
    await expect.element(button(/^web/)).not.toBeInTheDocument();

    await userEvent.click(button(/^Studio/));
    await expectText("scope", "web,api");
    await userEvent.click(button(/^api/));
    await expectText("scope", "api");
    await expect.element(button(/^web/)).toBeVisible();

    // The chosen project again returns to its space, and that space again to everything.
    await userEvent.click(button(/^api/));
    await expectText("scope", "web,api");
    await userEvent.click(button(/^Studio/));
    await expectText("scope", "");

    // The other view has every project and no spaces.
    await userEvent.click(button(/^Bar options/));
    await userEvent.click(page.getByRole("menuitemradio", { name: "Projects" }));
    await expect.element(button(/^notes/)).toBeVisible();
    await expect.element(button(/^Studio/)).not.toBeInTheDocument();
  });

  it("finds anything in the full list, and keeps it in the bar while it is chosen", async () => {
    await using _screen = await render(
      <Harness
        groups={[group("web"), group("api"), group("notes")]}
        threads={[thread("notes", "input", input)]}
      />,
    );
    // The bar has no tile for this project, so the list's button speaks for it.
    await expect.element(button(/^Full list, with pending/)).toBeVisible();
    await openList();
    await userEvent.keyboard("not{Enter}");
    await expectText("scope", "notes");
    await expect.element(button(/^notes/)).toBeVisible();
    await expect.element(row(/notes/)).not.toBeInTheDocument();
    await userEvent.click(button(/^All projects/));
    await expect.element(button(/^notes/)).not.toBeInTheDocument();
  });

  it("hides a project from the bar and brings it back from the list", async () => {
    await using _screen = await render(
      <Harness
        groups={[group("web"), group("api")]}
        threads={[thread("api", "input", input), thread("web", "quiet")]}
      />,
    );
    await userEvent.click(button(/^Studio/));
    await rightClick(/^api/);
    await userEvent.click(menuItem("Hide from the bar"));
    await expect.element(button(/^api/)).not.toBeInTheDocument();
    // Its threads stay, and what it needs moves to the list's button.
    await expectText("listed", "api input,web quiet");
    await expect.element(button(/^Full list, with pending/)).toBeVisible();

    await openList();
    await expect.element(row(/^api/)).not.toBeInTheDocument();
    await userEvent.click(button(/^Hidden/));
    await userEvent.hover(row(/^api/));
    await userEvent.click(button(/^Show in the bar: api/));
    await userEvent.keyboard("api{Enter}");
    await expectText("scope", "api");
    await expect.element(button(/^api/)).toBeVisible();
  });

  it("moves a project to another space", async () => {
    await using _screen = await render(<Harness groups={[group("web"), group("notes")]} />);
    await openList();
    await userEvent.click(row(/^notes/));
    await rightClick(/^notes/);
    await userEvent.click(menuItem(/^Move to space/));
    await userEvent.click(page.getByRole("menuitemradio", { name: "Studio" }));
    await expect.poll(() => document.querySelector("[data-open-space]")).not.toBeNull();
    await userEvent.click(button(/^Studio/));
    await expectText("scope", "web,notes");
  });

  it("drags the strip without choosing, and drags a list row to reorder", async () => {
    const names = Array.from({ length: 12 }, (_, index) => `p${index}`);
    localStorage.setItem(
      "t3.sidebar.bar.v1",
      JSON.stringify({ view: "projects", order: [], hidden: [], shown: [] }),
    );
    await using _screen = await render(<Harness groups={names.map((name) => group(name))} />);
    const strip = page.getByTestId("spaces-bar-strip").element();
    await userEvent.dragAndDrop(button(/^p4/), button(/^p1$/));
    expect(strip.scrollLeft).toBeGreaterThan(50);
    await expectText("scope", "");
    // A plain click right after a drag still chooses.
    await userEvent.click(button(/^p5/));
    await expectText("scope", "p5");
    await userEvent.click(button(/^All projects/));

    await openList();
    await userEvent.dragAndDrop(row(/^p2/), row(/^p0/), { steps: 12 });
    await expect
      .poll(() =>
        [...document.querySelectorAll("[data-row^=p]")]
          .slice(0, 3)
          .map((item) => item.getAttribute("data-row")),
      )
      .toEqual(["p2", "p0", "p1"]);
    await expectText("scope", "");
  });

  it.each(["marks", "glow"] as const)(
    "moves tiles by dragging when configured to, in the %s style",
    async (barStyle) => {
      localStorage.setItem(
        "t3.sidebar.spaces.v1",
        JSON.stringify([{ id: "home", name: "Home", projectKeys: ["notes"] }]),
      );
      const tiles = () =>
        [...page.getByTestId("spaces-bar-strip").element().querySelectorAll("button")].map(
          (tile) => tile.getAttribute("aria-label")!.split(",")[0],
        );
      const end = { targetPosition: { x: 30, y: 18 } };
      const groups = ["web", "api", "notes", "misc"].map((id) => group(id));
      {
        await using _screen = await render(
          <Harness barStyle={barStyle} barDrag="reorder" groups={groups} />,
        );
        expect(tiles()).toEqual(["Studio", "Home"]);
        await userEvent.dragAndDrop(button(/^Studio/), button(/^Home/), end);
        await expect.poll(tiles).toEqual(["Home", "Studio"]);
        // Dragging chooses nothing.
        await expectText("scope", "");

        await userEvent.click(button(/^Studio/));
        await userEvent.dragAndDrop(button(/^web/), button(/^api/), end);
        await expect.poll(tiles).toEqual(["Home", "Studio", "api", "web"]);
        // A project does not land among spaces.
        await userEvent.dragAndDrop(button(/^web/), button(/^Home/));
        expect(tiles()).toEqual(["Home", "Studio", "api", "web"]);
        await expect.poll(() => document.querySelector("[data-dragging], [data-drop]")).toBeNull();

        await userEvent.click(button(/^Bar options/));
        await userEvent.click(page.getByRole("menuitemradio", { name: "Projects" }));
        await userEvent.click(button(/^All projects/));
        await userEvent.dragAndDrop(button(/^misc/), button(/^api/), {
          targetPosition: { x: 5, y: 18 },
        });
        await expect.poll(() => tiles()[0]).toBe("misc");
      }
      // The order survives a reload.
      await using _screen = await render(
        <Harness barStyle={barStyle} barDrag="reorder" groups={groups} />,
      );
      expect(tiles()[0]).toBe("misc");
    },
  );

  it("sums each project up in one mark, what needs the user first", async () => {
    await using _screen = await render(
      <Harness
        groups={["web", "a", "b", "c", "d", "e"].map((id) => group(id))}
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
    await userEvent.click(button(/^Bar options/));
    await userEvent.click(page.getByRole("menuitemradio", { name: "Projects" }));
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
      await userEvent.click(button(/^Bar options/));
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
    await userEvent.click(button(/^api/));
    await expectText("listed", "web input,api quiet,notes input");
    await userEvent.click(button(/^api/));
    await onlyPending();
    await expectText("listed", "web input");
    await screen.rerender(
      <Harness groups={groups} threads={[thread("web", "input"), threads[1]!]} />,
    );
    await expectText("listed", "web input,api quiet");
  });

  it("keeps edited members and an uploaded logo after a reload", async () => {
    const groups = [group("web"), group("api"), group("notes")];
    const edit = async () => {
      await rightClick(/^Studio/);
      await userEvent.click(menuItem("Edit space…"));
    };
    const logo = (root: Element) =>
      root.querySelector<HTMLImageElement>('[data-space-logo="builtin:studio"]')?.src;
    {
      await using screen = await render(<Harness groups={groups} />);
      await edit();
      await userEvent.click(page.getByRole("checkbox", { name: "notes" }));
      await userEvent.click(page.getByRole("button", { name: "Save" }));

      const canvas = document.createElement("canvas");
      canvas.width = 6;
      canvas.height = 3;
      canvas.getContext("2d")!.fillRect(0, 0, 6, 3);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
      await edit();
      await userEvent.click(button(/^Replace image/));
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
    const shown = (name: RegExp) => {
      const tile = button(name).element();
      return [
        tile.querySelector("[data-glow]")?.getAttribute("data-glow"),
        ...[...tile.querySelectorAll("[data-symbol]")].map((item) =>
          item.getAttribute("data-symbol"),
        ),
      ];
    };
    await using _screen = await render(
      <Harness
        barStyle="glow"
        groups={["web", "api", "notes"].map((id) => group(id))}
        threads={[
          thread("web", "input", input),
          thread("web", "working", { runtime: runtime("running") }),
          thread("web", "done", {
            latestRun: { status: "completed", completedAt: "2026-01-02T00:00:00.000Z" },
            lastVisitedAt: "2026-01-01T00:00:00.000Z",
          } as Partial<EnvironmentThreadShell>),
          thread("api", "woke", {
            snoozedAt: "2026-01-01T00:00:00.000Z",
            snoozedUntil: "2026-01-02T00:00:00.000Z",
          }),
          thread("api", "limited", { runtime: runtime("failed", "usage_limit") }),
          thread("notes", "failed", { runtime: runtime("failed") }),
          thread("notes", "input", input),
          thread("notes", "snoozed", {
            snoozedAt: "2026-01-01T00:00:00.000Z",
            snoozedUntil: "2099-01-01T00:00:00.000Z",
          }),
        ]}
      />,
    );
    expect(shown(/^All projects/)).toEqual(["failed", "snoozed", "limited", "working", "done"]);
    expect(shown(/^Studio/)).toEqual(["pending", "limited", "working", "done"]);
    await userEvent.click(button(/^Studio/));
    expect(shown(/^Studio/)).toEqual([undefined]);
    // Back from snooze with nothing running, it is the user's turn.
    expect(shown(/^api/)).toEqual(["pending", "limited"]);
    await userEvent.click(button(/^web/));
    expect(shown(/^web/)).toEqual(["pending", "working", "done"]);

    // A hidden project leaves its space's symbols too.
    await rightClick(/^web/);
    await userEvent.click(menuItem("Hide from the bar"));
    await userEvent.click(button(/^All projects/));
    expect(shown(/^Studio/)).toEqual(["pending", "limited"]);

    await userEvent.click(button(/^Bar options/));
    await userEvent.click(page.getByRole("menuitemradio", { name: "Projects" }));
    await expect.element(button(/^notes/)).toBeVisible();
    expect(shown(/^notes/)).toEqual(["failed", "snoozed"]);
  });

  it("settles only finished opened threads in scope, and hides the item at zero", async () => {
    const finished = {
      latestRun: { status: "completed", completedAt: "2026-01-02T00:00:00.000Z" },
      lastVisitedAt: "2026-01-03T00:00:00.000Z",
    } as Partial<EnvironmentThreadShell>;
    const open = thread("api", "open", finished);
    const drafted = thread("web", "drafted", finished);
    const poppedOut = thread("web", "popped-out", finished);
    useComposerDraftStore
      .getState()
      .setPrompt(scopeThreadRef(drafted.environmentId, drafted.id), "half a follow-up");
    useThreadPopoutStore.setState({
      popouts: [{ key: threadKeyOf(poppedOut) } as unknown as ThreadPopout],
    });
    const settled = [
      thread("web", "done-one", finished),
      thread("web", "done-two", finished),
      thread("api", "done", finished),
      thread("notes", "done", finished),
    ];
    const threads = [
      ...settled,
      open,
      thread("web", "pinned", { ...finished, pinnedAt: "2026-01-01T00:00:00.000Z" }),
      thread("web", "snoozed", {
        ...finished,
        snoozedAt: "2026-01-01T00:00:00.000Z",
        snoozedUntil: "2099-01-01T00:00:00.000Z",
      }),
      thread("web", "settled", { ...finished, settledOverride: "settled" }),
      thread("web", "working", { ...finished, runtime: runtime("running") }),
      thread("web", "waiting", { ...finished, runtime: runtime("idle") }),
      thread("web", "failed", { ...finished, runtime: runtime("failed") }),
      thread("web", "woke", {
        ...finished,
        latestRun: {
          status: "completed",
          completedAt: "2026-01-01T00:00:00.000Z",
        } as EnvironmentThreadShell["latestRun"],
        lastVisitedAt: "2026-01-01T12:00:00.000Z",
        snoozedAt: "2026-01-01T00:00:00.000Z",
        snoozedUntil: "2026-01-02T00:00:00.000Z",
      }),
      thread("web", "input", { ...finished, hasPendingUserInput: true }),
      thread("web", "watching-a-pull-request", {
        ...finished,
        pendingBackgroundTasks: [
          { taskId: "pull-request-watch:1", kind: "monitor" },
        ] as unknown as EnvironmentThreadShell["pendingBackgroundTasks"],
      }),
      thread("web", "working-out-of-reach", {
        ...finished,
        runtime: runtime("running"),
        connectionPhase: "offline",
      }),
      thread("web", "plan-to-approve", {
        ...finished,
        interactionMode: "plan",
        hasActionableProposedPlan: true,
      }),
      thread("web", "in-unloaded-environment", {
        ...finished,
        environmentId: EnvironmentId.make("unloaded"),
      }),
      drafted,
      poppedOut,
      thread("web", "unread", {
        ...finished,
        lastVisitedAt: "2026-01-01T00:00:00.000Z",
      }),
      thread("web", "never-opened", { ...finished, lastVisitedAt: null }),
      thread("web", "cancelled", {
        ...finished,
        latestRun: {
          status: "cancelled",
          completedAt: "2026-01-02T00:00:00.000Z",
        } as EnvironmentThreadShell["latestRun"],
      }),
      thread("web", "never-ran", { lastVisitedAt: "2026-01-03T00:00:00.000Z" }),
      thread("web", "archived", { ...finished, archivedAt: "2026-01-04T00:00:00.000Z" }),
      thread("web", "subagent", {
        ...finished,
        lineage: {
          rootThreadId: ThreadId.make("web-subagent"),
          parentThreadId: ThreadId.make("web-done-one"),
          relationshipToParent: "subagent",
        },
      }),
      thread("web", "side-chat", {
        ...finished,
        lineage: {
          rootThreadId: ThreadId.make("web-done-one"),
          parentThreadId: ThreadId.make("web-done-one"),
          relationshipToParent: null,
          sideChat: true,
        },
      }),
    ] as EnvironmentThreadShell[];
    const keysOf = (items: readonly EnvironmentThreadShell[]) => items.map(threadKeyOf).toSorted();
    {
      const onSettleThreads = vi.fn();
      await using _screen = await render(
        <Harness
          groups={[group("web"), group("api"), group("notes")]}
          threads={threads}
          activeThreadKey={threadKeyOf(open)}
          onSettleThreads={onSettleThreads}
        />,
      );
      await userEvent.click(button(/^Bar options/));
      const item = page.getByRole("menuitem", { name: /^Settle finished threads/ });
      await expect.element(item).toBeVisible();
      expect(item.element().textContent).toContain("4");
      await userEvent.click(item);
      await expect.poll(() => onSettleThreads.mock.calls.length).toBe(1);
      expect([...onSettleThreads.mock.calls[0]![0]].toSorted()).toEqual(keysOf(settled));
    }
    {
      const onSettleThreads = vi.fn();
      await using _screen = await render(
        <Harness
          groups={[group("web"), group("api"), group("notes")]}
          initialScope={["web"]}
          threads={threads}
          activeThreadKey={threadKeyOf(open)}
          onSettleThreads={onSettleThreads}
        />,
      );
      await userEvent.click(button(/^Bar options/));
      const item = page.getByRole("menuitem", { name: /^Settle finished threads/ });
      await expect.element(item).toBeVisible();
      expect(item.element().textContent).toContain("2");
      await userEvent.click(item);
      await expect.poll(() => onSettleThreads.mock.calls.length).toBe(1);
      expect([...onSettleThreads.mock.calls[0]![0]].toSorted()).toEqual(
        keysOf(settled.slice(0, 2)),
      );
    }
    {
      await using _screen = await render(
        <Harness
          groups={[group("web")]}
          threads={[thread("web", "pinned", { ...finished, pinnedAt: "2026-01-01T00:00:00.000Z" })]}
        />,
      );
      await userEvent.click(button(/^Bar options/));
      await expect
        .element(page.getByRole("menuitem", { name: /^Settle finished threads/ }))
        .not.toBeInTheDocument();
    }
  });

  it("offers the project's actions on right click, with the counts in the glow style", async () => {
    const groups = [group("notes")];
    const threads = [thread("notes", "one", input), thread("notes", "two", input)];
    const counts = () => document.body.textContent!.includes("Input 2");
    localStorage.setItem(
      "t3.sidebar.bar.v1",
      JSON.stringify({ view: "projects", order: [], hidden: [], shown: [] }),
    );
    {
      await using _screen = await render(<Harness groups={groups} threads={threads} />);
      await rightClick(/^notes/);
      await expect.element(menuItem("New thread")).toBeVisible();
      expect(counts()).toBe(false);
      await userEvent.click(menuItem("New thread"));
      await expect.poll(() => projectActions.newThread.mock.calls).toEqual([[groups[0]]]);
      await rightClick(/^notes/);
      await userEvent.click(menuItem("Copy path"));
      await expect.poll(() => projectActions.copyPath.mock.calls).toEqual([[groups[0]]]);
      await rightClick(/^notes/);
      await userEvent.click(menuItem("Pin project"));
      await expect.poll(() => projectActions.setPinned.mock.calls).toEqual([[groups[0], true]]);
      await rightClick(/^notes/);
      await userEvent.click(menuItem("Project settings"));
      await expect.poll(() => openSettings.mock.calls).toEqual([[groups[0]]]);
    }
    await using _screen = await render(
      <Harness barStyle="glow" groups={groups} threads={threads} />,
    );
    await rightClick(/^notes/);
    await expect.poll(counts).toBe(true);
  });

  it("filters by space with Alt+1 to Alt+9 and returns to all projects with Alt+0", async () => {
    const groups = [
      group("web"),
      group("api"),
      ...Array.from({ length: 10 }, (_, index) => group(`p${index + 1}`)),
    ];
    saveSpaces(
      Array.from({ length: 10 }, (_, index) => ({
        id: `s${index + 1}`,
        name: `Space ${index + 1}`,
        projectKeys: [`p${index + 1}`],
      })),
    );
    await using _screen = await render(<Harness groups={groups} />);
    await pressAlt(1);
    await expectText("scope", "web,api");
    // Pressing the same key again stays on the space; Alt+0 goes back to all projects.
    await pressAlt(1);
    await expectText("scope", "web,api");
    await pressAlt(2);
    await expectText("scope", "p1");
    // Studio is slot 1, so the eighth saved space is slot 9.
    await pressAlt(9);
    await expectText("scope", "p8");
    const all = await dispatchKey(document.body, { code: "Digit0", key: "0", altKey: true });
    expect(all.defaultPrevented).toBe(true);
    await expectText("scope", "");
  });

  it("filters by project with Alt+1 to Alt+9 in the projects view, skipping a visiting hidden project", async () => {
    saveLayout({ view: "projects", hidden: ["notes"] });
    const groups = [group("web"), group("notes"), group("api")];
    await using _screen = await render(<Harness groups={groups} sharedTooltip />);
    await pressAlt(1);
    await expectText("scope", "web");
    await userEvent.hover(button(/^api/));
    await expect.element(page.getByText(shortcutLabel(2), { exact: true })).toBeVisible();
    expect(tooltipShortcut()).toBe(shortcutLabel(2));
    await pressAlt(2);
    await expectText("scope", "api");
    await pressAlt(0);
    await expectText("scope", "");

    // The hidden project visits only while chosen, and keeps no slot: web is 1 and api is 2.
    await openList();
    await userEvent.keyboard("notes{Enter}");
    await expectText("scope", "notes");
    await expect.poll(() => document.querySelector('[data-slot="popover-popup"]')).toBeNull();
    await expect.element(button(/^notes/)).toBeVisible();
    const third = await dispatchKey(document.body, { code: "Digit3", key: "3", altKey: true });
    expect(third.defaultPrevented).toBe(false);
    await expectText("scope", "notes");
    await pressAlt(2);
    await expectText("scope", "api");
    await pressAlt(1);
    await expectText("scope", "web");
  });

  it("keeps space numbers stable while a hidden space is visiting", async () => {
    saveSpaces([{ id: "secret", name: "Secret", projectKeys: ["notes"] }]);
    saveLayout({ hidden: ["secret"] });
    await using _screen = await render(
      <Harness groups={[group("web"), group("api"), group("notes")]} sharedTooltip />,
    );
    await openList();
    await userEvent.keyboard("Secret{Enter}");
    await expectText("scope", "notes");
    await expect.poll(() => document.querySelector('[data-slot="popover-popup"]')).toBeNull();
    await expect.element(button(/^Secret/)).toBeVisible();
    (document.activeElement as HTMLElement | null)?.blur();
    // Secret visits without taking a slot, and its tooltip shows no key.
    await commands.resetPointer();
    await userEvent.hover(button(/^Secret/));
    await expect
      .poll(() => document.querySelector('[data-slot="tooltip-popup"]')?.textContent ?? "", {
        timeout: 3000,
      })
      .toContain("Secret");
    expect(tooltipShortcut()).toBeNull();
    const second = await dispatchKey(document.body, { code: "Digit2", key: "2", altKey: true });
    expect(second.defaultPrevented).toBe(false);
    await expectText("scope", "notes");
    await pressAlt(1);
    await expectText("scope", "web,api");
  });

  it.each(["marks", "glow"] as const)(
    "shows each tile's shortcut in its tooltip in the %s style",
    async (barStyle) => {
      saveSpaces([{ id: "alpha", name: "Alpha", projectKeys: ["notes"] }]);
      await using _screen = await render(
        <Harness
          barStyle={barStyle}
          groups={[group("web"), group("api"), group("notes")]}
          sharedTooltip
        />,
      );
      const shown = async (tile: RegExp, digit: number) => {
        await userEvent.hover(button(tile));
        await expect.element(page.getByText(shortcutLabel(digit), { exact: true })).toBeVisible();
        expect(tooltipShortcut()).toBe(shortcutLabel(digit));
      };
      await shown(/^All projects/, 0);
      await shown(/^Studio/, 1);
      await shown(/^Alpha/, 2);
    },
  );

  it("uses the Option symbol in tooltips on macOS", async () => {
    const restore = mockNavigatorPlatform("MacIntel");
    try {
      await using _screen = await render(
        <Harness groups={[group("web"), group("api")]} sharedTooltip />,
      );
      await userEvent.hover(button(/^All projects/));
      await expect.element(page.getByText("⌥0", { exact: true })).toBeVisible();
      await userEvent.hover(button(/^Studio/));
      await expect.element(page.getByText("⌥1", { exact: true })).toBeVisible();
      expect(tooltipShortcut()).toBe("⌥1");
    } finally {
      restore();
    }
  });

  it("yields to document-level handlers like pending question options", async () => {
    await using _screen = await render(<Harness groups={[group("web"), group("api")]} />);
    const claim = (event: KeyboardEvent) => {
      if (event.code === "Digit1" && event.altKey) event.preventDefault();
    };
    document.addEventListener("keydown", claim);
    try {
      await pressAlt(1);
      await expectText("scope", "");
    } finally {
      document.removeEventListener("keydown", claim);
    }

    await pressAlt(1);
    await expectText("scope", "web,api");
  });

  it("works while typing in the composer, except for macOS Option characters", async () => {
    await using screen = await render(
      <Harness
        groups={[group("web"), group("api")]}
        extra={
          <div contentEditable role="textbox" aria-label="Composer" data-testid="composer" />
        }
      />,
    );
    const composer = screen.getByTestId("composer").element() as HTMLElement;
    composer.focus();
    await userEvent.keyboard("a1");
    expect(composer.textContent).toBe("a1");

    await pressAlt(1);
    await expectText("scope", "web,api");
    expect(composer.textContent).toBe("a1");

    await pressAlt(0);
    await expectText("scope", "");

    // On macOS, Option+digit that types printable ASCII keeps typing in the editor.
    const restore = mockNavigatorPlatform("MacIntel");
    try {
      const printable = await dispatchKey(composer, {
        code: "Digit3",
        key: "#",
        altKey: true,
      });
      expect(printable.defaultPrevented).toBe(false);
      await expectText("scope", "");

      const symbol = await dispatchKey(composer, {
        code: "Digit1",
        key: "¡",
        altKey: true,
      });
      expect(symbol.defaultPrevented).toBe(true);
      await expectText("scope", "web,api");
    } finally {
      restore();
    }
  });

  it("ignores keys aimed at dialogs, menus, capture fields, terminals and modals, but not the mobile sidebar sheet", async () => {
    const extra = (
      <>
        {["dialog", "menu", "listbox", "combobox"].map((role) => (
          <div key={role} role={role} tabIndex={-1} data-testid={`${role}-root`} />
        ))}
        <div data-slot="popover-popup" tabIndex={-1} data-testid="popup-root" />
        <input data-keybinding-capture aria-label="Shortcut capture" data-testid="capture" />
        <div data-terminal-owner="drawer" tabIndex={-1} data-testid="terminal-root">
          <div tabIndex={-1} data-testid="terminal-child" />
        </div>
        <div role="alertdialog" data-testid="alert-root">
          <button type="button">Confirm</button>
        </div>
        <div
          role="dialog"
          aria-modal="true"
          data-slot="sidebar"
          tabIndex={-1}
          data-testid="mobile-sidebar"
        >
          <button type="button" data-testid="mobile-sidebar-item">
            Item
          </button>
        </div>
      </>
    );
    const screen = await render(
      <Harness groups={[group("web"), group("api")]} extra={extra} />,
    );
    try {
      for (const testId of [
        "dialog-root",
        "menu-root",
        "listbox-root",
        "combobox-root",
        "popup-root",
      ]) {
        const event = await dispatchKey(screen.getByTestId(testId).element(), {
          code: "Digit1",
          key: "1",
          altKey: true,
        });
        expect(event.defaultPrevented).toBe(false);
      }
      await expectText("scope", "");

      const capture = screen.getByTestId("capture").element() as HTMLInputElement;
      capture.focus();
      await pressAlt(1);
      await expectText("scope", "");

      const terminal = screen.getByTestId("terminal-child").element() as HTMLElement;
      terminal.focus();
      await pressAlt(1);
      await expectText("scope", "");

      const confirm = page.getByRole("button", { name: "Confirm" }).element() as HTMLButtonElement;
      confirm.focus();
      await pressAlt(1);
      await expectText("scope", "");

      // An open app modal blocks shortcuts even when focus drops to document.body.
      const openModal = document.createElement("div");
      openModal.setAttribute("data-slot", "dialog-popup");
      openModal.setAttribute("data-open", "");
      document.body.append(openModal);
      try {
        const modalEvent = await dispatchKey(document.body, {
          code: "Digit1",
          key: "1",
          altKey: true,
        });
        expect(modalEvent.defaultPrevented).toBe(false);
        await expectText("scope", "");
      } finally {
        openModal.remove();
      }

      const releasePicker = registerModelPickerContent(document);
      try {
        (document.activeElement as HTMLElement | null)?.blur();
        await pressAlt(1);
        await expectText("scope", "");
      } finally {
        releasePicker();
      }

      // Focus inside the narrow-viewport mobile sidebar sheet still allows space shortcuts.
      const mobileItem = screen.getByTestId("mobile-sidebar-item").element() as HTMLButtonElement;
      mobileItem.focus();
      await pressAlt(1);
      await expectText("scope", "web,api");
      await pressAlt(0);
      await expectText("scope", "");

      // Mounting the command palette popup blocks shortcuts too.
      await screen.rerender(
        <Harness groups={[group("web"), group("api")]} extra={<PaletteMarker />} />,
      );
      await pressAlt(1);
      await expectText("scope", "");
    } finally {
      await screen.unmount();
    }
  });

  it("ignores shortcuts while the spaces dialog is open", async () => {
    await using _screen = await render(<Harness groups={[group("web"), group("api")]} />);
    await rightClick(/^Studio/);
    await userEvent.click(menuItem("Edit space…"));
    await expect.element(page.getByRole("dialog")).toBeVisible();
    // Even a key aimed outside the dialog popup does nothing while the spaces dialog is open.
    const event = await dispatchKey(document.body, { code: "Digit1", key: "1", altKey: true });
    expect(event.defaultPrevented).toBe(false);
    await expectText("scope", "");
    await userEvent.click(page.getByRole("button", { name: "Cancel" }));
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await pressAlt(1);
    await expectText("scope", "web,api");
  });
});
