import { join } from "node:path";
import { UserError } from "./errors.ts";
import { listFolder } from "./files.ts";
import { readModelConfig } from "./models.ts";
import { sandboxName } from "./names.ts";
import { storagePaths } from "./paths.ts";
import {
  createResourceFolders,
  findProject,
  listProjects,
  type Project,
} from "./project.ts";
import { assertNoDependencies, RESOURCE_TYPES } from "./resources.ts";
import { type Copy, PI_FOLDER, type Sandboxes } from "./sandbox.ts";
import { assertSafeToMount, findWorkspace, gitCommonDir } from "./workspace.ts";

export interface LaunchOptions {
  cwd: string;
  home: string;
  piArgs: string[];
  /** Launch this project in its own folder, instead of the one for `cwd`. */
  projectId?: string | undefined;
  sandboxes: Sandboxes;
  /** Called with progress and warnings for the user. */
  notify: (message: string) => void;
}

/** Run Pi in a project's sandbox. Resolves to Pi's exit code. */
export async function launch(options: LaunchOptions): Promise<number> {
  const { sandboxes, notify } = options;
  const { modelsFile, projectsDir } = storagePaths(options.home);
  const { project, folder, linkedWorktree } = options.projectId
    ? await targetById(projectsDir, options.projectId)
    : await targetForFolder(projectsDir, options.cwd);
  await assertSafeToMount(folder, options.home);
  const models = await readModelConfig(modelsFile);
  const extensions = join(project.dir, "extensions");
  for (const extension of await listFolder(extensions)) {
    await assertNoDependencies(join(extensions, extension));
  }

  const name = await ensureSandbox(sandboxes, project, folder, notify);
  if (linkedWorktree) {
    notify("This is a linked Git worktree, so Git won't work in the sandbox.");
  }

  // These steps are safe to repeat, so a half-finished setup repairs itself.
  const { copies, shared } = await resourceCopies(project.dir);
  await sandboxes.replace(name, [
    { from: modelsFile, to: `${PI_FOLDER}/models.json` },
    ...copies,
  ]);
  await sandboxes.mergeSettings(name, {
    settings: project.settings,
    packages: project.packages.map(({ source }) => source),
    files: shared,
  });
  for (const host of models.hosts) await sandboxes.allowNetwork(name, host);

  // The image makes Anthropic look available, so always name the model.
  return sandboxes.runPi(name, [
    "--model",
    models.defaultModel,
    ...options.piArgs,
  ]);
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

interface Target {
  project: Project;
  /** The workspace to mount. */
  folder: string;
  linkedWorktree: boolean;
}

async function targetForFolder(
  projectsDir: string,
  cwd: string,
): Promise<Target> {
  const workspace = await findWorkspace(cwd);
  const project = await findProject(projectsDir, workspace);
  if (!project) {
    throw new UserError(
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
  const project = (await listProjects(projectsDir)).find((p) => p.id === id);
  if (!project) {
    throw new UserError(
      `There is no project "${id}". Run "rho project list" to see them.`,
    );
  }
  const { folder } = project;
  if (!project.folderExists) {
    throw new UserError(
      `${folder} no longer exists. If you moved it, change "folder" in ${join(projectsDir, id, "project.json")}.`,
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
 * Resolves to its name. Check that the folder is safe to mount first.
 */
export async function ensureSandbox(
  sandboxes: Sandboxes,
  project: Project,
  folder: string,
  notify: (message: string) => void,
): Promise<string> {
  const name = sandboxName(project.id, folder);
  const existing = (await sandboxes.list()).find((s) => s.name === name);
  if (!existing) {
    notify(`Creating a sandbox for ${folder}`);
    await sandboxes.create(name, folder);
  } else if (existing.mounts.length !== 1 || existing.mounts[0] !== folder) {
    throw new UserError(
      `Sandbox ${name} should only have ${folder} mounted, but it has: ${existing.mounts.join(", ") || "nothing"}. Delete it with "sbx rm ${name}" and try again.`,
    );
  }
  return name;
}
