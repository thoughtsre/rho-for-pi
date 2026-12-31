import type { Check } from "../../../../src/core/doctor.ts";
import type { LaunchEvent } from "../../../../src/core/launch.ts";
import { OPENAI_URL } from "../../../../src/core/model-keys.ts";
import type { ModelRef, NewModels } from "../../../../src/core/models.ts";
import type { ProbedServer } from "../../../../src/core/new-models.ts";
import type {
  ListedKey,
  ListedProfile,
  ListedProject,
  ListedProvider,
  ListedResource,
  ListedSandbox,
  ListedServer,
  ListedSession,
  Preview,
  PrintedError,
  ShownProject,
} from "../../../../src/core/output.ts";
import type { Plan } from "../../../../src/core/plan.ts";
import type { ProfileChanges } from "../../../../src/core/profile.ts";
import type {
  WizardReview,
  WizardStatus,
} from "../../../../src/core/wizard.ts";
import type { Host, Output, RunOptions } from "./host.ts";

export type {
  Check,
  LaunchEvent,
  ListedKey,
  ListedProfile,
  ListedProject,
  ListedProvider,
  ListedResource,
  ListedSandbox,
  ListedServer,
  ListedSession,
  ModelRef,
  NewModels,
  Preview,
  ProbedServer,
  ShownProject,
  WizardReview,
  WizardStatus,
};

/** A problem that rho found. The codes are in docs/specs/cli.md. */
export class RhoError extends Error {
  readonly code: string;

  constructor(message: string, code = "other") {
    super(message);
    this.code = code;
  }
}

/** Something that rho shows a preview of, and does only once it is approved. */
export interface Operation<Kind extends Plan["kind"] = Plan["kind"]> {
  kind: Kind;
  args: string[];
  cwd?: string | undefined;
}

/** The folder of a launch. A linked worktree has no ID of its own. */
export interface LaunchTarget {
  project: string;
  /** Set for a worktree other than the project's own folder. */
  worktree?: string | undefined;
}

/** An API key for a service, without the key itself. */
export interface NewKey {
  /** The variable that programs read. */
  name: string;
  hosts: string[];
  /** Left out if the service reads the key from a usual header. */
  header?: string | undefined;
}

/** A remote MCP server, without its key or login. */
export interface NewMcpServer {
  name: string;
  url: string;
  /** The header with its key, if it needs one. */
  header?: string | undefined;
}

export type Rho = ReturnType<typeof createRho>;

