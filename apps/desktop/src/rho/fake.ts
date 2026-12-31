import { OPENAI_URL } from "../../../../src/core/model-keys.ts";
import { OPENAI_MODELS } from "../../../../src/core/openai-models.ts";
import type { Plan, PlannedSandbox } from "../../../../src/core/plan.ts";
import type { ProfileChanges } from "../../../../src/core/profile.ts";
import {
  type Check,
  type LaunchEvent,
  type ListedKey,
  type ListedProfile,
  type ListedProvider,
  type ListedResource,
  type ListedSandbox,
  type ListedServer,
  type ListedSession,
  type Operation,
  type Preview,
  type ProbedServer,
  type Rho,
  RhoError,
  type ShownProject,
  type WizardReview,
  type WizardStatus,
} from "./client.ts";
import type { About, Host } from "./host.ts";

/** What the fake rho has. Tests and the browser preview change parts of it. */
export interface FakeData {
  about: About;
  projects: ShownProject[];
  sandboxes: ListedSandbox[];
  sessions: ListedSession[];
  resources: ListedResource[];
  profiles: ListedProfile[];
  models: ListedProvider[];
  /** What `sbx` has besides the keys of `models`. */
  otherKeys: string[];
  /** The keys for services. */
  serviceKeys: { variable: string; host: string; stored: boolean }[];
  /** The remote MCP servers. */
  mcpServers: Omit<ListedServer, "profiles">[];
  /** Null if the server doesn't answer. */
  probed: ProbedServer | null;
  /** Fails a probe with this instead. */
  probeError?: RhoError;
  checks: Check[];
  wizard: WizardStatus;
  review: WizardReview;
  launch: LaunchEvent[];
  /** Fails a launch after its events. */
  launchError?: RhoError;
  /** Stops a launch before its end, so that a test can see it. */
  launchWaits?: boolean;
  plan: (operation: Operation) => Plan;
}

const HOME = "/Users/ada";
const NOW = Date.now();
const MINUTE = 60_000;
const ago = (minutes: number) => new Date(NOW - minutes * MINUTE).toISOString();

function sandbox(
  folder: string,
  projectId: string,
  running: boolean,
  inUse = false,
  exists = true,
): ListedSandbox {
  const name = `rho-${projectId}-${folder.split("/").at(-1)}`;
  return {
    name,
    projectId,
    workspace: folder,
    workspaceExists: exists,
    running,
    inUse,
    lastUsed: ago(running ? 5 : 900),
  };
}

function resource(
  useCase: string,
  type: string,
  folder: string,
  name: string,
  profile: string,
  scope: "user" | "repo" = "user",
): ListedResource {
  const id = `${useCase}/${folder}/${name}`;
  return {
    id,
    useCase,
    type,
    name,
    scope,
    path: `${HOME}/.config/rho/library/use-cases/${id}`,
    profiles: [profile],
  };
}

const planned = ({
  projectId: _,
  lastUsed: __,
  ...rest
}: ListedSandbox): PlannedSandbox => rest;

/** OpenAI's API as `rho model add` saves it. */
export function openAiServer(keyStored: boolean): ListedProvider {
  return {
    provider: "openai-api",
    baseUrl: OPENAI_URL,
    host: "api.openai.com:443",
    needsKey: true,
    keyCommand: "sbx secret set openai",
    keyStored,
    models: OPENAI_MODELS.map(({ settings: _, ...model }) => ({
      ...model,
      start: false,
      added: true,
      offered: null,
    })),
  };
}

/** The user's own server that needs an API key. */
export function officeServer(keyStored: boolean): ListedProvider {
  return {
    provider: "office",
    baseUrl: "https://office.example.com/v1",
    host: "office.example.com:443",
    needsKey: true,
    keyCommand:
      "sbx secret set-custom --host office.example.com --placeholder sbx-office",
    keyStored,
    models: [
      {
        id: "qwen3-235b",
        start: false,
        added: true,
        offered: null,
        contextWindow: 131_072,
        maxTokens: 32_000,
        images: false,
        thinking: true,
      },
    ],
  };
}

/** A remote MCP server that is ready, unless the changes say something else. */
export function mcpServer(
  name: string,
  changes: Partial<FakeData["mcpServers"][number]> = {},
): FakeData["mcpServers"][number] {
  const host = `mcp.${name}.com`;
  return { name, host, status: "ready", onHost: false, ...changes };
}

const CODING_MODELS = [
  "openai-api/gpt-6.3-astra",
  "openai-api/gpt-6.2-sol",
  "workstation/qwen3-coder-30b",
];

