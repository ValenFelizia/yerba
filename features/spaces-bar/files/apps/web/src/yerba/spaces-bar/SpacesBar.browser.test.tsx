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

function Harness(props: {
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
          onOpenProjectSettings={vi.fn()}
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

const openList = () => userEvent.click(button(/^Lista completa/));
const row = (name: RegExp) => page.getByRole("option", { name });
const menuItem = (name: string | RegExp) => page.getByRole("menuitem", { name });
const rightClick = (name: RegExp) => userEvent.click(button(name), { button: "right" });

beforeEach(() => localStorage.clear());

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
    await userEvent.click(button(/^Opciones de la barra/));
    await userEvent.click(page.getByRole("menuitemradio", { name: "Proyectos" }));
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
    await expect.element(button(/^Lista completa, con pendientes/)).toBeVisible();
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
    await userEvent.click(menuItem("Ocultar de la barra"));
    await expect.element(button(/^api/)).not.toBeInTheDocument();
    // Its threads stay, and what it needs moves to the list's button.
    await expectText("listed", "api input,web quiet");
    await expect.element(button(/^Lista completa, con pendientes/)).toBeVisible();

    await openList();
    await expect.element(row(/^api/)).not.toBeInTheDocument();
    await userEvent.click(button(/^Ocultos/));
    await userEvent.hover(row(/^api/));
    await userEvent.click(button(/^Mostrar en la barra: api/));
    await userEvent.keyboard("api{Enter}");
    await expectText("scope", "api");
    await expect.element(button(/^api/)).toBeVisible();
  });

  it("moves a project to another space", async () => {
    await using _screen = await render(<Harness groups={[group("web"), group("notes")]} />);
    await openList();
    await userEvent.click(row(/^notes/));
    await rightClick(/^notes/);
    await userEvent.click(menuItem(/^Mover a espacio/));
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
    await userEvent.click(button(/^Opciones de la barra/));
    await userEvent.click(page.getByRole("menuitemradio", { name: "Proyectos" }));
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
    const mark = () => button(/^Studio/).element().querySelector("[data-mark]");
    const onlyPending = async () => {
      await userEvent.click(button(/^Opciones de la barra/));
      await userEvent.click(page.getByRole("menuitemcheckbox", { name: /^Sólo pendientes/ }));
    };
    // Closed, the space speaks for its projects. Open, they speak for themselves.
    expect(mark()?.getAttribute("data-mark")).toBe("pending");
    await userEvent.click(button(/^Studio/));
    expect(mark()).toBeNull();
    await onlyPending();
    await expectText("listed", "web input");
    await userEvent.click(button(/^Sólo pendientes/));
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
      await userEvent.click(menuItem("Editar espacio…"));
    };
    const logo = (root: Element) =>
      root.querySelector<HTMLImageElement>('[data-space-logo="builtin:studio"]')?.src;
    {
      await using screen = await render(<Harness groups={groups} />);
      await edit();
      await userEvent.click(page.getByRole("checkbox", { name: "notes" }));
      await userEvent.click(page.getByRole("button", { name: "Guardar" }));

      const canvas = document.createElement("canvas");
      canvas.width = 6;
      canvas.height = 3;
      canvas.getContext("2d")!.fillRect(0, 0, 6, 3);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
      await edit();
      await userEvent.click(button(/^Reemplazar imagen/));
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
});