/** One function for each rho command that the app uses. */
export function createRho(host: Host) {
  async function read<Result>(
    args: string[],
    options?: RunOptions,
  ): Promise<Result> {
    const output = await run(args, options);
    try {
      return JSON.parse(output.stdout) as Result;
    } catch {
      throw new RhoError(
        `rho gave an answer that the app can't read: ${output.stdout.slice(0, 200)}`,
      );
    }
  }

  async function run(args: string[], options?: RunOptions): Promise<Output> {
    return checked(await host.run(args, options).catch(asRhoError));
  }

  return {
    host,

    projects: () => read<ListedProject[]>(["project", "list", "--json"]),
    project: (id: string) =>
      read<ShownProject>(["project", "show", id, "--json"]),
    /** Say where a project's folder is now. */
    moveProject: (id: string, folder: string) =>
      run(["project", "move", id, folder, "--json"]),
    sandboxes: () => read<ListedSandbox[]>(["sandbox", "list", "--json"]),
    /** Fails with `sandbox-stopped` unless `start` is true. */
    sessions: (folder: string, start = false) =>
      read<ListedSession[]>(
        ["sessions", "--json", ...(start ? [] : ["--no-start"])],
        { cwd: folder },
      ),

    resources: () => read<ListedResource[]>(["resource", "list", "--json"]),
    profiles: () => read<ListedProfile[]>(["profile", "list", "--json"]),
    saveProfile: (
      action: "create" | "edit",
      name: string,
      changes: ProfileChanges,
    ) => run(["profile", action, name, ...profileArgs(changes), "--json"]),

    /** With `check`, rho asks each server what it offers. */
    models: (check: boolean) =>
      read<ListedProvider[]>([
        "model",
        "list",
        "--json",
        ...(check ? [] : ["--no-check"]),
      ]),
    probeServer: (url: string) =>
      read<ProbedServer>(["model", "probe", url, "--json"]),
    addModels: (models: NewModels) =>
      run(["model", "add", "--json-input"], { input: JSON.stringify(models) }),
    /** Add every OpenAI model that isn't in the file. Blocks OpenAI first. */
    addOpenAi: () => run(["model", "add", "--url", OPENAI_URL]),
    startWith: ({ provider, id }: ModelRef) =>
      run(["model", "add", id, "--provider", provider, "--start"]),

    /** The keys that `sbx` has, or that a server needs. Never the keys themselves. */
    keys: () => read<ListedKey[]>(["key", "list", "--json"]),
    /**
     * Let `sbx` ask for an API key in the terminal. The name is a model provider,
     * or the variable of another key.
     */
    setKey: (name: string) =>
      host.openTerminal(["key", "set", name]).catch(asRhoError),
    /** Let `sbx` delete an API key. It asks in the terminal. */
    removeKey: (name: string) =>
      host.openTerminal(["key", "remove", name]).catch(asRhoError),
    /** Add a key for a service, which `sbx` asks for in the terminal. */
    addKey: ({ name, hosts, header }: NewKey) =>
      host
        .openTerminal([
          ...["key", "add", name, "--host", ...hosts],
          ...(header ? ["--header", header] : []),
        ])
        .catch(asRhoError),

    /** The remote MCP servers in `sbx`. */
    mcpServers: () => read<ListedServer[]>(["mcp", "list", "--json"]),
    /** Add a server. `sbx` asks for its key or login in the terminal. */
    addMcpServer: ({ name, url, header }: NewMcpServer) =>
      host
        .openTerminal([
          ...["mcp", "add", name, "--url", url],
          ...(header ? ["--header", header] : []),
        ])
        .catch(asRhoError),
    /** Let `sbx` open the browser to sign in. */
    signInToMcp: (name: string) =>
      host.openTerminal(["mcp", "login", name]).catch(asRhoError),
    /** Let `sbx` remove a server. It asks in the terminal. */
    removeMcpServer: (name: string) =>
      host.openTerminal(["mcp", "remove", name]).catch(asRhoError),

    /** Failed checks are a result, and not an error. */
    async doctor({
      project,
      start,
    }: {
      project?: string | undefined;
      start: boolean;
    }): Promise<Check[]> {
      const args = [
        "doctor",
        ...(project ? [project] : []),
        "--json",
        ...(start ? [] : ["--no-start"]),
      ];
      const output = await host.run(args).catch(asRhoError);
      const checks = parse(output.stdout);
      if (Array.isArray(checks)) return checks as Check[];
      checked({ ...output, code: 1 });
      throw new RhoError("rho couldn't check your setup.");
    },

    wizardStatus: () => read<WizardStatus>(["wizard", "status", "--json"]),
    wizardReview: () => read<WizardReview>(["wizard", "review", "--json"]),
    saveWizard: (id: string) => run(["wizard", "save", id, "--json"]),
    discardWizard: () => run(["wizard", "discard", "--yes", "--json"]),
    /** Clean up after a terminal that was closed. Keeps the changes. */
    finishWizard: () => run(["wizard", "finish", "--json"]),

    /** What an operation would do. Changes nothing. */
    preview: <Kind extends Plan["kind"]>({ args, cwd }: Operation<Kind>) =>
      read<Preview<Kind>>([...args, "--preview"], { cwd }),
    /** Do exactly what the preview with this ID said. */
    approve: ({ args, cwd }: Operation, id: string) =>
      run([...args, "--approve", id], { cwd }),

    /** Get a sandbox ready for Pi, and report each step. */
    async prepareLaunch(
      id: string,
      { project, worktree }: LaunchTarget,
      onEvent: (event: LaunchEvent) => void,
    ) {
      const args = [
        "launch",
        ...(worktree ? [] : [project]),
        "--prepare",
        "--json",
      ];
      const output = await host
        .runLines(id, args, { cwd: worktree }, (line) => {
          const event = parse(line);
          if (event && typeof event === "object" && "type" in event)
            onEvent(event as LaunchEvent);
        })
        .catch(asRhoError);
      checked(output, output.stdout.trim().split("\n").at(-1));
    },
    cancel: (id: string) => host.cancel(id),
    /** Run Pi in a sandbox that `prepareLaunch` got ready. */
    openPi: ({ project, worktree }: LaunchTarget, latest: boolean) =>
      host
        .openTerminal(
          [
            "launch",
            ...(worktree ? [] : [project]),
            "--prepared",
            ...(latest ? ["--", "--continue"] : []),
          ],
          worktree,
        )
        .catch(asRhoError),
    /** Continue one session. rho gets the sandbox ready in the terminal. */
    openSession: (folder: string, session: string) =>
      host.openTerminal(["resume", session], folder).catch(asRhoError),
    openWizard: () =>
      host.openTerminal(["wizard", "--review-later"]).catch(asRhoError),
  };
}

