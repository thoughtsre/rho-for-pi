import { errorCode, UserError } from "./errors.ts";
import { UnreachableError } from "./http.ts";
import {
  assertMounts,
  findTarget,
  NoProjectError,
  type Target,
} from "./launch.ts";
import type { Machine } from "./machine.ts";
import { hasServiceKey, keyCommand, plainHttpNote } from "./model-keys.ts";
import { fetchModels, modelsUrl, NeedsKeyError } from "./model-server.ts";
import {
  type ModelSelection,
  type Provider,
  readModelConfig,
  readProviders,
  readSelection,
} from "./models.ts";
import { sandboxName } from "./names.ts";
import { storagePaths } from "./paths.ts";
import type { Project } from "./project.ts";
import { loginCommand, serverProblem } from "./remote-servers.ts";
import type { Sandboxes, SandboxInfo } from "./sandbox.ts";
import { readServiceKeys } from "./service-keys.ts";

export type CheckGroup = "machine" | "models" | "services" | "sandbox";

export interface Check {
  name: string;
  /**
   * What it is about: this machine, the models, the project's keys and MCP
   * servers, or the folder's sandbox.
   */
  group: CheckGroup;
  /** The provider whose server this checks, if it does. */
  provider?: string;
  /** What is wrong, if the user can fix it by storing the API key again. */
  problem?: "key";
  /** The key or remote MCP server that needs a fix, if this is about one. */
  service?: { type: "key" | "server"; name: string };
  status: "pass" | "warn" | "fail" | "skip";
  /** What was found, how to fix it, or why it was skipped. */
  message: string;
}

export interface DoctorOptions {
  cwd: string;
  home: string;
  machine: Machine;
  /** The versions of Node that rho supports, such as `>=26.15.0`. */
  nodeRange: string;
  /** Check this project's own folder, instead of `cwd`. */
  projectId?: string | undefined;
  /** Skip a stopped sandbox instead of starting it. */
  noStart?: boolean | undefined;
  sandboxes: Sandboxes;
}

/** A check that may not have a group yet. */
type Result = Omit<Check, "group"> & Partial<Pick<Check, "group">>;

/**
 * Check whether a launch from `cwd` would give Pi a model that works. Changes
 * nothing, but can start the workspace's sandbox if it is stopped.
 */
export async function doctor(options: DoctorOptions): Promise<Check[]> {
  const { home, machine, nodeRange, sandboxes } = options;
  const git = checkGit(machine);
  const sbx = await checkSbx(sandboxes);
  const { check: models, providers } = await checkModels(home);
  const servers = await Promise.all(providers.map(checkServer));
  const inGroup = (group: CheckGroup, checks: Result[]) =>
    checks.map((check): Check => ({ group, ...check }));
  const checks = [
    ...inGroup("machine", [
      checkPlatform(machine),
      checkNode(machine, nodeRange),
      git,
      ...sbx,
    ]),
    ...inGroup("models", [
      models,
      ...servers.map(({ provider: { name }, check }) => ({
        ...check,
        provider: name,
      })),
    ]),
  ];
  if (models.status === "fail") {
    const message = "Not checked, because Models failed.";
    checks.push(...inGroup("models", [skip("Model servers", message)]));
  }

  const broken = [
    git.status === "fail" && git.name,
    sbx.some(({ status }) => status === "fail") && "sbx",
    models.status === "fail" && models.name,
  ].filter((name) => name !== false);
  if (broken.length > 0) {
    const reason = `Not checked, because ${broken.join(" and ")} failed.`;
    return [...checks, ...inGroup("sandbox", [skip("Sandbox", reason)])];
  }
  const found = await checkSandbox(options, servers);
  return [...checks, ...inGroup("sandbox", found)];
}

function checkPlatform({ platform, appleSilicon }: Machine): Result {
  const name = "Platform";
  if (platform !== "darwin") {
    return fail(name, "rho only supports macOS for now.");
  }
  if (!appleSilicon) return fail(name, "rho needs a Mac with Apple silicon.");
  return pass(name, "macOS on Apple silicon");
}