/** What the user's own server has besides the models that are described below. */
const MORE_OFFERED = [
  "phi-4-mini",
  "phi-4",
  "llama-3.3-70b",
  "llama-3.1-8b",
  "mistral-small-24b",
  "magistral-24b",
  "codestral-22b",
  "qwen3-8b",
  "qwen3-32b",
  "deepseek-r1-32b",
  "granite-3.3-8b",
  "olmo-2-32b",
  "starcoder2-15b",
];

/** The same data as in the designs. */
export function demoData(): FakeData {
  const code = `${HOME}/code`;
  const sandboxes = [
    sandbox(`${code}/my-app`, "my-app-7f3c2a", true, true),
    sandbox(`${code}/my-app-checkout`, "my-app-7f3c2a", false),
    sandbox(`${code}/my-app-spike`, "my-app-7f3c2a", false, false, false),
    sandbox(`${code}/agent-evals`, "agent-evals-91be04", true),
    sandbox(`${code}/docs-site`, "docs-site-4b19e0", false),
    sandbox(`${HOME}/notes/reading-notes`, "reading-notes-c03d7e", false),
    sandbox(
      `${code}/old-prototype`,
      "old-prototype-5ad1f8",
      false,
      false,
      false,
    ),
  ];
  const coding = [
    "skills/commit",
    "skills/review",
    "skills/init-workflows",
    "agents/planner.md",
    "agents/reviewer.md",
  ];
  const project = (
    id: string,
    folder: string,
    profile: string,
    resources: string[],
    more: Partial<ShownProject> = {},
  ): ShownProject => ({
    id,
    folder,
    folderExists: true,
    profile,
    dir: `${HOME}/.config/rho/projects/${id}`,
    git: true,
    resources,
    repoResources: [],
    packages: [],
    settings: {},
    workspaces: sandboxes
      .filter(({ projectId }) => projectId === id)
      .map(({ workspace, workspaceExists, name, running, inUse }) => ({
        folder: workspace,
        folderExists: workspaceExists,
        linkedWorktree: workspace !== folder,
        sandbox: { name, running, inUse },
      })),
    ...more,
  });
  const codingServices = {
    keys: ["GITHUB_TOKEN"],
    env: { LOG_LEVEL: "debug" },
    mcpServers: ["linear"],
  };
  const researchServices = {
    keys: ["FIRECRAWL_API_KEY"],
    mcpServers: ["notion"],
  };
  const codingExtras = {
    ...codingServices,
    repoResources: ["workflows/sprint.js"],
    packages: ["npm:pi-subagents@0.27.0"],
    settings: { defaultThinkingLevel: "high", compaction: { enabled: false } },
  };
  return {
    about: {
      home: HOME,
      terminal: "Terminal",
      hasCommand: true,
      reduceTransparency: false,
    },
    projects: [
      project("my-app-7f3c2a", `${code}/my-app`, "coding", coding, {
        ...codingExtras,
        models: CODING_MODELS,
      }),
      project("agent-evals-91be04", `${code}/agent-evals`, "coding", coding, {
        ...codingExtras,
        models: CODING_MODELS,
      }),
      // This one got the profile before it listed any models.
      project(
        "docs-site-4b19e0",
        `${code}/docs-site`,
        "coding",
        coding,
        codingExtras,
      ),
      project(
        "reading-notes-c03d7e",
        `${HOME}/notes/reading-notes`,
        "research",
        [
          "skills/read-paper",
          "extensions/web-search.ts",
          "prompts/summarise.md",
          "mcp/firecrawl.json",
        ],
        { git: false, ...researchServices },
      ),
      project(
        "old-prototype-5ad1f8",
        `${code}/old-prototype`,
        "coding",
        coding,
        { ...codingExtras, folderExists: false },
      ),
    ],
    sandboxes,
    sessions: [
      {
        id: "a41f09c2-1111",
        name: "Move the checkout form to server actions",
        modified: ago(12),
      },
      {
        id: "7c2e8534-2222",
        firstMessage: "Why does the cart total round twice?",
        modified: ago(300),
      },
      {
        id: "e90b1377-3333",
        name: "Write tests for the discount rules",
        modified: ago(2 * 24 * 60),
      },
      {
        id: "3d57aa01-4444",
        name: "Tidy the API error messages",
        modified: ago(10 * 24 * 60),
      },
    ],
    resources: [
      resource("coding", "skill", "skills", "commit", "coding"),
      resource("coding", "skill", "skills", "review", "coding"),
      resource("coding", "skill", "skills", "init-workflows", "coding", "repo"),
      resource("coding", "agent", "agents", "planner.md", "coding"),
      resource("coding", "agent", "agents", "reviewer.md", "coding"),
      resource(
        "coding",
        "workflow",
        "workflows",
        "sprint.js",
        "coding",
        "repo",
      ),
      {
        id: "coding/packages/pi-subagents",
        useCase: "coding",
        type: "package",
        name: "pi-subagents",
        source: "npm:pi-subagents@0.27.0",
        profiles: ["coding"],
      },
      resource(
        "research",
        "extension",
        "extensions",
        "web-search.ts",
        "research",
      ),
      resource("research", "skill", "skills", "read-paper", "research"),
      resource("research", "prompt", "prompts", "summarise.md", "research"),
      {
        ...resource("research", "mcp", "mcp", "firecrawl.json", "research"),
        needs: ["FIRECRAWL_API_KEY"],
      },
    ],
    profiles: [
      {
        name: "coding",
        file: `${HOME}/.config/rho/library/profiles/coding.json`,
        resources: [
          { resource: "coding/skills/commit", scope: "user" },
          { resource: "coding/skills/review", scope: "user" },
          { resource: "coding/skills/init-workflows", scope: "repo" },
          { resource: "coding/agents/planner.md", scope: "user" },
          { resource: "coding/agents/reviewer.md", scope: "user" },
          { resource: "coding/workflows/sprint.js", scope: "repo" },
        ],
        packages: ["npm:pi-subagents@0.27.0"],
        models: CODING_MODELS,
        ...codingServices,
        settings: {
          defaultThinkingLevel: "high",
          compaction: { enabled: false },
        },
      },
      {
        name: "research",
        file: `${HOME}/.config/rho/library/profiles/research.json`,
        resources: [
          { resource: "research/extensions/web-search.ts", scope: "user" },
          { resource: "research/skills/read-paper", scope: "user" },
          { resource: "research/prompts/summarise.md", scope: "user" },
          { resource: "research/mcp/firecrawl.json", scope: "user" },
        ],
        packages: [],
        ...researchServices,
        settings: {},
      },
    ],
    models: [
      {
        provider: "workstation",
        baseUrl: "https://workstation:8000/v1",
        host: "workstation:8000",
        models: [
          {
            id: "qwen3-coder-30b",
            start: true,
            added: true,
            offered: true,
            contextWindow: 131_072,
            maxTokens: 32_000,
            images: false,
            thinking: true,
          },
          {
            id: "devstral-24b",
            start: false,
            added: true,
            offered: true,
            contextWindow: 131_072,
            maxTokens: 32_000,
            images: true,
            thinking: false,
          },
          {
            id: "qwen2.5-coder-7b",
            start: false,
            added: true,
            offered: false,
            contextWindow: 32_768,
            maxTokens: 8192,
            images: false,
            thinking: false,
          },
          {
            id: "glm-4.5-air",
            start: false,
            added: false,
            offered: true,
            contextWindow: 131_072,
            images: false,
          },
          {
            id: "gemma-3-27b",
            start: false,
            added: false,
            offered: true,
            contextWindow: 131_072,
            images: true,
          },
          ...MORE_OFFERED.map((id) => ({
            id,
            start: false,
            added: false,
            offered: true,
            // This one's size is for the user to type.
            ...(id !== "phi-4-mini" && { contextWindow: 131_072 }),
            images: false,
          })),
        ],
      },
      openAiServer(true),
      {
        provider: "this-mac",
        baseUrl: "http://host.docker.internal:1234/v1",
        host: "localhost:1234",
        error: "No answer.",
        models: [
          {
            id: "gemma-3-12b",
            start: false,
            added: true,
            offered: null,
            contextWindow: 32_768,
            maxTokens: 8192,
            images: true,
            thinking: false,
          },
        ],
      },
    ],
    otherKeys: [],
    serviceKeys: [
      {
        variable: "FIRECRAWL_API_KEY",
        host: "api.firecrawl.dev",
        stored: true,
      },
      { variable: "GITHUB_TOKEN", host: "api.github.com", stored: true },
      { variable: "SENTRY_AUTH_TOKEN", host: "sentry.io", stored: false },
    ],
    mcpServers: [
      mcpServer("deepwiki"),
      mcpServer("linear", { host: "mcp.linear.app" }),
      mcpServer("notion", { status: "needs-login" }),
    ],
    probed: {
      baseUrl: "http://gpu-box:8080/v1",
      provider: null,
      suggestedName: "gpu-box",
      models: [
        {
          id: "glm-4.5-air",
          added: false,
          contextWindow: 131_072,
          maxTokens: 32_000,
          images: false,
        },
        {
          id: "gemma-3-27b",
          added: false,
          contextWindow: 131_072,
          maxTokens: 32_000,
          images: true,
        },
        {
          id: "phi-4-mini",
          added: false,
          contextWindow: null,
          maxTokens: null,
          images: false,
        },
        {
          id: "nomic-embed-text",
          added: false,
          contextWindow: 8192,
          maxTokens: 2048,
          images: false,
        },
      ],
    },
    checks: [
      {
        name: "Platform",
        group: "machine",
        status: "pass",
        message: "macOS on Apple silicon",
      },
      { name: "Node.js", group: "machine", status: "pass", message: "26.15.0" },
      { name: "Git", group: "machine", status: "pass", message: "2.50.1" },
      {
        name: "sbx",
        group: "machine",
        status: "pass",
        message: "0.57.0 works, and is signed in",
      },
      {
        name: "Models",
        group: "models",
        status: "pass",
        message:
          "43 in models.json. Pi starts with workstation/qwen3-coder-30b, unless a project lists its models.",
      },
      {
        name: "workstation (workstation:8000) from this Mac",
        group: "models",
        provider: "workstation",
        status: "fail",
        message: "It no longer offers qwen2.5-coder-7b.",
      },
      {
        name: "openai-api (api.openai.com:443) from this Mac",
        group: "models",
        provider: "openai-api",
        status: "skip",
        message:
          "It answers, but needs an API key. Only a sandbox can use the key.",
      },
      {
        name: "this-mac (localhost:1234) from this Mac",
        group: "models",
        provider: "this-mac",
        status: "fail",
        message: "No answer. Check that the server is running.",
      },
      {
        name: "Project's keys",
        group: "services",
        status: "pass",
        message: "sbx has GITHUB_TOKEN.",
      },
      {
        name: "Project's MCP servers",
        group: "services",
        status: "pass",
        message: "linear can be used.",
      },
      {
        name: "openai-api (api.openai.com:443) from the sandbox",
        group: "sandbox",
        provider: "openai-api",
        status: "fail",
        problem: "key",
        message:
          "The server refused with status 401, so its API key is probably missing or wrong. Store it with: sbx secret set openai",
      },
      {
        name: "workstation (workstation:8000) from the sandbox",
        group: "sandbox",
        provider: "workstation",
        status: "pass",
        message: "The server answers.",
      },
      {
        name: "this-mac (localhost:1234) from the sandbox",
        group: "sandbox",
        provider: "this-mac",
        status: "skip",
        message: "Not checked, because this project doesn't list it.",
      },
    ],
    wizard: { state: "none", draft: null },
    review: demoReview(),
    launch: [
      { type: "started", step: "folder" },
      {
        type: "plan",
        project: "docs-site-4b19e0",
        folder: `${code}/docs-site`,
        resources: 6,
        packages: 1,
        settings: 2,
        hosts: ["workstation:8000"],
        blocked: ["api.openai.com:443"],
        model: "workstation/qwen3-coder-30b",
        ...{ keys: ["GITHUB_TOKEN"], env: ["LOG_LEVEL"] },
        mcpServers: ["linear"],
      },
      { type: "done", step: "folder" },
      { type: "started", step: "sandbox" },
      { type: "done", step: "sandbox", was: "stopped" },
      { type: "started", step: "copy" },
      { type: "done", step: "copy" },
      { type: "started", step: "network" },
      { type: "done", step: "network" },
      { type: "ready", sandbox: "rho-docs-site-4b19e0-docs-site" },
    ],
    plan: (operation) => demoPlan(operation, sandboxes),
  };
}