export interface ApplyChoice {
  folder: string;
  profile?: string | undefined;
  /** Leave it out for a new project. */
  mode?: "update" | "reset";
  /** Leave files in `.pi/` that differ. */
  keepExisting?: boolean;
}

/** The operations that need a preview. */
export const operations = {
  applyProfile: ({
    folder,
    profile,
    mode,
    keepExisting,
  }: ApplyChoice): Operation<"applyProfile"> => ({
    kind: "applyProfile",
    args: [
      "init",
      ...(profile ? ["--profile", profile] : []),
      ...(mode ? [`--${mode}`] : []),
      ...(keepExisting ? ["--keep-existing"] : []),
    ],
    cwd: folder,
  }),
  deleteProject: (id: string): Operation<"deleteProject"> => ({
    kind: "deleteProject",
    args: ["project", "remove", id],
  }),
  resetSandbox: (name: string): Operation<"resetSandbox"> => ({
    kind: "resetSandbox",
    args: ["sandbox", "reset", name],
  }),
  deleteSandbox: (name: string): Operation<"deleteSandboxes"> => ({
    kind: "deleteSandboxes",
    args: ["sandbox", "remove", name],
  }),
  /** Delete the sandboxes whose folder no longer exists. */
  cleanUp: (): Operation<"deleteSandboxes"> => ({
    kind: "deleteSandboxes",
    args: ["sandbox", "prune"],
  }),
  addResources: (
    sources: string[],
    {
      useCase,
      type,
      name,
      keys = [],
    }: {
      useCase?: string | undefined;
      type?: string | undefined;
      /** For an MCP server from a package: what to call it. */
      name?: string | undefined;
      /** For an MCP server from a package: the variables that it reads. */
      keys?: string[];
    },
  ): Operation<"addResources"> => ({
    kind: "addResources",
    args: [
      "resource",
      "add",
      ...sources,
      ...(useCase ? ["--use-case", useCase] : []),
      ...(type ? ["--type", type] : []),
      ...(name ? ["--name", name] : []),
      ...(keys.length > 0 ? ["--keys", ...keys] : []),
    ],
  }),
  removeResource: (id: string): Operation<"removeResource"> => ({
    kind: "removeResource",
    args: ["resource", "remove", id],
  }),
  removeProfile: (name: string): Operation<"removeProfile"> => ({
    kind: "removeProfile",
    args: ["profile", "remove", name],
  }),
  removeModel: ({ provider, id }: ModelRef): Operation<"removeModel"> => ({
    kind: "removeModel",
    args: ["model", "remove", `${provider}/${id}`],
  }),
  /** Remove a server with all its models. */
  removeServer: (provider: string): Operation<"removeProvider"> => ({
    kind: "removeProvider",
    args: ["model", "remove", "--provider", provider],
  }),
};

function profileArgs({
  add,
  remove,
  repoLevel,
  userLevel,
  set,
  unset,
  models,
  defaultModels,
  keys,
  env,
  unsetEnv,
  mcpServers,
}: ProfileChanges): string[] {
  const settings = Object.entries(set ?? {}).map(
    ([name, value]) => `${name}=${JSON.stringify(value)}`,
  );
  const lists: [string, string[] | undefined][] = [
    ["--add", add],
    ["--remove", remove],
    ["--repo-level", repoLevel],
    ["--user-level", userLevel],
    ["--set", settings],
    ["--unset", unset],
    ["--models", models],
    ["--keys", keys],
    ["--env", Object.entries(env ?? {}).map((pair) => pair.join("="))],
    ["--unset-env", unsetEnv],
    ["--mcp-servers", mcpServers],
  ];
  return [
    ...lists.flatMap(([option, values]) =>
      values?.length ? [option, ...values] : [],
    ),
    ...(defaultModels ? ["--default-models"] : []),
    // An empty list is a change too.
    ...(keys?.length === 0 ? ["--no-keys"] : []),
    ...(mcpServers?.length === 0 ? ["--no-mcp-servers"] : []),
  ];
}

/** Throw the error that a command printed, if it failed. */
function checked(output: Output, printed = output.stdout): Output {
  if (output.code === 0) return output;
  const result = parse(printed) as Partial<PrintedError> | undefined;
  if (result?.error)
    throw new RhoError(result.error.message, result.error.code);
  const message = output.stderr
    .trim()
    .split("\n")
    .at(-1)
    ?.replace(/^error: /, "");
  throw new RhoError(message || "rho stopped without saying why.");
}

/** The Rust side rejects with a plain message. */
function asRhoError(error: unknown): never {
  throw new RhoError(error instanceof Error ? error.message : String(error));
}

/** Undefined if it isn't JSON. */
function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
