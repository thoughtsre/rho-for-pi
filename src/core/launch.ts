import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UserError } from "./errors.ts";
import { listFolder } from "./files.ts";
import { writeJson } from "./json.ts";
import {
  type LocalServer,
  neededVariables,
  readLocalServers,
} from "./local-servers.ts";
import { type ModelSelection, readSelection } from "./models.ts";
import { sandboxName } from "./names.ts";
import { storagePaths } from "./paths.ts";
import {
  createResourceFolders,
  findProject,
  getProject,
  listResources,
  type Project,
} from "./project.ts";
import {
  assertClosed,
  assertUsableServers,
  loginCommand,
  syncServers,
} from "./remote-servers.ts";
import { assertNoDependencies, RESOURCE_TYPES } from "./resources.ts";
import {
  type Copy,
  PI_FOLDER,
  type RegisteredServer,
  type Sandboxes,
  type SandboxInfo,
} from "./sandbox.ts";
import {
  type ServiceKey,
  selectServiceKeys,
  variablesOf,
} from "./service-keys.ts";
import { assertSafeToMount, findWorkspace, gitCommonDir } from "./workspace.ts";

/** The current folder doesn't belong to a project. */
export class NoProjectError extends UserError {
  constructor(message: string) {
    super(message, "no-project");
  }
}

export interface LaunchOptions {
  cwd: string;
  home: string;
  piArgs: string[];
  /** Launch this project in its own folder, instead of the one for `cwd`. */
  projectId?: string | undefined;
  /** Use this model, as `provider/id`, if the project may use it. */
  model?: string | undefined;
  /** Skip the setup, because `prepareLaunch` has just done it. */
  prepared?: boolean | undefined;
  sandboxes: Sandboxes;
  /** Called with progress and warnings for the user. */
  notify: (message: string) => void;
}

/** Run Pi in a project's sandbox. Resolves to Pi's exit code. */
export async function launch(options: LaunchOptions): Promise<number> {
  const { projectsDir } = storagePaths(options.home);
  const target = await findTarget(projectsDir, options.cwd, options.projectId);
  const allowed = await checkTarget(target, options.home, options.sandboxes);
  const { models, keys } = allowed;
  const name = options.prepared
    ? await findPrepared(target, allowed, options.sandboxes)
    : await prepareSandbox(target, allowed, options);
  const { model = models.defaultModel } = options;
  const known = models.models.includes(model);
  if (!known) {
    options.notify(
      `This project can't use ${model} any more, so Pi will use ${models.defaultModel}.`,
    );
  }
  // The image makes Anthropic look available, so always name the model.
  return options.sandboxes.runPi(
    name,
    ["--model", known ? model : models.defaultModel, ...options.piArgs],
    variablesOf(keys, target.project.env),
  );
}

/** The steps of a launch before Pi runs, in order. */
export type LaunchStep = "folder" | "sandbox" | "copy" | "network";

/** How far a launch is. */
export type LaunchEvent =
  | {
      type: "plan";
      project: string;
      /** The only folder that Pi will see. */
      folder: string;
      resources: number;
      packages: number;
      settings: number;
      /** The `host:port` of each model server. */
      hosts: string[];
      /** The other servers that need an API key, which stay blocked. */
      blocked: string[];
      model: string;
      /** The names of the API keys for other services, if there are any. */
      keys?: string[];
      /** The names of the plain variables, if there are any. */
      env?: string[];
      /** The names of the remote MCP servers, if there are any. */
      mcpServers?: string[];
    }
  | { type: "started"; step: LaunchStep }
  | {
      type: "done";
      step: LaunchStep;
      /** For the sandbox: what it was before this launch. */
      was?: "missing" | "stopped" | "running";
    }
  | { type: "ready"; sandbox: string };

/** Do everything that a launch does before it runs Pi, and report each step. */
export async function prepareLaunch(
  options: Pick<
    LaunchOptions,
    "cwd" | "home" | "projectId" | "sandboxes" | "notify"
  > & { report: (event: LaunchEvent) => void },
): Promise<void> {
  const { home, cwd, projectId, report } = options;
  report({ type: "started", step: "folder" });
  const { projectsDir } = storagePaths(home);
  const target = await findTarget(projectsDir, cwd, projectId);
  const allowed = await checkTarget(target, home, options.sandboxes);
  const { models } = allowed;
  const { project, folder } = target;
  report({
    type: "plan",
    project: project.id,
    folder,
    resources: (await listResources(project.dir)).length,
    packages: project.packages.length,
    settings: Object.keys(project.settings).length,
    hosts: models.hosts,
    blocked: models.blocked,
    model: models.defaultModel,
    ...(project.keys && { keys: project.keys }),
    ...(project.env && { env: Object.keys(project.env) }),
    ...(project.mcpServers && { mcpServers: project.mcpServers }),
  });
  report({ type: "done", step: "folder" });
  const sandbox = await prepareSandbox(target, allowed, options);
  report({ type: "ready", sandbox });
}