/** The package in the arguments of `resource add`, if there is one. */
function demoPackage(
  args: string[],
): { id: string; source: string } | undefined {
  const [, , text = ""] = args;
  const match = /^(?:npm:)?((?:@[^/@]+\/)?[^/@~.]+)(?:@(.+))?$/.exec(text);
  if (!match || !/^npm:|@/.test(text)) return undefined;
  const [, name, version = "0.27.0"] = match;
  const useCase = args.includes("--use-case")
    ? args[args.indexOf("--use-case") + 1]
    : "coding";
  return {
    id: `${useCase}/packages/${name}`,
    source: `npm:${name}@${version}`,
  };
}

function demoPlan(
  { kind, args, cwd }: Operation,
  sandboxes: ListedSandbox[],
): Plan {
  const last = args.at(-1) ?? "";
  switch (kind) {
    case "applyProfile": {
      const mode = args.includes("--reset")
        ? "reset"
        : args.includes("--update")
          ? "update"
          : "create";
      return {
        kind,
        folder: cwd ?? "",
        git: true,
        mode,
        profile: args.includes("--profile")
          ? args[args.indexOf("--profile") + 1]
          : undefined,
        adds: [
          "extensions/web-search.ts",
          "skills/read-paper",
          "prompts/summarise.md",
        ],
        replaces: [],
        removes:
          mode === "reset"
            ? [
                "skills/commit",
                "skills/review",
                "agents/planner.md",
                "agents/reviewer.md",
                "packages/pi-subagents",
              ]
            : [],
        repoLevel: args.includes("coding")
          ? ["skills/init-workflows", "workflows/sprint.js"]
          : [],
        overwrites: [],
        leaves: [],
        contents: "",
      };
    }
    case "deleteProject":
      return {
        kind,
        project: last,
        dir: `${HOME}/.config/rho/projects/${last}`,
        folder: `${HOME}/code/my-app`,
        folderExists: true,
        sandboxes: sandboxes
          .filter(({ projectId }) => projectId === last)
          .map(planned),
      };
    case "resetSandbox":
      return {
        kind,
        sandboxes: sandboxes.filter(({ name }) => name === last).map(planned),
      };
    case "deleteSandboxes":
      return {
        kind,
        sandboxes: sandboxes
          .filter((item) =>
            last === "prune" ? !item.workspaceExists : item.name === last,
          )
          .map(planned),
      };
    case "addResources": {
      const optionOf = (option: string) =>
        args.includes(option) ? args[args.indexOf(option) + 1] : undefined;
      if (optionOf("--type") === "mcp") {
        const name = optionOf("--name") ?? "from-file";
        return {
          kind,
          adds: [`${optionOf("--use-case")}/mcp/${name}.json`],
          ...{ replaces: [], keeps: [], unchanged: [] },
          ...{ packages: [], skipped: [], contents: "" },
        };
      }
      const found = demoPackage(args);
      return {
        kind,
        adds: [found?.id ?? "coding/skills/release-notes"],
        replaces: [],
        keeps: [],
        unchanged: [],
        packages: found ? [found.source] : [],
        skipped: [],
        contents: "",
      };
    }
    case "removeResource":
      return { kind, resource: last };
    case "removeProfile":
      return { kind, profile: last };
    case "removeModel": {
      const [provider = "", ...rest] = last.split("/");
      return {
        kind,
        provider,
        model: rest.join("/"),
        removesProvider: false,
        modelsLeft: 3,
        start: { provider: "workstation", id: "qwen3-coder-30b" },
        profiles: [],
      };
    }
    case "removeProvider":
      return {
        kind,
        provider: last,
        models: OPENAI_MODELS.map(({ id }) => id),
        modelsLeft: 4,
        start: { provider: "workstation", id: "qwen3-coder-30b" },
        profiles: [
          {
            name: "coding",
            lists: 2,
            start: { provider: "workstation", id: "qwen3-coder-30b" },
          },
        ],
        unusedHost: "api.openai.com:443",
        removeKeyCommand: "sbx secret rm openai",
      };
  }
}

