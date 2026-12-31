import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  assertPlainPath,
  changedFiles,
  entryKind,
  type FileTree,
  readTree,
  sameTree,
  writeTree,
} from "./files.ts";
import { withHistory } from "./history.ts";
import { bullets, readLibrary } from "./library.ts";
import { type ApplyPlan, hash, hashTrees } from "./plan.ts";
import { type Profile, resolveResources } from "./profile.ts";
import {
  createResourceFolders,
  listResources,
  type Project,
  saveProject,
} from "./project.ts";
import { RESOURCE_TYPES } from "./resources.ts";
import { mergeServices, serviceEntries, servicesOf } from "./services.ts";

/**
 * How to apply a profile to a project that already has resources. `update` adds
 * to them and `reset` replaces them. The profile's own resources win in both.
 */
export type ApplyMode = "update" | "reset";

/** What a plan calls the list of models. */
const MODELS = "models";

interface Item {
  /** Its folder and name, such as `skills/commit`. */
  key: string;
  tree: FileTree;
}

/** A profile that has been read and checked, and is ready to apply. */
export interface PreparedProfile {
  profile: Profile;
  userLevel: Item[];
  repoLevel: Item[];
  /** Files in `.pi/` that the profile replaces. */
  overwrites: string[];
  /** Resources in `.pi/` that differ, and stay as they are. */
  left: string[];
}

/**
 * Read everything a profile needs, so that problems show up before anything is
 * written. Asks before accepting repo-level files that would replace others.
 */
export async function prepareProfile(options: {
  libraryDir: string;
  profile: Profile;
  /** The workspace whose `.pi/` gets the repo-level resources. */
  folder: string;
  /** Leave files in `.pi/` that differ, instead of asking. */
  keepExisting?: boolean | undefined;
  confirm: (question: string) => Promise<boolean>;
  notify: (message: string) => void;
}): Promise<PreparedProfile> {
  const { libraryDir, profile, folder } = options;
  const library = await readLibrary(libraryDir);
  const userLevel: Item[] = [];
  const repoLevel: Item[] = [];
  const conflicting: Item[] = [];
  const conflicts: string[] = [];
  for (const { file, scope } of resolveResources(profile, library)) {
    const item = {
      key: `${file.folder}/${file.name}`,
      tree: await readTree(file.path),
    };
    if (scope === "user") {
      userLevel.push(item);
      continue;
    }
    await assertPlainPaths(folder, item);
    const changed = await changedFiles(
      join(folder, ".pi", item.key),
      item.tree,
    );
    if (changed.length > 0) conflicting.push(item);
    else repoLevel.push(item);
    conflicts.push(...changed);
  }
  if (conflicting.length > 0) {
    const replace =
      !options.keepExisting &&
      (await options.confirm(
        `These files already exist, and differ from the profile's:\n${bullets(conflicts)}\nOverwrite them?`,
      ));
    if (replace) {
      repoLevel.push(...conflicting);
      return { profile, userLevel, repoLevel, overwrites: conflicts, left: [] };
    }
  }
  const left = conflicting.map(({ key }) => key);
  if (left.length > 0) {
    options.notify(`Left as they are in .pi/: ${left.join(", ")}`);
  }
  return { profile, userLevel, repoLevel, overwrites: [], left };
}

