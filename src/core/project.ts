import {
  mkdir,
  readdir,
  readFile,
  realpath,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { UserError } from "./errors.ts";
import { projectId } from "./names.ts";
import { gitCommonDir, type Workspace } from "./workspace.ts";

export interface Project {
  id: string;
  /** The main repo folder, or the plain folder where `rho init` ran. */
  folder: string;
  /** False if `folder` was moved or deleted. */
  folderExists: boolean;
  /** rho's own copies for this project, on the host. */
  skillsDir: string;
  extensionsDir: string;
}

export async function createProject(
  projectsDir: string,
  workspace: Workspace,
): Promise<Project> {
  const folder = projectFolder(workspace);
  const id = projectId(folder);
  const project = describe(projectsDir, id, folder, true);
  await mkdir(project.skillsDir, { recursive: true });
  await mkdir(project.extensionsDir, { recursive: true });
  const file = projectFile(projectsDir, id);
  const text = JSON.stringify({ schemaVersion: 1, id, folder }, null, 2);
  try {
    await writeFile(file, `${text}\n`, { flag: "wx" });
  } catch (error) {
    if (errorCode(error) !== "EEXIST") throw error;
    throw new UserError(`${file} already exists, but is for another folder.`);
  }
  return project;
}

/** Every project, in order of ID. */
export async function listProjects(projectsDir: string): Promise<Project[]> {
  let ids: string[];
  try {
    ids = await readdir(projectsDir);
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
    return [];
  }
  const found = await Promise.all(
    ids.sort().map((id) => readProject(projectsDir, id)),
  );
  return found.filter((project) => project !== undefined);
}

/**
 * Find the project that a workspace belongs to. In a repo, that is the repo's
 * project. Outside Git, it is the nearest parent folder that is a project.
 */
export async function findProject(
  projectsDir: string,
  workspace: Workspace,
): Promise<Project | undefined> {
  const projects = (await listProjects(projectsDir)).filter(
    (project) => project.folderExists,
  );
  const commonDir = workspace.gitCommonDir;
  if (commonDir) {
    const matches = await Promise.all(
      projects.map(
        async ({ folder }) =>
          folder === commonDir || (await gitCommonDir(folder)) === commonDir,
      ),
    );
    return projects[matches.indexOf(true)];
  }
  let folder = workspace.folder;
  while (true) {
    const project = projects.find((p) => p.folder === folder);
    const parent = dirname(folder);
    if (project || parent === folder) return project;
    folder = parent;
  }
}

/** rho can't install npm packages yet, so such an extension would fail in Pi. */
export async function assertNoDependencies(
  extensionsDir: string,
): Promise<void> {
  for (const name of await readdir(extensionsDir)) {
    const file = join(extensionsDir, name, "package.json");
    const data = await readJson(file);
    const dependencies = Object.keys(data?.dependencies ?? {});
    if (dependencies.length > 0) {
      throw new UserError(
        `Extension "${name}" needs npm packages (${dependencies.join(", ")}), and rho can't install those yet. Remove it from ${extensionsDir} to continue.`,
      );
    }
  }
}

function projectFolder(workspace: Workspace): string {
  const { folder, gitCommonDir, linkedWorktree } = workspace;
  if (!linkedWorktree || !gitCommonDir) return folder;
  // A bare repo has no main folder, so its own folder stands in for one.
  return basename(gitCommonDir) === ".git"
    ? dirname(gitCommonDir)
    : gitCommonDir;
}

async function readProject(
  projectsDir: string,
  id: string,
): Promise<Project | undefined> {
  const file = projectFile(projectsDir, id);
  const data = await readJson(file);
  if (data === undefined) return undefined;
  if (data?.schemaVersion !== 1) {
    throw new UserError(`${file}: schemaVersion must be 1`);
  }
  if (data.id !== id) {
    throw new UserError(`${file}: id must be "${id}", like its folder`);
  }
  if (typeof data.folder !== "string" || !isAbsolute(data.folder)) {
    throw new UserError(`${file}: folder must be an absolute path`);
  }
  const real = await realpath(data.folder).catch(() => undefined);
  return describe(projectsDir, id, real ?? data.folder, real !== undefined);
}

function describe(
  projectsDir: string,
  id: string,
  folder: string,
  folderExists: boolean,
): Project {
  return {
    id,
    folder,
    folderExists,
    skillsDir: join(projectsDir, id, "skills"),
    extensionsDir: join(projectsDir, id, "extensions"),
  };
}

function projectFile(projectsDir: string, id: string): string {
  return join(projectsDir, id, "project.json");
}

/** Resolves to undefined if there is no such file. */
async function readJson(
  file: string,
): Promise<Record<string, unknown> | null | undefined> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes(errorCode(error) ?? "")) {
      return undefined;
    }
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new UserError(`${file}: ${(error as Error).message}`);
  }
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}