function demoReview(): WizardReview {
  const added = (path: string, text: string) => ({
    path,
    omitted: 0,
    lines: text.split("\n").map((line) => `+${line}`),
  });
  return {
    id: "review-1",
    conflict: null,
    draft: `${HOME}/.cache/rho/wizard`,
    changes: [
      {
        action: "added",
        name: "server address of gpu-box",
        path: "models.json",
        details: ["http://gpu-box:8080/v1"],
        risk: "server",
      },
      {
        action: "added",
        name: "extension writing/extensions/word-count.ts",
        path: "library/use-cases/writing/extensions/word-count.ts",
        details: [],
        risk: "code",
      },
      {
        action: "added",
        name: "skill writing/skills/edit-draft",
        path: "library/use-cases/writing/skills/edit-draft",
        details: [],
      },
      {
        action: "added",
        name: "profile writing",
        path: "library/profiles/writing.json",
        details: [
          "picks writing/skills/edit-draft (user-level)",
          "picks writing/extensions/word-count.ts (user-level)",
          'sets defaultThinkingLevel to "medium"',
        ],
      },
      {
        action: "changed",
        name: "profile research",
        path: "library/profiles/research.json",
        details: [
          "sends prompts and code to api.openai.com:443, with your API key",
          "no longer picks research/prompts/summarise.md",
          "picks writing/skills/edit-draft (user-level)",
          "may use only openai-api/gpt-6.2-sol, workstation/qwen3-coder-30b",
        ],
        risk: "server",
      },
      {
        action: "added",
        name: "model gpu-box/glm-4.5-air",
        path: "models.json",
        details: [],
      },
    ],
    files: [
      {
        path: "models.json",
        omitted: 0,
        lines: [
          '   "providers": {',
          '+    "gpu-box": {',
          '+      "baseUrl": "http://gpu-box:8080/v1",',
          '+      "api": "openai-completions",',
          '+      "models": [{ "id": "glm-4.5-air" }]',
          "+    }",
          "   }",
        ],
      },
      added(
        "library/use-cases/writing/extensions/word-count.ts",
        'import { readFile } from "node:fs/promises";\nimport type { ExtensionAPI } from "@earendil-works/pi-coding-agent";\n\nexport default function (pi: ExtensionAPI) {\n  pi.registerCommand("words", {\n    description: "Count the words in a file",\n    handler: async (path, ctx) => {\n      const text = await readFile(path, "utf8");\n      const words = text.trim().split(/\\s+/).length;\n      ctx.ui.notify(String(words));\n    },\n  });\n}',
      ),
      added(
        "library/use-cases/writing/skills/edit-draft/SKILL.md",
        "---\nname: edit-draft\ndescription: Tighten a draft without changing its voice.\n---\n\n1. Read the whole draft before you change anything.\n2. Cut words that add nothing.",
      ),
      added(
        "library/profiles/writing.json",
        '{\n  "schemaVersion": 1,\n  "name": "writing"\n}',
      ),
      {
        path: "library/profiles/research.json",
        omitted: 0,
        lines: [
          '   "resources": [',
          '-    { "resource": "research/prompts/summarise.md", "scope": "user" }',
          '+    { "resource": "writing/skills/edit-draft", "scope": "user" }',
          "   ],",
          '+  "models": [',
          '+    "openai-api/gpt-6.2-sol",',
          '+    "workstation/qwen3-coder-30b"',
          "+  ],",
        ],
      },
    ],
  };
}

