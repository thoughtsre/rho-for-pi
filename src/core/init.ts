import { UserError } from "./errors.ts";
import { ensureSandbox } from "./launch.ts";
import { storagePaths } from "./paths.ts";
import { createProject, findProject, type Project } from "./project.ts";
import type { Sandboxes } from "./sandbox.ts";
import { assertSafeToMount, findWorkspace } from "./workspace.ts";

export interface InitOptions {
  cwd: string;
  home: string;
  sandboxes: Sandboxes;
  /** Called with progress and warnings for the user. */
  notify: (message: string) => void;
}

/** Make the current repo or plain folder a project, and create its sandbox. */
export async function init(options: InitOptions): Promise<Project> {
  const { sandboxes, notify } = options;
  const { projectsDir } = storagePaths(options.home);
  const workspace = await findWorkspace(options.cwd);
  await assertSafeToMount(workspace.folder, options.home);

  const existing = await findProject(projectsDir, workspace);
  // A plain folder inside another project can still become its own project.
  if (
    existing &&
    (workspace.gitCommonDir || existing.folder === workspace.folder)
  ) {
    throw new UserError(
      `${existing.folder} already has a project, ${existing.id}. Run "rho launch" to use it.`,
    );
  }

  const project = await createProject(projectsDir, workspace);
  notify(`Created project ${project.id} for ${project.folder}`);
  if (!workspace.gitCommonDir) {
    notify("This folder isn't in Git. Git is recommended, but not required.");
  }
  try {
    await ensureSandbox(sandboxes, project, workspace.folder, notify);
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    throw new UserError(
      `The project is ready, but its sandbox isn't. "rho launch" will try again. ${error.message}`,
    );
  }
  notify(`Put skills in ${project.skillsDir}`);
  notify(`Put extensions in ${project.extensionsDir}`);
  return project;
}
