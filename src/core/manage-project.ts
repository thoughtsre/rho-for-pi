import { realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { UserError } from "./errors.ts";
import { entryKind } from "./files.ts";
import type { LaunchOptions } from "./launch.ts";
import { bullets } from "./library.ts";
import {
  exists,
  listSandboxes,
  type ProjectSandbox,
  planSandboxes,
  withUse,
} from "./manage-sandboxes.ts";
import { storagePaths } from "./paths.ts";
import type { Approve, PlannedSandbox } from "./plan.ts";
import {
  findProject,
  getProject,
  listProjects,
  listResources,
  type Project,
  saveFolder,
} from "./project.ts";
import { stripControl } from "./sessions.ts";
import {
  assertSafeToMount,
  findWorkspace,
  gitCommonDir,
  linkedWorktrees,
  projectFolder,
} from "./workspace.ts";

/** Without a project ID, these act on the project for `cwd`. */
type Options = Pick<LaunchOptions, "cwd" | "home" | "sandboxes" | "projectId">;

export interface ProjectWorkspace {
  /** Can come from the sandbox, so clean it before printing. */
  folder: string;
  /** False if the folder was moved or deleted. */
  folderExists: boolean;
  /** Git doesn't work in the sandbox of a linked worktree. */
  linkedWorktree: boolean;
  sandbox?: Pick<ProjectSandbox, "name" | "running"> & {
    /** Whether a terminal is attached. */
    inUse: boolean;
  };
}

export interface ProjectDetails {
  project: Project;
  /** Such as `skills/commit`. */
  resources: string[];
  /** The same for the folder's own `.pi/`, which Pi can change. */
  repoResources: string[];
  /** Whether the folder is in Git. */
  git: boolean;
  /** The project's folder, its Git worktrees, and any other with a sandbox. */
  workspaces: ProjectWorkspace[];
}

export async function showProject(options: Options): Promise<ProjectDetails> {
  const project = await selectProject(options);
  const { folder } = project;
  const sandboxes = await withUse(
    await projectSandboxes(project, options),
    options.sandboxes,
  );
  // A bare repo has no files of its own to work on.
  const commonDir = await gitCommonDir(folder);
  const isBare = commonDir === folder;
  const worktrees = await linkedWorktrees(folder);
  const folders = new Set([
    ...(isBare ? [] : [folder]),
    ...worktrees,
    ...sandboxes.map(({ workspace }) => workspace),
  ]);
  const workspaces: ProjectWorkspace[] = [];
  for (const folder of folders) {
    const sandbox = sandboxes.find(({ workspace }) => workspace === folder);
    workspaces.push({
      folder,
      folderExists: await exists(folder),
      linkedWorktree: worktrees.includes(folder),
      ...(sandbox && {
        sandbox: {
          name: sandbox.name,
          running: sandbox.running,
          inUse: sandbox.inUse,
        },
      }),
    });
  }
  // Pi could make this a link to somewhere else.
  const repoFolder = join(folder, ".pi");
  const hasOwn = (await entryKind(repoFolder)) === "folder";
  return {
    project,
    resources: await listResources(project.dir),
    repoResources: hasOwn ? await listResources(repoFolder) : [],
    git: commonDir !== undefined,
    workspaces,
  };
}

/** Delete a project's sandboxes and rho's own folder for it, after asking. */
export async function removeProject(
  options: Options & {
    confirm: (question: string) => Promise<boolean>;
    approve?: Approve | undefined;
    notify: (message: string) => void;
  },
): Promise<void> {
  const { sandboxes, confirm, approve, notify } = options;
  const project = await selectProject(options);
  const found = await planSandboxes(
    await projectSandboxes(project, options),
    sandboxes,
  );
  if (!(await confirm(removalQuestion(project, found)))) {
    notify("Nothing changed.");
    return;
  }
  const { id, dir, folder, folderExists } = project;
  await approve?.({
    ...{ kind: "deleteProject", project: id, dir, folder, folderExists },
    sandboxes: found,
  });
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

/**
 * Point a project at the folder that its own was moved to. Its old sandboxes
 * stay, with their sessions, until the user deletes them.
 */
export async function moveProject(
  { home, projectId }: { home: string; projectId: string },
  to: string,
): Promise<{ id: string; folder: string }> {
  const { projectsDir } = storagePaths(home);
  const project = await getProject(projectsDir, projectId);
  if (project.folderExists) {
    throw new UserError(
      `${project.folder} still exists, so project ${project.id} stays there.`,
    );
  }
  if ((await entryKind(await realpath(to).catch(() => to))) !== "folder") {
    throw new UserError(`${to} isn't a folder.`, "folder-missing");
  }
  const workspace = await findWorkspace(to);
  const folder = projectFolder(workspace);
  await assertSafeToMount(folder, home);
  const other = (await listProjects(projectsDir)).find(
    (item) => item.folder === folder,
  );
  const owner = other ?? (await findProject(projectsDir, workspace));
  // A plain folder inside another project can still be its own project.
  if (owner && (workspace.gitCommonDir || owner.folder === folder)) {
    throw new UserError(
      `${folder} already has a project, ${owner.id}.`,
      "project-exists",
    );
  }
  await saveFolder(project, folder);
  return { id: project.id, folder };
}

function removalQuestion(
  { id, dir, folder, folderExists }: Project,
  found: PlannedSandbox[],
): string {
  const lines = [`This deletes project ${id}. It can't be undone.`];
  lines.push(
    "This folder will go, with the project's resources, settings and their history:",
    bullets([dir]),
  );
  if (found.length > 0) {
    const workspaces = found.map(({ workspace, inUse }) => {
      const warning = inUse ? "  (in use now, and Pi will be stopped)" : "";
      return `${stripControl(workspace)}${warning}`;
    });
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
      "no-project",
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