/** Everything that was asked of the fake, for tests to look at. */
export type Call = [name: string, ...given: unknown[]];

export interface FakeRho extends Rho {
  data: FakeData;
  calls: Call[];
  /** Send an event, as the other window would. */
  emit: (event: string, payload?: unknown) => void;
  /** Store or delete a key, as the user would in the terminal. */
  answerKey: (provider: string, stored: boolean) => void;
  /** Change a service, as the user would in the terminal. Null removes it. */
  answerService: (
    type: "key" | "server",
    name: string,
    status: ListedServer["status"] | null,
  ) => void;
}

/** A profile after some changes. Leaves out where its resources go. */
function changed(
  name: string,
  before: ListedProfile | undefined,
  { add = [], remove = [], set, unset = [], ...changes }: ProfileChanges,
  library: ListedResource[],
): ListedProfile {
  const files = (before?.resources ?? []).filter(
    ({ resource }) => !remove.includes(resource),
  );
  const packages = (before?.packages ?? []).filter(
    (source) =>
      !remove.some((id) => source.includes(`${id.split("/").pop()}@`)),
  );
  for (const item of library.filter(({ id }) => add.includes(id))) {
    if ("source" in item) packages.push(item.source);
    else files.push({ resource: item.id, scope: item.scope });
  }
  const settings = { ...before?.settings, ...set };
  for (const key of unset) delete settings[key];
  const models = changes.defaultModels
    ? undefined
    : (changes.models ?? before?.models);
  const env = { ...before?.env, ...changes.env };
  for (const key of changes.unsetEnv ?? []) delete env[key];
  const keys = changes.keys ?? before?.keys ?? [];
  const mcpServers = changes.mcpServers ?? before?.mcpServers ?? [];
  return {
    name,
    file: `${HOME}/.config/rho/library/profiles/${name}.json`,
    ...{ resources: files, packages, settings },
    ...(models && { models }),
    ...(keys.length > 0 && { keys }),
    ...(Object.keys(env).length > 0 && { env }),
    ...(mcpServers.length > 0 && { mcpServers }),
  };
}

