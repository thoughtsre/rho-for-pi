import type { Rho } from "./rho/client.ts";
import { RhoError } from "./rho/client.ts";
import {
  createFakeRho,
  demoData,
  type FakeData,
  mcpServer,
  officeServer,
  openAiServer,
} from "./rho/fake.ts";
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
  NewProjectOpenAI: {
    route: { screen: "new-project", folder: "/Users/ada/code/shop-api" },
    data: () => ({ models: [openAiServer(true)], profiles: [] }),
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
  LaunchNoModel: {
    route: DOCS,
    data: () => ({
      models: [openAiServer(true)],
      profiles: demoData().profiles.map(({ models: _, ...rest }) => rest),
      launch: [{ type: "started", step: "folder" }],
      launchError: new RhoError(
        "Every model in models.json needs an API key, so a project can use one only if its profile lists it.",
        "no-allowed-model",
      ),
    }),
  },
  LaunchNoProfile: {
    route: DOCS,
    data: () => ({
      models: [openAiServer(true)],
      profiles: [],
      launch: [{ type: "started", step: "folder" }],
      launchError: new RhoError("No model.", "no-allowed-model"),
    }),
  },
  LaunchMissingService: {
    route: DOCS,
    data: ({ mcpServers, serviceKeys }) => ({
      mcpServers: mcpServers.filter(({ name }) => name !== "linear"),
      serviceKeys: serviceKeys.filter(
        ({ variable }) => variable !== "GITHUB_TOKEN",
      ),
      launch: [{ type: "started", step: "folder" }],
      launchError: new RhoError("rho has no such key.", "unknown-key"),
    }),
  },
  LaunchOldSandbox: {
    route: DOCS,
    data: ({ launch }) => ({
      launch: launch.slice(0, 4),
      launchError: new RhoError("It is from an older rho.", "open-sandbox"),
    }),
  },
  ProjectServices: {
    route: { screen: "project", id: DOCS.id },
    data: () => ({
      mcpServers: [
        mcpServer("linear", { host: "mcp.linear.app", status: "needs-login" }),
      ],
    }),
  },
  CheckServices: {
    route: { screen: "check" },
    data: ({ checks }) => ({
      checks: [
        ...checks.filter(({ status }) => status !== "fail"),
        {
          ...{ name: "Project's MCP servers", group: "services" },
          ...{ status: "warn", service: { type: "server", name: "notion" } },
          message: "notion needs you to sign in, with: rho mcp login notion",
        },
      ],
    }),
  },
  Library: { route: { screen: "library" } },
  LibraryUseCase: { route: { screen: "library", useCase: "coding" } },
  AddResource: { route: { screen: "add-resource" } },
  AddLocalMcp: {
    route: {
      ...{ screen: "add-resource", useCase: "research" },
      server: { source: "firecrawl-mcp@3.2.1", keys: ["FIRECRAWL_API_KEY"] },
    },
  },
  Profiles: { route: { screen: "profiles" } },
  ProfilesOpenAI: {
    route: { screen: "profiles" },
    data: () => ({ models: [openAiServer(true)], profiles: [] }),
  },
  Profile: { route: { screen: "profile", name: "coding" } },
  ProfileModels: {
    route: { screen: "profile", name: "coding", choose: true },
  },
  Models: { route: { screen: "models" } },
  ServerModels: { route: { screen: "server-models", provider: "openai-api" } },
  AddModels: { route: { screen: "add-models", provider: "workstation" } },
  ModelsKeyMissing: {
    route: { screen: "models" },
    data: ({ models }) => ({
      models: [
        officeServer(false),
        ...models.slice(-1).map((server) => ({
          ...server,
          models: server.models.map((model) => ({ ...model, start: true })),
        })),
      ],
      otherKeys: ["anthropic", "github"],
    }),
  },
  AddServer: { route: { screen: "add-server", url: "http://gpu-box:8080/v1" } },
  AddServerOffline: {
    route: { screen: "add-server", url: "http://gpu-box:8080/v1" },
    data: () => ({ probed: null }),
  },
  AddServerKey: {
    route: { screen: "add-server", url: "https://office.example.com/v1" },
    data: () => ({ probeError: new RhoError("It refused.", "needs-key") }),
  },
  AddOpenAI: {
    route: { screen: "add-server", openai: true },
    data: ({ models }) => ({
      models: models.filter(({ provider }) => provider !== "openai-api"),
    }),
  },
  KeyPrompt: {
    route: { screen: "enter-key", provider: "openai-api" },
    data: ({ models }) => ({
      models: models.map((server) =>
        server.provider === "openai-api" ? openAiServer(false) : server,
      ),
    }),
  },
  KeyStored: { route: { screen: "key-users", provider: "openai-api" } },
  Services: { route: { screen: "services" } },
  ServicesEmpty: {
    route: { screen: "services" },
    data: () => ({ serviceKeys: [], mcpServers: [] }),
  },
  AddServiceKey: {
    route: { screen: "add-service-key", name: "FIRECRAWL_API_KEY" },
    data: () => ({ serviceKeys: [] }),
  },
  AddMcp: { route: { screen: "add-mcp" } },
  ServiceKeyPrompt: {
    route: {
      screen: "enter-service",
      ask: { is: "set-key", name: "SENTRY_AUTH_TOKEN" },
    },
  },
  McpSignIn: {
    route: {
      screen: "enter-service",
      ask: { is: "sign-in", name: "notion" },
    },
  },
  ServiceUsers: {
    route: {
      ...{ screen: "service-users", signedIn: true },
      service: { type: "server", name: "linear" },
    },
  },
  ServiceUsersKey: {
    route: {
      screen: "service-users",
      service: { type: "key", name: "GITHUB_TOKEN" },
    },
  },
  ProfileServices: {
    route: { screen: "profile", name: "coding", choose: "services" },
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
