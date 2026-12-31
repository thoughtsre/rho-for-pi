import { mkdir, readdir, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { errorCode, UserError } from "./errors.ts";
import { listFolder } from "./files.ts";
import { withHistory } from "./history.ts";
import { isObject, type JsonObject, readJson, writeJson } from "./json.ts";
import { parseModelList } from "./models.ts";
import { projectId } from "./names.ts";
import {
  type PackageSource,
  parsePackages,
  RESOURCE_TYPES,
} from "./resources.ts";
import { parseServices, type Services } from "./services.ts";
import { parseSettings } from "./settings.ts";
import { gitCommonDir, projectFolder, type Workspace } from "./workspace.ts";

export interface Project extends Services {
  id: string;
  /** The main repo folder, or the plain folder where `rho init` ran. */
  folder: string;
  /** False if `folder` was moved or deleted. */
  folderExists: boolean;
  /** rho's own folder for this project on the host, with its resources. */
  dir: string;
  /** The profile that was applied last. A label that nothing syncs with. */
  profile?: string | undefined;
  /**
   * The only models that it may use, as `provider/id`. Pi starts with the first.
   * Without it, the project gets every model that needs no API key.
   */
  models?: string[] | undefined;
  packages: PackageSource[];
  settings: JsonObject;
}

export async function createProject(
  projectsDir: string,
  workspace: Workspace,
): Promise<Project> {
  const folder = projectFolder(workspace);
  const id = projectId(folder);
  const dir = join(projectsDir, id);
  await withHistory(dir, "Create project", async () => {
    await createResourceFolders(dir);
    const file = join(dir, "project.json");
    const text = JSON.stringify({ schemaVersion: 1, id, folder }, null, 2);
    try {
      await writeFile(file, `${text}\n`, { flag: "wx" });
    } catch (error) {
      if (errorCode(error) !== "EEXIST") throw error;
      throw new UserError(`${file} already exists, but is for another folder.`);
    }
  });
  return { id, folder, folderExists: true, dir, packages: [], settings: {} };
}

/** Create the folders for each resource type that a project doesn't have yet. */
export async function createResourceFolders(dir: string): Promise<void> {
  for (const { folder } of RESOURCE_TYPES) {
    await mkdir(join(dir, folder), { recursive: true });
  }
}

/** Record what was applied to a project. Keeps the file's other fields. */
export async function saveProject(project: Project): Promise<void> {
  const file = join(project.dir, "project.json");
  const data = await readJson(file);
  await writeJson(file, {
    ...(isObject(data) ? data : {}),
    profile: project.profile,
    models: project.models,
    keys: project.keys,
    env: project.env,
    mcpServers: project.mcpServers,
    packages: project.packages.map(({ source }) => source),
    settings: project.settings,
  });
}

/** Record that a project's folder is somewhere else now. */
export async function saveFolder(
  project: Project,
  folder: string,
): Promise<void> {
  const file = join(project.dir, "project.json");
  await withHistory(project.dir, `Move to ${folder}`, async () => {
    const data = await readJson(file);
    await writeJson(file, { ...(isObject(data) ? data : {}), folder });
  });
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

export async function getProject(
  projectsDir: string,
  id: string,
): Promise<Project> {
  const project = (await listProjects(projectsDir)).find((p) => p.id === id);
  if (!project) {
    throw new UserError(
      `There is no project "${id}". Run "rho project list" to see them.`,
      "no-project",
    );
  }
  return project;
}

/** The resources in a project's folder, such as `skills/commit`. */
export async function listResources(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const { folder } of RESOURCE_TYPES) {
    const names = await listFolder(join(dir, folder));
    found.push(...names.map((name) => `${folder}/${name}`));
  }
  return found;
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

async function readProject(
  projectsDir: string,
  id: string,
): Promise<Project | undefined> {
  const file = join(projectsDir, id, "project.json");
  const data = await readJson(file);
  if (data === undefined) return undefined;
  if (!isObject(data) || data.schemaVersion !== 1) {
    throw new UserError(`${file}: schemaVersion must be 1`);
  }
  if (data.id !== id) {
    throw new UserError(`${file}: id must be "${id}", like its folder`);
  }
  if (typeof data.folder !== "string" || !isAbsolute(data.folder)) {
    throw new UserError(`${file}: folder must be an absolute path`);
  }
  if (data.profile !== undefined && typeof data.profile !== "string") {
    throw new UserError(`${file}: profile must be a name`);
  }
  const real = await realpath(data.folder).catch(() => undefined);
  try {
    const models = parseModelList(data.models);
    return {
      id,
      folder: real ?? data.folder,
      folderExists: real !== undefined,
      dir: join(projectsDir, id),
      ...(data.profile !== undefined && { profile: data.profile }),
      ...(models && { models }),
      ...parseServices(data),
      packages: parsePackages(data.packages),
      settings: parseSettings(data.settings),
    };
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    throw new UserError(`${file}: ${error.message}`);
  }
}
