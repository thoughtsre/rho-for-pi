import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  assertPlainPath,
  changedFiles,
  type FileTree,
  listFolder,
  readTree,
  writeTree,
} from "./files.ts";
import { withHistory } from "./history.ts";
import { bullets, readLibrary } from "./library.ts";
import { type Profile, resolveResources } from "./profile.ts";
import { createResourceFolders, type Project, saveProject } from "./project.ts";
import { RESOURCE_TYPES } from "./resources.ts";

/**
 * How to apply a profile to a project that already has resources. `update` adds
 * to them and `reset` replaces them. The profile's own resources win in both.
 */
export type ApplyMode = "update" | "reset";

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
    const replace = await options.confirm(
      `These files already exist, and differ from the profile's:\n${bullets(conflicts)}\nOverwrite them?`,
    );
    if (replace) repoLevel.push(...conflicting);
    else {
      const keys = conflicting.map(({ key }) => key).join(", ");
      options.notify(`Left as they are in .pi/: ${keys}`);
    }
  }
  return { profile, userLevel, repoLevel };
}

/** What a reset would remove from the project's own resources. */
export async function resourcesToRemove(
  project: Project,
  prepared: PreparedProfile,
): Promise<string[]> {
  const keep = new Set(prepared.userLevel.map(({ key }) => key));
  const existing: string[] = [];
  for (const { folder } of RESOURCE_TYPES) {
    const names = await listFolder(join(project.dir, folder));
    existing.push(...names.map((name) => `${folder}/${name}`));
  }
  return existing.filter((key) => !keep.has(key));
}

/** Copy a prepared profile to a project, and to the workspace's `.pi/`. */
export async function applyProfile(
  project: Project,
  folder: string,
  prepared: PreparedProfile,
  mode: ApplyMode,
): Promise<Project> {
  const { profile, userLevel, repoLevel } = prepared;
  const applied: Project = {
    ...project,
    profile: profile.name,
    packages: profile.packages,
    settings: profile.settings,
  };
  if (mode === "update") {
    const names = new Set(profile.packages.map(({ name }) => name));
    const others = project.packages.filter(({ name }) => !names.has(name));
    applied.packages = [...others, ...profile.packages];
    applied.settings = { ...project.settings, ...profile.settings };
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
