import { type ReactNode, useCallback, useEffect, useState } from "react";
import {
  Button,
  EmptyState,
  Sheet,
  Sidebar,
  type SidebarItem,
  Window,
} from "../design/index.ts";
import { onPanel } from "../events.ts";
import {
  useModels,
  useProjects,
  useRho,
  useSandboxes,
  useServers,
} from "../rho/context.tsx";
import type { TrayState } from "../rho/host.ts";
import { useLaunches } from "../rho/launches.tsx";
import {
  folderName,
  projectStatus,
  serverAnswers,
  startModel,
} from "../rho/text.ts";
import { AddResource } from "./add-resource.tsx";
import { AddServer } from "./add-server.tsx";
import { AskPi } from "./ask-pi.tsx";
import { CheckSetup } from "./check-setup.tsx";
import { LaunchScreen } from "./launch.tsx";
import { Library } from "./library.tsx";
import { Models } from "./models.tsx";
import { NewProject } from "./new-project.tsx";
import { Problem } from "./parts.tsx";
import { ProfileScreen } from "./profile.tsx";
import { Profiles } from "./profiles.tsx";
import { Project } from "./project.tsx";
import { type Route, RouteProvider } from "./route.tsx";
import { Sandboxes } from "./sandboxes.tsx";
import { Welcome } from "./welcome.tsx";

type ScreenName = Route["screen"];

const SETUP: (SidebarItem & { screen: ScreenName })[] = [
  { id: "ask", screen: "ask", label: "Ask Pi", icon: "chat" },
  { id: "library", screen: "library", label: "Library", icon: "library" },
  { id: "profiles", screen: "profiles", label: "Profiles", icon: "profiles" },
  { id: "models", screen: "models", label: "Models", icon: "models" },
  { id: "sandboxes", screen: "sandboxes", label: "Sandboxes", icon: "sandbox" },
  { id: "check", screen: "check", label: "Check setup", icon: "pulse" },
];
/** Screens that belong to one in the sidebar. */
const BELONGS: Partial<Record<ScreenName, string>> = {
  "add-resource": "library",
  profile: "profiles",
  "add-server": "models",
};

/** The main window. */
export function App({ start = { screen: "home" } }: { start?: Route }) {
  // Opening a screen again, such as from the sidebar, starts it afresh.
  const [{ asked, visit }, setAsked] = useState({ asked: start, visit: 0 });
  const setRoute = useCallback(
    (asked: Route) => setAsked(({ visit }) => ({ asked, visit: visit + 1 })),
    [],
  );
  const { data: projects, error } = useProjects();
  const { data: providers, error: modelsError } = useModels();
  const model = startModel(providers);
  useTray();
  usePanelEvents(setRoute);

  const isKnown = projects && (providers || modelsError);
  if (!isKnown) {
    return (
      <Window>
        <Sheet centred>
          <Problem error={error} />
        </Sheet>
      </Window>
    );
  }
  const first = projects[0];
  const home: Route = first
    ? { screen: "project", id: first.id }
    : { screen: model ? "home" : "welcome" };
  const route = asked.screen === "home" ? home : asked;
  const alone =
    route.screen === "welcome" || (route.screen === "add-server" && !model);
  return (
    <RouteProvider value={setRoute}>
      <Window
        sidebar={
          !alone && (
            <Navigation route={route} onOpen={setRoute} model={model?.id} />
          )
        }
      >
        {alone && <div className="drag-strip" data-tauri-drag-region />}
        <Screen key={visit} route={route} />
      </Window>
    </RouteProvider>
  );
}

function Navigation({
  route,
  onOpen,
  model,
}: {
  route: Route;
  onOpen: (route: Route) => void;
  model: string | undefined;
}) {
  const { data: projects } = useProjects();
  const { data: sandboxes } = useSandboxes();
  const { all } = useLaunches();
  const items = projects?.map((project): SidebarItem => {
    const starting = all.some(
      ({ target, phase }) =>
        target.project === project.id && phase === "working",
    );
    return {
      id: `project ${project.id}`,
      label: folderName(project.folder),
      status: starting ? "starting" : projectStatus(project, sandboxes),
    };
  });
  const isProject = route.screen === "project" || route.screen === "launch";
  const current = isProject
    ? `project ${route.id}`
    : "forProject" in route
      ? "new-project"
      : (BELONGS[route.screen] ?? route.screen);
  const select = (id: string) => {
    if (id.startsWith("project "))
      onOpen({ screen: "project", id: id.slice("project ".length) });
    else onOpen({ screen: id } as Route);
  };
  return (
    <Sidebar
      current={current}
      onSelect={select}
      sections={[
        {
          title: "Projects",
          items: [
            ...(items ?? []),
            { id: "new-project", label: "New project", icon: "plus" },
          ],
        },
        { title: "Setup", items: SETUP },
      ]}
      footer={
        model && (
          <div className="lines">
            <span className="t-cap">Pi starts with</span>
            <span className="mono reads">{model}</span>
          </div>
        )
      }
    />
  );
}