/** Find a sandbox that is set up already, and check what it can see and reach. */
async function findPrepared(
  { project, folder }: Target,
  { models, servers, registered }: Allowed,
  sandboxes: Sandboxes,
): Promise<string> {
  const name = sandboxName(project.id, folder);
  const existing = (await sandboxes.list()).find((s) => s.name === name);
  if (!existing) {
    throw new UserError(
      `${folder} has no sandbox any more. Launch it again.`,
      "no-sandbox",
    );
  }
  assertMounts(existing, folder);
  await assertClosed(sandboxes, name, registered);
  // Another program ran the setup, or didn't, so don't rely on its blocks.
  for (const host of models.blocked) await sandboxes.blockNetwork(name, host);
  await syncServers(sandboxes, name, servers);
  return name;
}

/** What a project may use from outside the sandbox. */
export interface Allowed {
  models: ModelSelection;
  /** Its API keys for other services. */
  keys: ServiceKey[];
  /** The MCP servers that Pi starts in the sandbox, by name. */
  localServers: Record<string, LocalServer>;
  /** The names of its remote MCP servers. */
  servers: string[];
  /** All that `sbx` has, whether or not the project may use them. */
  registered: RegisteredServer[];
}

/** Check everything that could stop a launch, before touching a sandbox. */
export async function checkTarget(
  { project, folder }: Target,
  home: string,
  sandboxes: Sandboxes,
): Promise<Allowed> {
  await assertSafeToMount(folder, home);
  const { modelsFile, keysFile } = storagePaths(home);
  const models = await readSelection(modelsFile, project.models);
  const keys = await selectServiceKeys(keysFile, project.keys);
  const extensions = join(project.dir, "extensions");
  for (const extension of await listFolder(extensions)) {
    await assertNoDependencies(join(extensions, extension));
  }
  const localServers = await readLocalServers(project.dir);
  const registered = await sandboxes.registeredServers();
  const servers = project.mcpServers ?? [];
  assertUsableServers(servers, registered);
  return { models, keys, localServers, servers, registered };
}

/**
 * Create the sandbox if needed, and give it the project's resources, settings
 * and network rules. Resolves to its name. Call `checkTarget` first.
 */
