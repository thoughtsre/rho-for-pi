import {
  type ApplyMode,
  applyProfile,
  type PreparedProfile,
  prepareProfile,
  resourcesToRemove,
} from "./apply.ts";
import { UserError } from "./errors.ts";
import { ensureSandbox } from "./launch.ts";
import { bullets } from "./library.ts";
import { storagePaths } from "./paths.ts";
import { listProfiles, type Profile, readProfile } from "./profile.ts";
import { createProject, findProject, type Project } from "./project.ts";
import type { Sandboxes } from "./sandbox.ts";
import { assertSafeToMount, findWorkspace } from "./workspace.ts";

export interface InitOptions {
  cwd: string;
  home: string;
  /** The profile to apply. */
  profile?: string | undefined;
  /** How to apply it to an existing project. */
  mode?: ApplyMode | undefined;
  sandboxes: Sandboxes;
  /** Asks for what the options leave out. Undefined if there is nobody to ask. */
  ask?: InitQuestions | undefined;
  confirm: (question: string) => Promise<boolean>;
  /** Called with progress and warnings for the user. */
  notify: (message: string) => void;
}

export interface InitQuestions {
  /** Resolves to undefined for no profile. */
  profile: (
    profiles: Profile[],
    current: string | undefined,
  ) => Promise<Profile | undefined>;
  mode: () => Promise<ApplyMode>;
}

/**
 * Make the current repo or plain folder a project, and create its sandbox. If
 * it is a project already, apply a profile to it instead.
 */
export async function init(options: InitOptions): Promise<Project> {
  const { projectsDir } = storagePaths(options.home);
  const workspace = await findWorkspace(options.cwd);
  const { folder } = workspace;
  await assertSafeToMount(folder, options.home);

  const existing = await findProject(projectsDir, workspace);
  // A plain folder inside another project can still become its own project.
  if (existing && (workspace.gitCommonDir || existing.folder === folder)) {
    return applyToExisting(existing, folder, options);
  }

  if (options.mode) {
    throw new UserError(
      `${folder} isn't a project yet, so there is nothing to ${options.mode}. Run "rho init" to make it one.`,
    );
  }
  const { notify } = options;
  const profile = await findProfile(options, undefined);
  const prepared = profile && (await prepare(profile, folder, options));
  let project = await createProject(projectsDir, workspace);
  notify(`Created project ${project.id} for ${project.folder}`);
  if (!workspace.gitCommonDir) {
    notify("This folder isn't in Git. Git is recommended, but not required.");
  }
  if (prepared) {
    project = await applyProfile(project, folder, prepared, "reset");
    report(prepared, folder, notify);
  }
  try {
    await ensureSandbox(options.sandboxes, project, folder, notify);
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    throw new UserError(
      `The project is ready, but its sandbox isn't. "rho launch" will try again. ${error.message}`,
    );
  }
  if (!prepared) {
    notify(`Put skills, extensions and other resources in ${project.dir}`);
  }
  return project;
}

async function applyToExisting(
  project: Project,
  folder: string,
  options: InitOptions,
): Promise<Project> {
  const { ask, notify } = options;
  const profile = await findProfile(options, project);
  if (!profile) {
    notify("Nothing changed.");
    return project;
  }
  const mode = options.mode ?? (await ask?.mode());
  if (!mode) {
    throw new UserError(
      `${project.folder} already has a project, ${project.id}. Use --update to add the profile to it, or --reset to replace what it has.`,
    );
  }
  const prepared = await prepare(profile, folder, options);
  if (mode === "reset") {
    const removed = await resourcesToRemove(project, prepared);
    const question = `This removes from project ${project.id}:\n${bullets(removed)}\nContinue?`;
    if (removed.length > 0 && !(await options.confirm(question))) {
      notify("Nothing changed.");
      return project;
    }
  }
  const applied = await applyProfile(project, folder, prepared, mode);
  report(prepared, folder, notify);
  notify('The sandbox gets the changes at the next "rho launch".');
  return applied;
}

/** The profile from the options, or the one the user chooses. */
async function findProfile(
  { home, profile, mode, ask }: InitOptions,
  existing: Project | undefined,
): Promise<Profile | undefined> {
  const { libraryDir } = storagePaths(home);
  // `rho init --update` on its own applies the same profile again.
  const name = profile ?? (mode && existing?.profile);
  if (name !== undefined) return readProfile(libraryDir, name);
  const profiles = ask ? await listProfiles(libraryDir) : [];
  if (ask && profiles.length > 0) {
    return ask.profile(profiles, existing?.profile);
  }
  if (!existing) return undefined;
  throw new UserError(
    `${existing.folder} already has a project, ${existing.id}. Run "rho launch" to use it, or "rho init --profile <name>" to apply a profile to it.`,
  );
}

function prepare(
  profile: Profile,
  folder: string,
  { home, confirm, notify }: InitOptions,
): Promise<PreparedProfile> {
  const { libraryDir } = storagePaths(home);
  return prepareProfile({ libraryDir, profile, folder, confirm, notify });
}

function report(
  { profile, repoLevel }: PreparedProfile,
  folder: string,
  notify: (message: string) => void,
): void {
  notify(`Applied profile ${profile.name}`);
  if (repoLevel.length > 0) {
    const keys = repoLevel.map(({ key }) => key);
    notify(`Repo-level resources in ${folder}/.pi:\n${bullets(keys)}`);
  }
}