function Screen({ route }: { route: Route }): ReactNode {
  // A key gives each project, launch and form its own state.
  switch (route.screen) {
    case "home":
      return <NoProjects />;
    case "welcome":
      return <Welcome />;
    case "new-project":
      return (
        <NewProject
          key={route.folder}
          folder={route.folder}
          profile={route.profile}
        />
      );
    case "project":
      return <Project key={route.id} id={route.id} />;
    case "launch":
      return (
        <LaunchScreen key={route.folder} id={route.id} folder={route.folder} />
      );
    case "ask":
      return <AskPi />;
    case "library":
      return <Library />;
    case "add-resource":
      return (
        <AddResource
          key={route.path}
          path={route.path}
          forProject={route.forProject}
        />
      );
    case "profiles":
      return <Profiles />;
    case "profile":
      return (
        <ProfileScreen
          key={route.name}
          name={route.name}
          forProject={route.forProject}
        />
      );
    case "models":
      return <Models />;
    case "add-server":
      return (
        <AddServer
          key={`${route.url} ${route.model}`}
          url={route.url}
          model={route.model}
        />
      );
    case "sandboxes":
      return <Sandboxes />;
    case "check":
      return <CheckSetup />;
  }
}

function NoProjects() {
  const rho = useRho();
  const [folder, setFolder] = useState<string>();
  const choose = async () => {
    const chosen = await rho.host.choose(
      "folder",
      "Choose a folder for Pi to work in",
    );
    if (chosen) setFolder(chosen);
  };
  if (folder) return <NewProject folder={folder} />;
  return (
    <Sheet centred>
      <EmptyState
        title="No projects yet"
        action={
          <Button kind="main" onClick={choose}>
            Choose a folder…
          </Button>
        }
      >
        Choose a folder. Pi will be able to open it, and no other folder on your
        Mac.
      </EmptyState>
    </Sheet>
  );
}

/** Keep the menu bar icon up to date, also while the window is closed. */
function useTray() {
  const rho = useRho();
  const { all } = useLaunches();
  const { data: sandboxes } = useSandboxes();
  const { data: servers } = useServers();
  const [answers, setAnswers] = useState(true);
  useEffect(() => {
    if (servers) setAnswers(serverAnswers(servers));
  }, [servers]);
  useEffect(
    () => onPanel(rho, "server", (server) => setAnswers(server.answers)),
    [rho],
  );

  const running = sandboxes?.filter((sandbox) => sandbox.running).length ?? 0;
  const has = (phase: string) => all.some((launch) => launch.phase === phase);
  let state: TrayState = running > 0 ? "running" : "idle";
  if (has("failed") || !answers) state = "attention";
  if (has("working")) state = "starting";
  useEffect(() => {
    rho.host.setTray(state, running).catch(console.error);
  }, [rho, state, running]);
}

/** Do what the user asked for in the menu bar panel. */
function usePanelEvents(open: (route: Route) => void) {
  const rho = useRho();
  const { start } = useLaunches();
  const launch = useCallback(
    async ({
      target,
      folder,
      latest,
    }: Parameters<Parameters<typeof onPanel<"launch">>[2]>[0]) => {
      if ((await start(target, folder, latest)) !== "failed") return;
      open({ screen: "launch", id: target.project, folder });
      await rho.host.showMain();
    },
    [rho, start, open],
  );
  useEffect(
    () =>
      onPanel(
        rho,
        "launch",
        (asked) => void launch(asked).catch(console.error),
      ),
    [rho, launch],
  );
  useEffect(() => onPanel(rho, "open", open), [rho, open]);
}
