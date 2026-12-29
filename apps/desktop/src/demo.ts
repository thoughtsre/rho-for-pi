import type { Rho } from "./rho/client.ts";
import { RhoError } from "./rho/client.ts";
import { createFakeRho, demoData, type FakeData } from "./rho/fake.ts";
import type { Route } from "./screens/route.tsx";

/** One screen as in the designs, for looking at it in a browser. */
interface Demo {
  route?: Route;
  data?: (data: FakeData) => Partial<FakeData>;
}

const DOCS = { screen: "project", id: "docs-site-4b19e0" } as const;

export const DEMOS: Record<string, Demo> = {
  Welcome: { data: () => ({ projects: [], models: [], sandboxes: [] }) },
  WelcomeFailed: {
    data: ({ checks }) => ({
      projects: [],
      models: [],
      sandboxes: [],
      checks: checks.map((check) =>
        check.name === "sbx"
          ? {
              ...check,
              status: "fail",
              message: "It isn’t installed. See docs/setup/requirements.md.",
            }
          : check,
      ),
    }),
  },
  NoProjects: { data: () => ({ projects: [], sandboxes: [] }) },
  Main: {},
  ProjectStopped: { route: { screen: "project", id: "reading-notes-c03d7e" } },
  ProjectMissing: { route: { screen: "project", id: "old-prototype-5ad1f8" } },
  NewProject: {
    route: { screen: "new-project", folder: "/Users/ada/code/shop-api" },
  },
  NewProjectNoProfile: {
    route: { screen: "new-project", folder: "/Users/ada/code/shop-api" },
    data: () => ({ profiles: [] }),
  },
  Launching: {
    route: DOCS,
    data: ({ launch }) => ({ launchWaits: true, launch: launch.slice(0, 6) }),
  },
  LaunchBlocked: {
    route: DOCS,
    data: ({ launch }) => ({
      launch: launch.slice(0, 4),
      launchError: new RhoError(
        "This sandbox has other folders mounted.",
        "wrong-mounts",
      ),
    }),
  },
  Library: { route: { screen: "library" } },
  AddResource: { route: { screen: "add-resource" } },
  Profiles: { route: { screen: "profiles" } },
  Profile: { route: { screen: "profile", name: "coding" } },
  Models: { route: { screen: "models" } },
  AddServer: { route: { screen: "add-server", url: "http://gpu-box:8080/v1" } },
  AddServerOffline: {
    route: { screen: "add-server", url: "http://gpu-box:8080/v1" },
    data: () => ({ probed: null }),
  },
  Sandboxes: { route: { screen: "sandboxes" } },
  CheckSetup: { route: { screen: "check" } },
  AskPi: { route: { screen: "ask" } },
  AskPiOpen: {
    route: { screen: "ask" },
    data: ({ review }) => ({ wizard: { state: "open", draft: review.draft } }),
  },
  ReviewChanges: {
    route: { screen: "ask" },
    data: ({ review }) => ({
      wizard: { state: "waiting", draft: review.draft },
    }),
  },
  DraftKept: {
    route: { screen: "ask" },
    data: ({ review }) => ({
      wizard: { state: "waiting", draft: review.draft },
      review: { ...review, conflict: "library/profiles/research.json" },
    }),
  },
  PanelIdle: {
    data: ({ sandboxes }) => ({
      sandboxes: sandboxes.map((sandbox) => ({ ...sandbox, running: false })),
    }),
  },
  PanelAttention: {
    data: ({ models }) => ({
      models: models.map((server) => ({ ...server, error: "No answer." })),
    }),
  },
};

export function demoFor(name: string | null): Rho {
  const change = DEMOS[name ?? ""]?.data;
  return createFakeRho(change?.(demoData()));
}