function checkNode({ node }: Machine, range: string): Result {
  const name = "Node.js";
  const wanted = range.replace(">=", "");
  if (!isOlder(node, wanted)) return pass(name, node);
  return fail(
    name,
    withHint(
      `rho needs ${wanted} or later, but this is ${node}`,
      "Install a newer one from https://nodejs.org, or with nvm.",
    ),
  );
}

function isOlder(version: string, wanted: string): boolean {
  const [a, b] = [version, wanted].map((text) =>
    text.split(".").map((part) => Number.parseInt(part, 10)),
  ) as [number[], number[]];
  const at = b.findIndex((part, i) => part !== a[i]);
  return at !== -1 && (a[at] ?? 0) < (b[at] ?? 0);
}

function checkGit({ git }: Machine): Result {
  if ("version" in git) return pass("Git", git.version);
  return fail("Git", withHint(git.error, 'Try "xcode-select --install".'));
}

/** One check if all is well, or one for each problem that `sbx` reports. */
async function checkSbx(sandboxes: Sandboxes): Promise<Result[]> {
  try {
    const { version, signedIn, problems } = await sandboxes.diagnose();
    const found = problems.map(({ status, name, message, hint }) =>
      check(`sbx: ${name}`, status, withHint(message, hint)),
    );
    if (found.some(({ status }) => status === "fail")) return found;
    const works = version ? `${version} works` : "works";
    return [
      pass("sbx", signedIn ? `${works}, and is signed in` : works),
      ...found,
    ];
  } catch (error) {
    return [fail("sbx", explain(error))];
  }
}

async function checkModels(
  home: string,
): Promise<{ check: Result; providers: Provider[] }> {
  const name = "Models";
  const { modelsFile } = storagePaths(home);
  try {
    const { models, defaultModel } = await readModelConfig(modelsFile);
    const providers = await readProviders(modelsFile);
    return {
      check: pass(
        name,
        `${models.length} in models.json. ${defaultModel ? `Pi starts with ${defaultModel}, unless a project lists its models.` : "All need an API key, so a project has to list the ones that it uses."}`,
      ),
      providers: providers.filter(({ models }) => models.length > 0),
    };
  } catch (error) {
    return { check: fail(name, explain(error)), providers: [] };
  }
}

interface Server {
  provider: Provider;
  /**
   * Whether this machine got a list of models from it, or was told that it needs
   * an API key, as it should.
   */
  answered: boolean | "needs-key";
  check: Result;
}

async function checkServer(provider: Provider): Promise<Server> {
  const name = `${title(provider)} from this Mac`;
  try {
    const offered = (await fetchModels(provider.baseUrl)).map(({ id }) => id);
    const gone = provider.models.filter((id) => !offered.includes(id));
    return {
      provider,
      answered: true,
      check:
        gone.length === 0
          ? pass(name, "Offers every model that models.json lists.")
          : fail(
              name,
              `No longer offers ${gone.join(", ")}. "rho model list" shows what it has.`,
            ),
    };
  } catch (error) {
    const message = explain(error);
    if (provider.needsKey && error instanceof NeedsKeyError) {
      return {
        provider,
        answered: "needs-key",
        check: skip(
          name,
          "It answers, but needs an API key. Only a sandbox can use the key.",
        ),
      };
    }
    return {
      provider,
      answered: false,
      check: fail(
        name,
        error instanceof UnreachableError
          ? withHint(
              message,
              "Check that the server is running, and that this Mac is on the right network, such as Tailscale.",
            )
          : message,
      ),
    };
  }
}