/** What applying a prepared profile would change. Changes nothing itself. */
export async function planProfile(
  project: Project | undefined,
  folder: string,
  prepared: PreparedProfile,
  mode: ApplyMode,
): Promise<Pick<ApplyPlan, "adds" | "replaces" | "removes" | "contents">> {
  const { profile, userLevel, repoLevel, overwrites } = prepared;
  const adds: string[] = [];
  const replaces: string[] = [];
  const compare = (key: string, exists: boolean, same: boolean) => {
    if (!exists) adds.push(key);
    else if (!same) replaces.push(key);
  };
  const current = project ? await listResources(project.dir) : [];
  for (const { key, tree } of userLevel) {
    const exists = project !== undefined && current.includes(key);
    const same =
      exists && sameTree(tree, await readTree(join(project.dir, key)));
    compare(key, exists, same);
  }
  const overwritten: Item[] = [];
  for (const { key } of repoLevel) {
    const path = join(folder, ".pi", key);
    const changed = overwrites.filter(
      (file) => file === path || file.startsWith(`${path}/`),
    );
    compare(key, (await entryKind(path)) !== undefined, changed.length === 0);
    for (const file of changed) {
      overwritten.push({ key: file, tree: await readTree(file) });
    }
  }
  const packages = project?.packages ?? [];
  for (const { name, source } of profile.packages) {
    const existing = packages.find((item) => item.name === name);
    compare(`packages/${name}`, !!existing, existing?.source === source);
  }
  const settings = project?.settings ?? {};
  for (const [name, value] of Object.entries(profile.settings)) {
    const same = JSON.stringify(settings[name]) === JSON.stringify(value);
    compare(`settings/${name}`, Object.hasOwn(settings, name), same);
  }
  if (profile.models) {
    // The order counts, because Pi starts with the first one.
    const same = project?.models?.join("\n") === profile.models.join("\n");
    compare(MODELS, project?.models !== undefined, same);
  }
  const services = serviceEntries(project ?? {});
  for (const [name, value] of serviceEntries(profile)) {
    compare(name, services.has(name), services.get(name) === value);
  }
  const keep = new Set([
    ...(profile.models ? [MODELS] : []),
    ...serviceEntries(profile).keys(),
    ...userLevel.map(({ key }) => key),
    ...profile.packages.map(({ name }) => `packages/${name}`),
    ...Object.keys(profile.settings).map((name) => `settings/${name}`),
  ]);
  const all = [
    ...(project?.models ? [MODELS] : []),
    ...current,
    ...packages.map(({ name }) => `packages/${name}`),
    ...Object.keys(settings).map((name) => `settings/${name}`),
    ...services.keys(),
  ];
  // A key can take the place of a variable with its name, and the reverse.
  const merged = serviceEntries(mergeServices(project ?? {}, profile));
  const replaced = [...services.keys()].filter((name) => !merged.has(name));
  const trees = [...userLevel, ...repoLevel, ...overwritten].map(
    ({ key, tree }): [string, FileTree] => [key, tree],
  );
  return {
    adds,
    replaces,
    removes: mode === "reset" ? all.filter((key) => !keep.has(key)) : replaced,
    contents: hash(
      JSON.stringify([
        ...[hashTrees(trees), profile.packages, profile.settings],
        ...[profile.models, servicesOf(profile)],
      ]),
    ),
  };
}

/** Copy a prepared profile to a project, and to the workspace's `.pi/`. */
export async function applyProfile(
  project: Project,
  folder: string,
  prepared: PreparedProfile,
  mode: ApplyMode,
): Promise<Project> {
  const { profile, userLevel, repoLevel } = prepared;
  let applied: Project = {
    ...project,
    profile: profile.name,
    packages: profile.packages,
    models: profile.models,
    keys: profile.keys,
    env: profile.env,
    mcpServers: profile.mcpServers,
    settings: profile.settings,
  };
  if (mode === "update") {
    const names = new Set(profile.packages.map(({ name }) => name));
    const others = project.packages.filter(({ name }) => !names.has(name));
    applied.packages = [...others, ...profile.packages];
    applied.models = profile.models ?? project.models;
    applied.settings = { ...project.settings, ...profile.settings };
    const { keys, env, mcpServers } = mergeServices(project, profile);
    applied = { ...applied, keys, env, mcpServers };
  }
  await withHistory(project.dir, `Apply profile ${profile.name}`, async () => {
    const replaced =
      mode === "reset"
        ? RESOURCE_TYPES.map((type) => type.folder)
        : // One that is now repo-level would otherwise load twice.
          [...userLevel, ...repoLevel].map(({ key }) => key);
    for (const path of replaced) {
      await rm(join(project.dir, path), { recursive: true, force: true });
    }
    await createResourceFolders(project.dir);
    for (const { key, tree } of userLevel) {
      await writeTree(join(project.dir, key), tree);
    }
    await saveProject(applied);
  });
  for (const item of repoLevel) {
    // Pi can write here too, so what was checked earlier may have changed.
    await assertPlainPaths(folder, item);
    await writeTree(join(folder, ".pi", item.key), item.tree);
  }
  return applied;
}

async function assertPlainPaths(folder: string, item: Item): Promise<void> {
  for (const file of item.tree.keys()) {
    const path = file ? `${item.key}/${file}` : item.key;
    await assertPlainPath(folder, [".pi", ...path.split("/")]);
  }
}
