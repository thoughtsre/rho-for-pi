import { useEffect, useRef } from "react";
import {
  Button,
  MenuBarPanel,
  Notice,
  PanelItem,
  PanelRow,
  PanelSection,
} from "../design/index.ts";
import { tellMain } from "../events.ts";
import type { ListedProject, ListedSandbox } from "../rho/client.ts";
import {
  useProjects,
  useRho,
  useSandboxes,
  useServers,
} from "../rho/context.tsx";
import {
  folderName,
  hasModels,
  serverAnswers,
  startModel,
} from "../rho/text.ts";

/** Longer lists don't fit under the menu bar. The window has the rest. */
const MOST = 5;

/** Launch and resume without opening the window. */
export function Panel() {
  const rho = useRho();
  const { data: projects } = useProjects();
  const { data: sandboxes } = useSandboxes();
  const { data: servers, loading, reload } = useServers();
  const root = usePanelSize();

  // Check the servers each time the panel opens. That gives it the focus.
  useEffect(() => {
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);
  useEffect(() => {
    if (servers)
      tellMain(rho, "server", { answers: serverAnswers(servers) }).catch(
        console.error,
      );
  }, [rho, servers]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") rho.host.hidePanel().catch(console.error);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [rho]);

  const launch = (
    project: string,
    folder: string,
    own: boolean,
    latest: boolean,
  ) => {
    const target = { project, ...(!own && { worktree: folder }) };
    tellMain(rho, "launch", { target, folder, latest }).catch(console.error);
    rho.host.hidePanel().catch(console.error);
  };
  const openMain = (event?: "new-project") => {
    if (event) tellMain(rho, "open", { screen: event }).catch(console.error);
    rho.host.hidePanel().catch(console.error);
    rho.host.showMain().catch(console.error);
  };

  const model = startModel(servers);
  const down = servers && !serverAnswers(servers) ? model?.provider : undefined;
  const running = (sandboxes ?? []).filter(
    (sandbox) => sandbox.running && sandbox.workspaceExists,
  );
  const idle = stopped(projects ?? [], sandboxes ?? []);
  const last = running.length === 0 && !down ? idle[0] : undefined;
  const others = (last ? idle.slice(1) : idle).slice(0, MOST);
  const known = projects && sandboxes;
  return (
    <div ref={root}>
      <MenuBarPanel>
        {down && (
          <PanelSection pad>
            <Notice
              tone="warn"
              title={`rho can’t reach ${down}`}
              action={
                <Button size="sm" disabled={loading} onClick={reload}>
                  {loading ? "Checking…" : "Check again"}
                </Button>
              }
            >
              Pi can’t answer until this model server is back.
            </Notice>
          </PanelSection>
        )}
        {known && running.length === 0 && !down && (
          <PanelSection pad>
            <div>
              <h2 className="t-head">Nothing running</h2>
              <p className="mid">
                {last
                  ? `You last used ${folderName(last.folder)}.`
                  : "Start with a new project."}
              </p>
            </div>
            {last && (
              <Button
                kind="launch"
                onClick={() => launch(last.id, last.folder, true, false)}
              >
                Launch {folderName(last.folder)}
              </Button>
            )}
          </PanelSection>
        )}
        {running.length > 0 && (
          <PanelSection title="Running">
            {running
              .slice(0, MOST)
              .map(({ name, projectId, workspace, inUse }) => {
                const own =
                  projects?.some(({ folder }) => folder === workspace) ?? false;
                return (
                  <PanelRow
                    key={name}
                    status="running"
                    title={folderName(workspace)}
                    note={
                      inUse ? "Attached to a terminal" : "No terminal attached"
                    }
                    action={
                      !inUse && (
                        <Button
                          size="sm"
                          label={`Resume ${folderName(workspace)}`}
                          onClick={() =>
                            launch(projectId, workspace, own, true)
                          }
                        >
                          Resume
                        </Button>
                      )
                    }
                  />
                );
              })}
          </PanelSection>
        )}
        {others.length > 0 && (
          <PanelSection {...(!last && { title: "Launch" })}>
            {others.map(({ id, folder }) => (
              <PanelRow
                key={id}
                status="stopped"
                title={folderName(folder)}
                action={
                  <Button
                    size="sm"
                    label={`Launch ${folderName(folder)}`}
                    onClick={() => launch(id, folder, true, false)}
                  >
                    Launch
                  </Button>
                }
              />
            ))}
          </PanelSection>
        )}
        {hasModels(servers) && !down && (
          <PanelSection pad>
            <div className="lines">
              <span className="t-cap">Pi usually starts with</span>
              {model ? (
                <span className="mono reads">{model.id}</span>
              ) : (
                <span>What a profile lists</span>
              )}
            </div>
          </PanelSection>
        )}
        <PanelSection>
          <PanelItem onSelect={() => openMain()}>Open rho</PanelItem>
          <PanelItem onSelect={() => openMain("new-project")}>
            New project…
          </PanelItem>
          <PanelItem onSelect={() => rho.host.quit().catch(console.error)}>
            Quit rho
          </PanelItem>
        </PanelSection>
      </MenuBarPanel>
    </div>
  );
}

/** Projects whose own sandbox isn't on, with the last used first. */
function stopped(
  projects: ListedProject[],
  sandboxes: ListedSandbox[],
): ListedProject[] {
  const own = ({ folder }: ListedProject) =>
    sandboxes.find(({ workspace }) => workspace === folder);
  const used = (project: ListedProject) => own(project)?.lastUsed ?? "";
  return projects
    .filter((project) => project.folderExists && !own(project)?.running)
    .sort((a, b) => used(b).localeCompare(used(a)));
}

/** Make the window as tall as its content. */
function usePanelSize() {
  const rho = useRho();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry)
        rho.host
          .resizePanel(Math.ceil(entry.contentRect.height))
          .catch(console.error);
    });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [rho]);
  return root;
}