/** Check each server from the workspace's sandbox, if there is one. */
async function checkSandbox(
  { cwd, home, projectId, noStart, sandboxes }: DoctorOptions,
  servers: Server[],
): Promise<Result[]> {
  const name = "Sandbox";
  let sandbox: string;
  let list: string[] | undefined;
  const checks: Result[] = [];
  try {
    const { projectsDir } = storagePaths(home);
    const target = await findTarget(projectsDir, cwd, projectId);
    const found = await findSandbox(sandboxes, target);
    const services = await checkServices(home, target.project, sandboxes);
    checks.push(...services.map((c): Check => ({ ...c, group: "services" })));
    if (!found) {
      return [
        ...checks,
        skip(name, 'There is none for this folder. "rho launch" creates it.'),
      ];
    }
    checks.push(...(await checkMode(sandboxes, found.name)));
    if (noStart && !found.running) {
      const message = "It is stopped, so rho didn't look inside.";
      return [...checks, skip(name, message)];
    }
    sandbox = found.name;
    list = target.project.models;
  } catch (error) {
    if (error instanceof NoProjectError) return [skip(name, error.message)];
    return [...checks, fail(name, explain(error))];
  }
  let selection: ModelSelection | undefined;
  try {
    selection = await readSelection(storagePaths(home).modelsFile, list);
    if (selection.missing.length > 0) {
      const missing = selection.missing.join(", ");
      checks.push(
        check(
          "Project's models",
          "warn",
          `This project lists models that aren't in models.json: ${missing}.`,
        ),
      );
    }
  } catch (error) {
    checks.push(fail("Project's models", explain(error)));
  }
  // One at a time, because the first request may have to start the sandbox.
  for (const server of servers) {
    const { provider } = server;
    const check = selection?.hosts.includes(provider.host)
      ? await checkFromSandbox(sandboxes, sandbox, server)
      : await checkUnused(sandboxes, sandbox, provider);
    checks.push({ ...check, provider: provider.name });
  }
  return checks;
}

/** Check the keys and remote MCP servers that the project lists. */
async function checkServices(
  home: string,
  { keys: names = [], mcpServers = [] }: Project,
  sandboxes: Sandboxes,
): Promise<Result[]> {
  const checks: Result[] = [];
  if (names.length > 0) {
    const name = "Project's keys";
    try {
      const keys = await readServiceKeys(storagePaths(home).keysFile);
      const stored = await sandboxes.storedKeys();
      for (const item of names) {
        const key = keys.find((key) => key.name === item);
        if (!key) {
          const hint = `Add it with: rho key add ${item} --host <host>`;
          const message = `rho has no key ${item}, so a launch stops. ${hint}`;
          const service = { type: "key", name: item } as const;
          checks.push({ ...fail(name, message), service });
        } else if (!hasServiceKey(key, stored)) {
          const message = `sbx doesn't have ${item}. Store it with: rho key set ${item}`;
          const service = { type: "key", name: item } as const;
          checks.push({ ...check(name, "warn", message), service });
        }
      }
      if (checks.length === 0) {
        checks.push(pass(name, `sbx has ${names.join(", ")}.`));
      }
    } catch (error) {
      checks.push(fail(name, explain(error)));
    }
  }
  if (mcpServers.length > 0) {
    const name = "Project's MCP servers";
    try {
      const registered = await sandboxes.registeredServers();
      const found = mcpServers.flatMap((server): Result[] => {
        const service = { type: "server", name: server } as const;
        const problem = serverProblem(server, registered);
        if (problem) return [{ ...fail(name, problem.message), service }];
        const status = registered.find((r) => r.name === server)?.status;
        if (status === "ready") return [];
        const message =
          status === "needs-login"
            ? `${server} needs you to sign in, with: ${loginCommand(server)}`
            : `${server} isn't ready. "sbx mcp ls" says what it needs.`;
        return [{ ...check(name, "warn", message), service }];
      });
      const ready = pass(name, `${mcpServers.join(", ")} can be used.`);
      checks.push(...(found.length > 0 ? found : [ready]));
    } catch (error) {
      checks.push(fail(name, explain(error)));
    }
  }
  return checks;
}

/** Report a sandbox that could attach any MCP server itself. */
async function checkMode(
  sandboxes: Sandboxes,
  sandbox: string,
): Promise<Result[]> {
  const name = "MCP access";
  if (!(await sandboxes.mcpServers(sandbox)).open) return [];
  const servers = (await sandboxes.registeredServers()).map((s) => s.name);
  const why =
    "This sandbox is from an older rho, and code in it can use every MCP server that is registered with sbx";
  const fix = '"rho sandbox reset" replaces it, and deletes its sessions.';
  return [
    servers.length > 0
      ? fail(name, `${why} (${servers.join(", ")}), so a launch stops. ${fix}`)
      : check(
          name,
          "warn",
          `${why}. There are none now, so it still launches. ${fix}`,
        ),
  ];
}

