import { UserError } from "./errors.ts";
import { entryKind } from "./files.ts";
import {
  checkTarget,
  findTarget,
  type LaunchOptions,
  prepareSandbox,
  type Target,
} from "./launch.ts";
import { bullets } from "./library.ts";
import { sandboxName, WIZARD_SANDBOX } from "./names.ts";
import { storagePaths } from "./paths.ts";
import type { Approve, PlannedSandbox } from "./plan.ts";
import { getProject, listProjects } from "./project.ts";
import type { SandboxInfo } from "./sandbox.ts";
import { stripControl } from "./sessions.ts";

/** A sandbox that rho made for one of its projects. */
export interface ProjectSandbox {
  name: string;
  projectId: string;
  workspace: string;
  /** False if the workspace was moved or deleted. */
  workspaceExists: boolean;
  running: boolean;
  lastUsed?: string | undefined;
}

type Place = Pick<Target, "project" | "folder">;

type Options = Omit<LaunchOptions, "piArgs" | "projectId"> & {
  /** Act on the sandbox with this name, instead of the one for `cwd`. */
  name?: string | undefined;
  confirm: (question: string) => Promise<boolean>;
  approve?: Approve | undefined;
};

/** Every project's sandboxes. Leaves out those that rho didn't make. */
export async function listSandboxes({
  home,
  sandboxes,
}: Pick<Options, "home" | "sandboxes">): Promise<ProjectSandbox[]> {
  const projects = await listProjects(storagePaths(home).projectsDir);
  const found: ProjectSandbox[] = [];
  for (const { name, mounts, running, lastUsed } of await sandboxes.list()) {
    for (const { id } of projects) {
      // The name has a hash of the workspace, so a prefix alone proves nothing.
      const workspace = mounts.find((mount) => sandboxName(id, mount) === name);
      if (workspace === undefined) continue;
      const workspaceExists = await exists(workspace);
      found.push({
        ...{ name, projectId: id, workspace, workspaceExists, running },
        ...(lastUsed && { lastUsed }),
      });
    }
  }
  return found;
}

/**
 * Block a server that needs an API key in every sandbox that rho made, because
 * a key that `sbx` stores works in all of them at once. Leaves out projects that
 * list one of its `models`. Throws if any block fails.
 */
export async function blockKeyServer(
  options: Pick<Options, "home" | "sandboxes">,
  host: string,
  models: string[],
): Promise<void> {
  const { home, sandboxes } = options;
  const projects = await listProjects(storagePaths(home).projectsDir);
  const allowed = projects
    .filter((project) => project.models?.some((name) => models.includes(name)))
    .map(({ id }) => id);
  const names = (await listSandboxes(options))
    .filter(({ projectId }) => !allowed.includes(projectId))
    .map(({ name }) => name);
  if ((await sandboxes.list()).some(({ name }) => name === WIZARD_SANDBOX)) {
    names.push(WIZARD_SANDBOX);
  }
  for (const name of names) await sandboxes.blockNetwork(name, host);
}

/** Find out which sandboxes have a terminal attached. */
export function withUse<T extends { name: string; running: boolean }>(
  found: T[],
  sandboxes: Options["sandboxes"],
): Promise<(T & { inUse: boolean })[]> {
  return Promise.all(
    found.map(async (item) => ({
      ...item,
      inUse: item.running && (await sandboxes.inUse(item.name)),
    })),
  );
}

/** What a plan says about sandboxes that it deletes. */
export async function planSandboxes(
  found: ProjectSandbox[],
  sandboxes: Options["sandboxes"],
): Promise<PlannedSandbox[]> {
  return (await withUse(found, sandboxes)).map(
    ({ name, workspace, workspaceExists, running, inUse }) => ({
      name,
      workspace,
      workspaceExists,
      running,
      inUse,
    }),
  );
}

/** Delete the current workspace's sandbox, or the one with the given name. */
export async function removeSandbox(options: Options): Promise<void> {
  const { target, sandbox } = await findSandbox(options);
  if (!(await confirmDelete("deleteSandboxes", sandbox, target, options))) {
    return;
  }
  await options.sandboxes.remove(sandbox.name);
  options.notify(`Deleted the sandbox for ${target.folder}`);
}

