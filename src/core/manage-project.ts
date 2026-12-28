import { rm } from "node:fs/promises";
import { UserError } from "./errors.ts";
import type { LaunchOptions } from "./launch.ts";
import { bullets } from "./library.ts";
import {
  exists,
  listSandboxes,
  type ProjectSandbox,
} from "./manage-sandboxes.ts";
import { storagePaths } from "./paths.ts";
import {
  findProject,
  getProject,
  listResources,
  type Project,
} from "./project.ts";
import { stripControl } from "./sessions.ts";
import { findWorkspace, gitCommonDir, linkedWorktrees } from "./workspace.ts";

/** Without a project ID, these act on the project for `cwd`. */
type Options = Pick<LaunchOptions, "cwd" | "home" | "sandboxes" | "projectId">;

export interface ProjectWorkspace {
  /** Can come from the sandbox, so clean it before printing. */
  folder: string;
  /** False if the folder was moved or deleted. */
  folderExists: boolean;
  sandbox?: Pick<ProjectSandbox, "name" | "running">;
}

export interface ProjectDetails {
  project: Project;
  /** Such as `skills/commit`. */
  resources: string[];
  /** The project's folder, its Git worktrees, and any other with a sandbox. */
  workspaces: ProjectWorkspace[];
}

export async function showProject(options: Options): Promise<ProjectDetails> {
  const project = await selectProject(options);
  const { folder } = project;
  const sandboxes = await projectSandboxes(project, options);
  // A bare repo has no files of its own to work on.
  const isBare = (await gitCommonDir(folder)) === folder;
  const folders = new Set([
    ...(isBare ? [] : [folder]),
    ...(await linkedWorktrees(folder)),
    ...sandboxes.map(({ workspace }) => workspace),
  ]);
  const workspaces: ProjectWorkspace[] = [];
  for (const folder of folders) {
    const sandbox = sandboxes.find(({ workspace }) => workspace === folder);
    workspaces.push({
      folder,
      folderExists: await exists(folder),
      ...(sandbox && {
        sandbox: { name: sandbox.name, running: sandbox.running },
      }),
    });
  }
  return { project, resources: await listResources(project.dir), workspaces };
}

/** Delete a project's sandboxes and rho's own folder for it, after asking. */
export async function removeProject(
  options: Options & {
    confirm: (question: string) => Promise<boolean>;
    notify: (message: string) => void;
  },
): Promise<void> {
  const { sandboxes, confirm, notify } = options;
  const project = await selectProject(options);
  const found = await projectSandboxes(project, options);
  if (!(await confirm(await removalQuestion(project, found, options)))) {
    notify("Nothing changed.");
    return;
  }
  // The project goes last. Without it, rho couldn't find a sandbox that is left.
  for (const { name, workspace } of found) {
    try {
      await sandboxes.remove(name);
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      throw new UserError(
        `The project isn't deleted yet. Run "rho project remove ${project.id}" again to finish. ${error.message}`,
      );
    }
    notify(`Deleted the sandbox for ${stripControl(workspace)}`);
  }
  await rm(project.dir, { recursive: true });
  notify(`Deleted project ${project.id}`);
}

async function removalQuestion(
  { id, dir, folder, folderExists }: Project,
  found: ProjectSandbox[],
  { sandboxes }: Options,
): Promise<string> {
  const lines = [`This deletes project ${id}. It can't be undone.`];
  lines.push(
    "This folder will go, with the project's resources, settings and their history:",
    bullets([dir]),
  );
  if (found.length > 0) {
    const workspaces: string[] = [];
    for (const { name, workspace, running } of found) {
      const inUse = running && (await sandboxes.inUse(name));
      const warning = inUse ? "  (in use now, and Pi will be stopped)" : "";
      workspaces.push(`${stripControl(workspace)}${warning}`);
    }
    lines.push(
      "So will the sandboxes for these workspaces, with their sessions and anything installed in them:",
      bullets(workspaces),
    );
  }
  if (folderExists) {
    lines.push(`${folder} stays as it is, including its .pi/.`);
  }
  lines.push("Continue?");
  return lines.join("\n");
}

async function selectProject({
  cwd,
  home,
  projectId,
}: Options): Promise<Project> {
  const { projectsDir } = storagePaths(home);
  // An empty ID is a mistake, and must not select the current project.
  if (projectId !== undefined) return getProject(projectsDir, projectId);
  const workspace = await findWorkspace(cwd);
  const project = await findProject(projectsDir, workspace);
  if (!project) {
    throw new UserError(
      `${workspace.folder} isn't a rho project. Give an ID from "rho project list" to choose one.`,
    );
  }
  return project;
}

async function projectSandboxes(
  { id }: Project,
  options: Options,
): Promise<ProjectSandbox[]> {
  const found = await listSandboxes(options);
  return found.filter(({ projectId }) => projectId === id);
}
