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
import { sandboxName } from "./names.ts";
import { storagePaths } from "./paths.ts";
import { listProjects } from "./project.ts";
import type { SandboxInfo } from "./sandbox.ts";

/** A sandbox that rho made for one of its projects. */
export interface ProjectSandbox {
  name: string;
  projectId: string;
  workspace: string;
  /** False if the workspace was moved or deleted. */
  workspaceExists: boolean;
  running: boolean;
}

type Options = Omit<LaunchOptions, "piArgs" | "projectId"> & {
  confirm: (question: string) => Promise<boolean>;
};

/** Every project's sandboxes. Leaves out those that rho didn't make. */
export async function listSandboxes({
  home,
  sandboxes,
}: Pick<Options, "home" | "sandboxes">): Promise<ProjectSandbox[]> {
  const projects = await listProjects(storagePaths(home).projectsDir);
  const found: ProjectSandbox[] = [];
  for (const { name, mounts, running } of await sandboxes.list()) {
    for (const { id } of projects) {
      // The name has a hash of the workspace, so a prefix alone proves nothing.
      const workspace = mounts.find((mount) => sandboxName(id, mount) === name);
      if (workspace === undefined) continue;
      const workspaceExists = await exists(workspace);
      found.push({ name, projectId: id, workspace, workspaceExists, running });
    }
  }
  return found;
}

/** Delete the current workspace's sandbox. */
export async function removeSandbox(options: Options): Promise<void> {
  const { target, sandbox } = await findSandbox(options);
  if (!(await confirmDelete(sandbox, target, options))) return;
  await options.sandboxes.remove(sandbox.name);
  options.notify(`Deleted the sandbox for ${target.folder}`);
}

/** Delete the current workspace's sandbox, and set up a new one. */
export async function resetSandbox(options: Options): Promise<void> {
  const { home, sandboxes, notify } = options;
  const { target, sandbox } = await findSandbox(options);
  // Find any problem before deleting the sandbox, not after.
  const models = await checkTarget(target, home);
  if (!(await confirmDelete(sandbox, target, options))) return;
  await sandboxes.remove(sandbox.name);
  try {
    await prepareSandbox(target, models, { home, sandboxes, notify });
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    throw new UserError(
      `The old sandbox is deleted, but the new one isn't ready. "rho launch" will try again. ${error.message}`,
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
  for (const { name, workspace } of unused) {
    await sandboxes.remove(name);
    notify(`Deleted the sandbox for ${workspace}`);
  }
}

/**
 * The current workspace's sandbox. Its mounts can be wrong, because deleting it
 * is how the user fixes that.
 */
async function findSandbox({
  cwd,
  home,
  sandboxes,
}: Options): Promise<{ target: Target; sandbox: SandboxInfo }> {
  const target = await findTarget(storagePaths(home).projectsDir, cwd);
  const name = sandboxName(target.project.id, target.folder);
  const sandbox = (await sandboxes.list()).find((s) => s.name === name);
  if (!sandbox) {
    throw new UserError(
      `${target.folder} has no sandbox. "rho launch" creates one.`,
    );
  }
  return { target, sandbox };
}

async function confirmDelete(
  { name, running }: SandboxInfo,
  { folder }: Target,
  { sandboxes, confirm, notify }: Options,
): Promise<boolean> {
  const inUse = running && (await sandboxes.inUse(name));
  const warning = inUse ? "It is in use now, and Pi will be stopped.\n" : "";
  const question = `This deletes the sandbox for ${folder}, with its sessions and anything installed in it.\n${warning}Continue?`;
  const agreed = await confirm(question);
  if (!agreed) notify("Nothing changed.");
  return agreed;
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