/** Delete the same sandbox as `removeSandbox`, and set up a new one. */
export async function resetSandbox(options: Options): Promise<void> {
  const { home, sandboxes, notify } = options;
  const { target: old, sandbox } = await findSandbox(options);
  // Find any problem before deleting the sandbox, not after.
  if (!(await exists(old.folder))) {
    throw new UserError(
      `${old.folder} no longer exists, so there is nothing to make a new sandbox for.`,
      "folder-missing",
    );
  }
  // Something else can be at that path since the old sandbox was made.
  const { projectsDir } = storagePaths(home);
  const target = await findTarget(projectsDir, old.folder);
  if (target.folder !== old.folder || target.project.id !== old.project.id) {
    throw new UserError(
      `${old.folder} is no longer a workspace of project ${old.project.id}.`,
    );
  }
  const allowed = await checkTarget(target, home, sandboxes);
  if (!(await confirmDelete("resetSandbox", sandbox, target, options))) return;
  await sandboxes.remove(sandbox.name);
  try {
    await prepareSandbox(target, allowed, { sandboxes, notify });
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    throw new UserError(
      `The old sandbox is deleted, but the new one isn't ready. "rho launch" will try again. ${error.message}`,
      "sandbox-not-ready",
    );
  }
  notify("The new sandbox is ready.");
}

/** Delete the sandboxes whose workspace no longer exists. */
export async function pruneSandboxes(
  options: Omit<Options, "cwd">,
): Promise<void> {
  const { sandboxes, confirm, notify } = options;
  const unused = (await listSandboxes(options)).filter(
    ({ workspaceExists }) => !workspaceExists,
  );
  if (unused.length === 0) {
    await options.approve?.({ kind: "deleteSandboxes", sandboxes: [] });
    notify(
      "Every sandbox's workspace still exists, so there is none to delete.",
    );
    return;
  }
  const folders = bullets(unused.map(({ workspace }) => workspace));
  const question = `These workspaces no longer exist:\n${folders}\nDelete their sandboxes, with their sessions and anything installed in them?`;
  if (!(await confirm(question))) {
    notify("Nothing changed.");
    return;
  }
  await options.approve?.({
    kind: "deleteSandboxes",
    sandboxes: await planSandboxes(unused, sandboxes),
  });
  for (const { name, workspace } of unused) {
    await sandboxes.remove(name);
    notify(`Deleted the sandbox for ${workspace}`);
  }
}

/**
 * The sandbox with the given name, or the current workspace's. Its mounts can
 * be wrong, because deleting it is how the user fixes that.
 */
async function findSandbox(
  options: Options,
): Promise<{ target: Place; sandbox: SandboxInfo }> {
  const { cwd, home, sandboxes } = options;
  const { projectsDir } = storagePaths(home);
  if (options.name !== undefined) {
    const found = (await listSandboxes(options)).find(
      ({ name }) => name === options.name,
    );
    if (!found) {
      throw new UserError(
        `None of rho's projects has a sandbox "${options.name}". Run "rho sandbox list" to see them.`,
        "no-sandbox",
      );
    }
    const { name, projectId, workspace, running } = found;
    const project = await getProject(projectsDir, projectId);
    return {
      target: { project, folder: workspace },
      sandbox: { name, mounts: [workspace], running },
    };
  }
  const target = await findTarget(projectsDir, cwd);
  const name = sandboxName(target.project.id, target.folder);
  const sandbox = (await sandboxes.list()).find((s) => s.name === name);
  if (!sandbox) {
    throw new UserError(
      `${target.folder} has no sandbox. "rho launch" creates one.`,
      "no-sandbox",
    );
  }
  return { target, sandbox };
}

async function confirmDelete(
  kind: "resetSandbox" | "deleteSandboxes",
  { name, running }: SandboxInfo,
  { folder }: Place,
  { sandboxes, confirm, approve, notify }: Options,
): Promise<boolean> {
  const inUse = running && (await sandboxes.inUse(name));
  const warning = inUse ? "It is in use now, and Pi will be stopped.\n" : "";
  const question = `This deletes the sandbox for ${stripControl(folder)}, with its sessions and anything installed in it.\n${warning}Continue?`;
  const agreed = await confirm(question);
  if (!agreed) {
    notify("Nothing changed.");
    return false;
  }
  const workspaceExists = await exists(folder);
  await approve?.({
    kind,
    sandboxes: [{ name, workspace: folder, workspaceExists, running, inUse }],
  });
  return true;
}

/** Whether a workspace is still there. */
export async function exists(folder: string): Promise<boolean> {
  try {
    return (await entryKind(folder)) !== undefined;
  } catch {
    // It can't be read, such as for lack of permission. It may well be there.
    return true;
  }
}
