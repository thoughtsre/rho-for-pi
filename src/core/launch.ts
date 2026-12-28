import { join } from "node:path";
import { UserError } from "./errors.ts";
import { listFolder } from "./files.ts";
import { type ModelConfig, readModelConfig } from "./models.ts";
import { sandboxName } from "./names.ts";
import { storagePaths } from "./paths.ts";
import {
  createResourceFolders,
  findProject,
  getProject,
  listResources,
  type Project,
} from "./project.ts";
import { assertNoDependencies, RESOURCE_TYPES } from "./resources.ts";
import {
  type Copy,
  PI_FOLDER,
  type Sandboxes,
  type SandboxInfo,
} from "./sandbox.ts";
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
  /** Use this model, as `provider/id`, if models.json has it. */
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
  const models = await checkTarget(target, options.home);
  const name = options.prepared
    ? await findPrepared(target, options.sandboxes)
    : await prepareSandbox(target, models, options);
  const { model = models.defaultModel } = options;
  const known = models.models.includes(model);
  if (!known) {
    options.notify(
      `${model} isn't in models.json, so Pi will use ${models.defaultModel}.`,
    );
  }
  // The image makes Anthropic look available, so always name the model.
  return options.sandboxes.runPi(name, [
    "--model",
    known ? model : models.defaultModel,
    ...options.piArgs,
  ]);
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
      model: string;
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
  const models = await checkTarget(target, home);
  const { project, folder } = target;
  report({
    type: "plan",
    project: project.id,
    folder,
    resources: (await listResources(project.dir)).length,
    packages: project.packages.length,
    settings: Object.keys(project.settings).length,
    hosts: models.hosts,
    model: models.defaultModel,
  });
  report({ type: "done", step: "folder" });
  const sandbox = await prepareSandbox(target, models, options);
  report({ type: "ready", sandbox });
}

/** Find a sandbox that is set up already, and check what it can see. */
async function findPrepared(
  { project, folder }: Target,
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
  return name;
}

/** Check everything that could stop a launch, before touching a sandbox. */
export async function checkTarget(
  { project, folder }: Target,
  home: string,
): Promise<ModelConfig> {
  await assertSafeToMount(folder, home);
  const models = await readModelConfig(storagePaths(home).modelsFile);
  const extensions = join(project.dir, "extensions");
  for (const extension of await listFolder(extensions)) {
    await assertNoDependencies(join(extensions, extension));
  }
  return models;
}

/**
 * Create the sandbox if needed, and give it the project's resources, settings
 * and network rules. Resolves to its name. Call `checkTarget` first.
 */
export async function prepareSandbox(
  { project, folder, linkedWorktree }: Target,
  models: ModelConfig,
  {
    home,
    sandboxes,
    notify,
    report,
  }: Pick<LaunchOptions, "home" | "sandboxes" | "notify"> & {
    report?: (event: LaunchEvent) => void;
  },
): Promise<string> {
  report?.({ type: "started", step: "sandbox" });
  const { name, was } = await ensureSandbox(sandboxes, project, folder, notify);
  // Copying would start it too, but this shows how long starting takes.
  if (was === "stopped") await sandboxes.start(name);
  report?.({ type: "done", step: "sandbox", was });
  if (linkedWorktree) {
    notify("This is a linked Git worktree, so Git won't work in the sandbox.");
  }

  // These steps are safe to repeat, so a half-finished setup repairs itself.
  report?.({ type: "started", step: "copy" });
  const { copies, shared } = await resourceCopies(project.dir);
  await sandboxes.replace(name, [
    { from: storagePaths(home).modelsFile, to: `${PI_FOLDER}/models.json` },
    ...copies,
  ]);
  await sandboxes.mergeSettings(name, {
    settings: project.settings,
    packages: project.packages.map(({ source }) => source),
    files: shared,
  });
  report?.({ type: "done", step: "copy" });
  report?.({ type: "started", step: "network" });
  for (const host of models.hosts) await sandboxes.allowNetwork(name, host);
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
  for (const { folder, sharedWithPi } of RESOURCE_TYPES) {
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