/** Check a server that the project doesn't use. */
async function checkUnused(
  sandboxes: Sandboxes,
  sandbox: string,
  provider: Provider,
): Promise<Result> {
  const name = `${title(provider)} from the sandbox`;
  if (!provider.needsKey) {
    return skip(name, "Not checked, because this project doesn't list it.");
  }
  try {
    return (await sandboxes.allowsNetwork(sandbox, provider.host))
      ? check(
          name,
          "warn",
          'This project doesn\'t list its models, but the sandbox can reach it. The next "rho launch" blocks it.',
        )
      : pass(name, "Blocked, because this project doesn't list its models.");
  } catch (error) {
    return fail(name, explain(error));
  }
}

/** Resolves to the workspace's sandbox, if it exists. */
async function findSandbox(
  sandboxes: Sandboxes,
  { project, folder }: Target,
): Promise<SandboxInfo | undefined> {
  const name = sandboxName(project.id, folder);
  const existing = (await sandboxes.list()).find((s) => s.name === name);
  if (existing) assertMounts(existing, folder);
  return existing;
}

async function checkFromSandbox(
  sandboxes: Sandboxes,
  sandbox: string,
  { provider, answered }: Server,
): Promise<Result> {
  const name = `${title(provider)} from the sandbox`;
  if (!answered) {
    return skip(name, "Not checked, because the check from this Mac failed.");
  }
  try {
    // Asking first avoids starting the sandbox for a request that can't work.
    if (!(await sandboxes.allowsNetwork(sandbox, provider.host))) {
      return check(
        name,
        "warn",
        'The sandbox isn\'t allowed to reach it yet. "rho launch" allows it.',
      );
    }
    const url = modelsUrl(provider.baseUrl);
    const { placeholder } = provider;
    const status = await sandboxes.httpStatus(sandbox, url, placeholder);
    if (status !== undefined && status >= 200 && status < 300) {
      return pass(
        name,
        placeholder && answered !== "needs-key"
          ? "The server answers. It lists its models without an API key too, so this doesn't show whether the key works."
          : "The server answers.",
      );
    }
    const command = keyCommand(provider);
    if (command && (status === 401 || status === 403)) {
      return {
        ...fail(
          name,
          withHint(
            `The server refused with status ${status}, so its API key is probably missing or wrong. Store it with: ${command}`,
            plainHttpNote(provider) ?? "",
          ),
        ),
        problem: "key",
      };
    }
    // An error status can also come from sbx's proxy, such as 502 if the proxy
    // can't reach the server.
    return fail(
      name,
      withHint(
        status === undefined
          ? "The sandbox got no answer"
          : `The sandbox got status ${status}`,
        "This Mac can reach the server, so the problem is probably between the sandbox and the server. A VPN or firewall that blocks sbx is one possible cause.",
      ),
    );
  } catch (error) {
    return fail(name, explain(error));
  }
}

/** Names a server without its URL, which could hold credentials. */
function title({ name, host }: Provider): string {
  return `${name} (${host})`;
}

/** Problems with the setup become a failed check. Bugs in rho don't. */
function explain(error: unknown): string {
  if (error instanceof UserError || errorCode(error)) {
    return (error as Error).message;
  }
  throw error;
}

/** Other tools don't always end a message with a full stop. */
function withHint(message: string, hint: string): string {
  return [message.replace(/\.$/, ""), hint].filter(Boolean).join(". ");
}

function check(
  name: string,
  status: Result["status"],
  message: string,
): Result {
  // Errors from other tools can have several lines.
  return { name, status, message: message.replace(/\s+/g, " ").trim() };
}

const pass = (name: string, message: string) => check(name, "pass", message);
const fail = (name: string, message: string) => check(name, "fail", message);
const skip = (name: string, message: string) => check(name, "skip", message);