export async function prepareSandbox(
  { project, folder, linkedWorktree }: Target,
  { models, keys, localServers, servers, registered }: Allowed,
  {
    sandboxes,
    notify,
    report,
  }: Pick<LaunchOptions, "sandboxes" | "notify"> & {
    report?: (event: LaunchEvent) => void;
  },
): Promise<string> {
  report?.({ type: "started", step: "sandbox" });
  const { name, was } = await ensureSandbox(sandboxes, project, folder, notify);
  await assertClosed(sandboxes, name, registered);
  // Copying would start it too, but this shows how long starting takes.
  if (was === "stopped") await sandboxes.start(name);
  report?.({ type: "done", step: "sandbox", was });
  if (linkedWorktree) {
    notify("This is a linked Git worktree, so Git won't work in the sandbox.");
  }
  if (models.missing.length > 0) {
    notify(
      `This project lists models that aren't in models.json: ${models.missing.join(", ")}`,
    );
  }

  const variables = variablesOf(keys, project.env);
  for (const [server, entry] of Object.entries(localServers)) {
    const unset = neededVariables(entry).filter(
      (variable) => !Object.hasOwn(variables, variable),
    );
    if (unset.length === 0) continue;
    notify(
      `The MCP server ${server} won't start, because this project has no key or variable ${unset.join(" or ")}. A profile can list it with --keys or --env.`,
    );
  }

  for (const { name: server, status } of registered) {
    if (!servers.includes(server)) continue;
    if (status === "needs-login") {
      notify(
        `The MCP server ${server} needs you to sign in, with "${loginCommand(server)}". Until then, Pi can't use it.`,
      );
    } else if (status === "needs-key") {
      notify(
        `The MCP server ${server} needs a key, which sbx doesn't have. "sbx mcp ls" shows how to store it.`,
      );
    }
  }

  // These steps are safe to repeat, so a half-finished setup repairs itself.
  report?.({ type: "started", step: "copy" });
  const { copies, shared } = await resourceCopies(project.dir);
  const temporary = await mkdtemp(join(tmpdir(), "rho-launch-"));
  try {
    // Only the project's models, so Pi doesn't offer any that it can't reach.
    const from = join(temporary, "models.json");
    await writeJson(from, models.data, 0o600);
    await sandboxes.replace(name, [
      { from, to: `${PI_FOLDER}/models.json` },
      ...copies,
    ]);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  await sandboxes.mergeSettings(name, {
    settings: project.settings,
    packages: project.packages.map(({ source }) => source),
    files: shared,
    mcpServers: localServers,
  });
  report?.({ type: "done", step: "copy" });
  report?.({ type: "started", step: "network" });
  const { blocked } = models;
  for (const host of keys.flatMap((key) => key.hosts)) {
    // The proxy adds a key only to HTTPS requests.
    const address = `${host}:443`;
    if (blocked.includes(address)) continue;
    await sandboxes.allowNetwork(name, address);
  }
  // A stored key works in every sandbox, so Pi must not start without these.
  // They come after the hosts of other keys, because one could have a wildcard.
  for (const host of blocked) await sandboxes.blockNetwork(name, host);
  for (const host of models.hosts) await sandboxes.allowNetwork(name, host);
  await syncServers(sandboxes, name, servers);
  report?.({ type: "done", step: "network" });
  return name;
}

/** What to copy from a project's folder to Pi's folder in the sandbox. */
async function resourceCopies(
  dir: string,
): Promise<{ copies: Copy[]; shared: string[] }> {
  await createResourceFolders(dir);
  const copies: Copy[] = [];
  const shared: string[] = [];
  for (const { folder, sharedWithPi, merged } of RESOURCE_TYPES) {
    if (merged) continue;
    const from = join(dir, folder);
    if (!sharedWithPi) {
      copies.push({ from, to: `${PI_FOLDER}/${folder}` });
      continue;
    }
    for (const name of await listFolder(from)) {
      copies.push({
        from: join(from, name),
        to: `${PI_FOLDER}/${folder}/${name}`,
      });
      shared.push(`${folder}/${name}`);
    }
  }
  return { copies, shared };
}

export interface Target {
  project: Project;
  /** The workspace to mount. */
  folder: string;
  linkedWorktree: boolean;
}

/** The project and workspace for `cwd`, or for a project ID if one is given. */
export function findTarget(
  projectsDir: string,
  cwd: string,
  projectId?: string,
): Promise<Target> {
  return projectId
    ? targetById(projectsDir, projectId)
    : targetForFolder(projectsDir, cwd);
}

async function targetForFolder(
  projectsDir: string,
  cwd: string,
): Promise<Target> {
  const workspace = await findWorkspace(cwd);
  const project = await findProject(projectsDir, workspace);
  if (!project) {
    throw new NoProjectError(
      `${workspace.folder} isn't a rho project. Run "rho init" to make it one, or "rho launch --interactive" to choose another.`,
    );
  }
  return {
    project,
    // Outside Git, the current folder may be a subfolder of the project.
    folder: workspace.gitCommonDir ? workspace.folder : project.folder,
    linkedWorktree: workspace.linkedWorktree,
  };
}

async function targetById(projectsDir: string, id: string): Promise<Target> {
  const project = await getProject(projectsDir, id);
  const { folder } = project;
  if (!project.folderExists) {
    throw new UserError(
      `${folder} no longer exists. If you moved it, run "rho project move ${id} <folder>".`,
      "folder-missing",
    );
  }
  if ((await gitCommonDir(folder)) === folder) {
    throw new UserError(
      `${folder} is a bare repo, so there are no files to work on. Run "rho launch" in one of its worktrees instead.`,
    );
  }
  return { project, folder, linkedWorktree: false };
}

/**
 * Create the sandbox for one workspace folder, or check the existing one.
 * Resolves to its name, and what it was before. Check that the folder is safe to
 * mount first.
 */
export async function ensureSandbox(
  sandboxes: Sandboxes,
  project: Project,
  folder: string,
  notify: (message: string) => void,
): Promise<{ name: string; was: "missing" | "stopped" | "running" }> {
  const name = sandboxName(project.id, folder);
  const existing = (await sandboxes.list()).find((s) => s.name === name);
  if (existing) {
    assertMounts(existing, folder);
    return { name, was: existing.running ? "running" : "stopped" };
  }
  notify(`Creating a sandbox for ${folder}`);
  await sandboxes.create(name, folder);
  return { name, was: "missing" };
}

/** Refuse a sandbox that can see anything but the workspace. */
export function assertMounts(
  { name, mounts }: SandboxInfo,
  folder: string,
): void {
  if (mounts.length === 1 && mounts[0] === folder) return;
  throw new UserError(
    `Sandbox ${name} should only have ${folder} mounted, but it has: ${mounts.join(", ") || "nothing"}. Run "rho sandbox reset" in ${folder} to replace it.`,
    "wrong-mounts",
  );
}
