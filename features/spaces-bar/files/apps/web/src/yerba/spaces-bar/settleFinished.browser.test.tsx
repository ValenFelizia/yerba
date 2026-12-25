import "~/index.css";
import type { EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { DEFAULT_CLIENT_SETTINGS, EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import Sidebar from "~/components/Sidebar";
import { SidebarProvider } from "~/components/ui/sidebar";
import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import {
  readEnvironmentServerConfigLoaded,
  readThreadShell,
  useProjects,
  useQuietThreadShells,
  useServerConfigs,
} from "~/state/entities";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { makeThreadFixture } from "~/test-fixtures";
import { useUiStateStore } from "~/uiStateStore";
import { render } from "../../../test/render";
import { threadKeyOf } from "./statusEntries";

vi.mock("../../state/entities", { spy: true });
vi.mock("../../state/use-orchestration-command", { spy: true });

// The sidebar's own settle only knew the threads it lists, so the menu settled fewer than it said.
it("settles the finished threads of a closed folder, which no row shows", async () => {
  using stack = new DisposableStack();
  const settings = getClientSettings();
  const ui = useUiStateStore.getState();
  stack.defer(() => __setClientSettingsForTests(settings));
  stack.defer(() => useUiStateStore.setState(ui, true));
  stack.defer(() => vi.resetAllMocks());
  // The boring sidebar puts each project's threads in a folder.
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: true });

  const environmentId = EnvironmentId.make("local");
  const projectId = ProjectId.make("web");
  const threads = ["one", "two"].map(
    (id) =>
      ({
        ...makeThreadFixture({ id: ThreadId.make(id), environmentId, projectId, title: id }),
        latestRun: { status: "completed", completedAt: "2026-01-02T00:00:00.000Z" },
        lastVisitedAt: "2026-01-03T00:00:00.000Z",
      }) as EnvironmentThreadShell,
  );
  stack.defer(() => {
    for (const thread of threads) ThreadUndo.invalidate("settle", threadKeyOf(thread));
  });
  vi.mocked(useProjects).mockReturnValue([
    {
      id: projectId,
      environmentId,
      title: "web",
      workspaceRoot: "/projects/web",
      repositoryIdentity: null,
      defaultModelSelection: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      scripts: [],
    },
  ]);
  vi.mocked(useQuietThreadShells).mockReturnValue(threads);
  vi.mocked(readThreadShell).mockImplementation(
    (ref) => threads.find((thread) => thread.id === ref.threadId) ?? null,
  );
  const config = { environment: { capabilities: {} } } as unknown as EnvironmentServerConfig;
  vi.mocked(useServerConfigs).mockReturnValue(new Map([[environmentId, config]]));
  vi.mocked(readEnvironmentServerConfigLoaded).mockReturnValue(true);
  const command = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
  vi.mocked(useOrchestrationCommand).mockReturnValue(command);

  await using screen = await render(
    <SidebarProvider>
      <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
    </SidebarProvider>,
    { router: "/" },
  );
  const rows = () => screen.container.querySelectorAll('[data-sidebar-row^="local:"]').length;
  await expect.poll(rows).toBe(2);
  await userEvent.click(screen.getByRole("button", { name: "web", expanded: true }));
  await expect.poll(rows).toBe(0);

  await userEvent.click(screen.getByRole("button", { name: /^Bar options/ }));
  await userEvent.click(page.getByRole("menuitem", { name: /^Settle finished threads/ }));
  await expect
    .poll(() => command.mock.calls.map(([call]) => call.input.threadId).toSorted())
    .toEqual(["one", "two"]);
});
