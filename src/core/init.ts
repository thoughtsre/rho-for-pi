import {
  type ApplyMode,
  applyProfile,
  type PreparedProfile,
  planProfile,
  prepareProfile,
} from "./apply.ts";
import { UserError } from "./errors.ts";
import { ensureSandbox } from "./launch.ts";
import { bullets } from "./library.ts";
import { readSelection } from "./models.ts";
import { storagePaths } from "./paths.ts";
import type { Approve } from "./plan.ts";
import { listProfiles, type Profile, readProfile } from "./profile.ts";
import { createProject, findProject, type Project } from "./project.ts";
import type { Sandboxes } from "./sandbox.ts";
import {
  assertSafeToMount,
  findWorkspace,
  type Workspace,
} from "./workspace.ts";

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
  /** Leave files in `.pi/` that differ from the profile's, without asking. */
  keepExisting?: boolean | undefined;
  confirm: (question: string) => Promise<boolean>;
  approve?: Approve | undefined;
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
    return applyToExisting(existing, workspace, options);
  }

  if (options.mode) {
    throw new UserError(
      `${folder} isn't a project yet, so there is nothing to ${options.mode}. Run "rho init" to make it one.`,
    );
  }
  const { notify } = options;
  const profile = await findProfile(options, undefined);
  const prepared = profile && (await prepare(profile, folder, options));
  await options.approve?.({
    kind: "applyProfile",
    folder,
    git: workspace.gitCommonDir !== undefined,
    profile: profile?.name,
    mode: "create",
    ...(prepared
      ? await describe(undefined, folder, prepared, "reset")
      : NOTHING),
  });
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
      "sandbox-not-ready",
    );
  }
  if (!prepared) {
    notify(`Put skills, extensions and other resources in ${project.dir}`);
  }
  await warnWithoutModel(project, options);
  return project;
}

/** Say so now if the first launch would stop, because no model is allowed. */
async function warnWithoutModel(
  { models }: Project,
  { home, notify }: InitOptions,
): Promise<void> {
  try {
    await readSelection(storagePaths(home).modelsFile, models);
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    // The launch explains any other problem, such as a missing file.
    if (error.code !== "no-allowed-model") return;
    notify(`Pi can't start in this project yet. ${error.message}`);
  }
}

const NOTHING = {
  ...{ adds: [], replaces: [], removes: [], repoLevel: [] },
  ...{ overwrites: [], leaves: [], contents: "" },
};

async function describe(
  project: Project | undefined,
  folder: string,
  prepared: PreparedProfile,
  mode: ApplyMode,
) {
  return {
    ...(await planProfile(project, folder, prepared, mode)),
    repoLevel: prepared.repoLevel.map(({ key }) => key),
    overwrites: prepared.overwrites,
    leaves: prepared.left,
  };
}

async function applyToExisting(
  project: Project,
  { folder, gitCommonDir }: Workspace,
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
      "project-exists",
    );
  }
  const prepared = await prepare(profile, folder, options);
  const plan = await describe(project, folder, prepared, mode);
  const question = `This removes from project ${project.id}:\n${bullets(plan.removes)}\nContinue?`;
  if (plan.removes.length > 0 && !(await options.confirm(question))) {
    notify("Nothing changed.");
    return project;
  }
  await options.approve?.({
    kind: "applyProfile",
    project: project.id,
    folder,
    git: gitCommonDir !== undefined,
    profile: profile.name,
    mode,
    ...plan,
  });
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
    "project-exists",
  );
}

function prepare(
  profile: Profile,
  folder: string,
  { home, keepExisting, confirm, notify }: InitOptions,
): Promise<PreparedProfile> {
  const { libraryDir } = storagePaths(home);
  return prepareProfile({
    ...{ libraryDir, profile, folder },
    ...{ keepExisting, confirm, notify },
  });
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