/** A rho that runs nothing. */
export function createFakeRho(changes: Partial<FakeData> = {}): FakeRho {
  const data = { ...demoData(), ...changes };
  const calls: Call[] = [];
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const note = <Result>(call: Call, result: Result): Promise<Result> => {
    calls.push(call);
    return Promise.resolve(structuredClone(result));
  };
  const nothing = { code: 0, stdout: "", stderr: "" };
  const emit = (event: string, payload?: unknown) => {
    for (const handle of listeners.get(event) ?? []) handle(payload);
  };

  const answerKey = (provider: string, stored: boolean) => {
    data.models = data.models.map((server) =>
      server.provider === provider ? { ...server, keyStored: stored } : server,
    );
  };

  const answerService: FakeRho["answerService"] = (type, name, status) => {
    if (type === "key") {
      const stored = status === "ready";
      data.serviceKeys = data.serviceKeys.flatMap((key) =>
        key.variable !== name ? key : status ? { ...key, stored } : [],
      );
      return;
    }
    const known = data.mcpServers.find((server) => server.name === name);
    const others = data.mcpServers.filter((server) => server !== known);
    const added = calls.findLast(
      ([call, server]) =>
        call === "addMcpServer" && (server as { name: string }).name === name,
    )?.[1] as { url: string } | undefined;
    const host = known?.host ?? (added && new URL(added.url).host) ?? null;
    data.mcpServers = status
      ? [...others, mcpServer(name, { ...known, host, status })]
      : others;
  };
  const listedBy = (field: "keys" | "mcpServers", name: string) =>
    data.profiles
      .filter((profile) => profile[field]?.includes(name))
      .map((profile) => profile.name);

  const host: Host = {
    about: async () => data.about,
    run: async () => nothing,
    runLines: async () => nothing,
    cancel: (id) => note(["cancel", id], undefined),
    openTerminal: (args, cwd) => note(["openTerminal", args, cwd], undefined),
    showTerminal: () => note(["showTerminal"], undefined),
    showInFinder: (path) => note(["showInFinder", path], undefined),
    choose: (kind) =>
      note(
        ["choose", kind],
        kind === "folder"
          ? `${HOME}/code/shop-api`
          : `${HOME}/skills/release-notes`,
      ),
    setTray: (state, running) => note(["setTray", state, running], undefined),
    showMain: () => note(["showMain"], undefined),
    hidePanel: () => note(["hidePanel"], undefined),
    resizePanel: async () => {},
    quit: () => note(["quit"], undefined),
    send: (window, event, payload) =>
      note(["send", window, event, payload], undefined),
    on: async (event, handle) => {
      const handlers = listeners.get(event) ?? new Set();
      listeners.set(event, handlers.add(handle));
      return () => handlers.delete(handle);
    },
  };

  return {
    data,
    calls,
    emit,
    answerKey,
    answerService,
    host,
    projects: async () =>
      data.projects.map(({ id, folder, folderExists, profile }) => ({
        id,
        folder,
        folderExists,
        profile,
      })),
    project: async (id) => {
      const found = data.projects.find((project) => project.id === id);
      if (!found)
        throw new RhoError(`There is no project ${id}.`, "no-project");
      return structuredClone(found);
    },
    moveProject: (id, folder) => {
      const found = data.projects.find((project) => project.id === id);
      if (found) Object.assign(found, { folder, folderExists: true });
      return note(["moveProject", id, folder], nothing);
    },
    sandboxes: async () => structuredClone(data.sandboxes),
    sessions: async (folder, start) => {
      const found = data.sandboxes.find(
        ({ workspace }) => workspace === folder,
      );
      if (!found)
        throw new RhoError("This workspace has no sandbox.", "no-sandbox");
      if (!found.running && !start)
        throw new RhoError("The sandbox is stopped.", "sandbox-stopped");
      if (start) {
        calls.push(["startSandbox", folder]);
        found.running = true;
      }
      return structuredClone(data.sessions);
    },
    resources: async () => structuredClone(data.resources),
    profiles: async () => structuredClone(data.profiles),
    saveProfile: (action, name, changes) => {
      const before = data.profiles.find((profile) => profile.name === name);
      data.profiles = [
        ...data.profiles.filter((profile) => profile !== before),
        changed(name, before, changes, data.resources),
      ].sort((a, b) => a.name.localeCompare(b.name));
      return note(["saveProfile", action, name, changes], nothing);
    },
    models: async (check) => {
      calls.push(["models", check]);
      return structuredClone(data.models);
    },
    probeServer: async (url) => {
      calls.push(["probeServer", url]);
      if (data.probeError) throw data.probeError;
      if (!data.probed)
        throw new RhoError("The server gives no answer.", "unreachable");
      return structuredClone(data.probed);
    },
    addModels: (models) => {
      const { provider, baseUrl, needsKey } = models;
      const added = models.models.map((model) => ({
        ...model,
        start: false,
        added: true,
        offered: null,
      }));
      data.models = data.models.map((server) => {
        if (server.provider !== provider) return server;
        const others = server.models.filter(
          ({ id }) => !added.some((model) => model.id === id),
        );
        return { ...server, models: [...others, ...added] };
      });
      if (!data.models.some((server) => server.provider === provider))
        data.models = [
          ...data.models,
          {
            provider,
            baseUrl,
            host: new URL(baseUrl).host,
            ...(needsKey && {
              needsKey,
              keyCommand: "sbx secret set-custom",
              keyStored: false,
            }),
            models: added,
          },
        ];
      return note(["addModels", models], nothing);
    },
    addOpenAi: () => {
      const { keyStored } = data.models.find(
        ({ provider }) => provider === "openai-api",
      ) ?? { keyStored: false };
      data.models = [
        ...data.models.filter(({ provider }) => provider !== "openai-api"),
        openAiServer(keyStored ?? false),
      ];
      return note(["addOpenAi"], nothing);
    },
    keys: async () => [
      ...data.models
        .filter(({ keyCommand }) => keyCommand)
        .map(
          ({ provider, host, keyStored, models }): ListedKey => ({
            name: provider,
            provider,
            host,
            stored: keyStored ?? false,
            models: models.map(({ id }) => id),
          }),
        ),
      ...data.serviceKeys.map(
        ({ variable, host, stored }): ListedKey => ({
          name: `sbx-rho-${variable}`,
          provider: null,
          models: [],
          ...{ variable, host, stored },
          profiles: listedBy("keys", variable),
        }),
      ),
      ...data.otherKeys.map(
        (name): ListedKey => ({
          name,
          provider: null,
          host: null,
          stored: true,
          models: [],
        }),
      ),
    ],
    setKey: (provider) => note(["setKey", provider], undefined),
    removeKey: (provider) => note(["removeKey", provider], undefined),
    addKey: (key) => {
      // rho saves it before sbx asks.
      const { name, hosts } = key;
      const added = { variable: name, host: hosts.join(", "), stored: false };
      data.serviceKeys = [...data.serviceKeys, added];
      return note(["addKey", key], undefined);
    },
    mcpServers: async () =>
      data.mcpServers.map((server) => ({
        ...server,
        profiles: listedBy("mcpServers", server.name),
      })),
    addMcpServer: (server) => note(["addMcpServer", server], undefined),
    signInToMcp: (name) => note(["signInToMcp", name], undefined),
    removeMcpServer: (name) => note(["removeMcpServer", name], undefined),
    startWith: (model) => note(["startWith", model], nothing),
    doctor: (options) => note(["doctor", options], data.checks),
    wizardStatus: async () => structuredClone(data.wizard),
    wizardReview: async () => structuredClone(data.review),
    saveWizard: (id) => {
      data.wizard = { state: "none", draft: null };
      return note(["saveWizard", id], nothing);
    },
    discardWizard: () => {
      data.wizard = { state: "none", draft: null };
      return note(["discardWizard"], nothing);
    },
    finishWizard: () => {
      data.wizard = { ...data.wizard, state: "waiting" };
      return note(["finishWizard"], nothing);
    },
    preview: async <Kind extends Plan["kind"]>(operation: Operation<Kind>) =>
      ({
        id: "preview-1",
        ...data.plan(operation),
      }) as unknown as Preview<Kind>,
    approve: (operation, id) => note(["approve", operation.args, id], nothing),
    prepareLaunch: async (_id, target, onEvent) => {
      calls.push(["prepareLaunch", target]);
      for (const event of data.launch) onEvent(event);
      if (data.launchError) throw data.launchError;
      if (data.launchWaits) await new Promise(() => {});
    },
    cancel: (id) => host.cancel(id),
    openPi: (target, latest) => note(["openPi", target, latest], undefined),
    openSession: (folder, session) =>
      note(["openSession", folder, session], undefined),
    openWizard: () => {
      data.wizard = { state: "open", draft: data.review.draft };
      return note(["openWizard"], undefined);
    },
  };
}
