import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import {
  addedTo,
  type Change,
  findChanges,
  MODELS,
  type Settings,
  USE_CASE_FILE,
} from "./draft-changes.ts";
import { errorCode, UserError } from "./errors.ts";
import {
  entryKind,
  type FileTree,
  readTree,
  sameTree,
  writeTree,
} from "./files.ts";
import { gitEnvironment, withHistory } from "./history.ts";
import { type FileResource, isFileResource, readLibrary } from "./library.ts";
import { readLocalServer } from "./local-servers.ts";
import { parseProviders, readModelConfig, replaceModels } from "./models.ts";
import { storagePaths } from "./paths.ts";
import { hashTrees } from "./plan.ts";
import { listProfiles } from "./profile.ts";
import { assertUsableServers } from "./remote-servers.ts";
import {
  assertGroupName,
  assertNoDependencies,
  isResourceName,
  isUserOnly,
} from "./resources.ts";
import type { Sandboxes } from "./sandbox.ts";
import { readServiceKeys, type ServiceKey } from "./service-keys.ts";
import { oneLine, showHidden } from "./text.ts";

const run = promisify(execFile);

const LIBRARY = "library/";

/** What Pi may add to the draft, in bytes. */
const MAX_ADDED = 50_000_000;
const MAX_DIFF = 200_000_000;

/** The most lines of one file's changes, and of them all, in a review. */
const FILE_LINES = 5_000;
const ALL_LINES = 20_000;

/** The user's library and models.json, as they are now. */
export async function readSettings(home: string): Promise<FileTree> {
  const { libraryDir, modelsFile } = storagePaths(home);
  const tree: FileTree = new Map();
  // The user may link to this file from elsewhere.
  const data = await readFile(modelsFile);
  tree.set(MODELS, { data, executable: false });
  return addLibrary(tree, libraryDir);
}

async function addLibrary(
  tree: FileTree,
  libraryDir: string,
  maxBytes?: number,
): Promise<FileTree> {
  if (!(await entryKind(libraryDir))) return tree;
  for (const [key, file] of await readTree(libraryDir, maxBytes)) {
    // rho writes the first of these itself, and never keeps the second.
    if (key === ".gitignore" || basename(key) === "auth.json") continue;
    tree.set(`${LIBRARY}${key}`, file);
  }
  return tree;
}

/** Write settings to a folder that stands for the user's home folder. */
export async function writeSettings(
  home: string,
  tree: FileTree,
): Promise<void> {
  const { root, libraryDir } = storagePaths(home);
  await mkdir(libraryDir, { recursive: true });
  await writeTree(root, tree);
}

/**
 * Read a draft that was made from `before`. Pi could change anything in it, so
 * delete its sandbox first.
 */
async function readDraft(home: string, before: FileTree): Promise<FileTree> {
  const { root, libraryDir, modelsFile } = storagePaths(home);
  for (const folder of [dirname(root), root]) {
    if ((await entryKind(folder)) !== "folder") {
      throw new UserError(`${folder} isn't a folder any more.`);
    }
  }
  const size = [...before.values()].reduce(
    (sum, { data }) => sum + Math.max(data.length, 1000),
    0,
  );
  const limit = size + MAX_ADDED;
  const tree: FileTree = new Map();
  const models = (await entryKind(modelsFile))
    ? (await readTree(modelsFile, limit)).get("")
    : undefined;
  if (!models) throw new UserError(`${modelsFile} is missing.`);
  tree.set(MODELS, { ...models, executable: false });
  return addLibrary(tree, libraryDir, limit);
}

/** What changed in one file. Safe to print. */
export interface FileDiff {
  /** Where the file is in the settings. */
  path: string;
  /** As in a unified diff, without its headers. */
  lines: string[];
  /** How many more lines there are than `lines` has. */
  omitted: number;
  /** Whether the file can run as a program, if that changed. */
  executable?: boolean;
}

export interface Review {
  /** The same for two drafts only if saving them would do the same. */
  id: string;
  /** Empty if the draft is the same as the user's settings were. */
  changes: Change[];
  /** Every changed line, safe to print. */
  diff: () => Promise<string>;
  /** The same for each file, for a program to show. */
  files: () => Promise<FileDiff[]>;
  /** What the user changed meanwhile, which stops `save`, if anything. */
  conflict: () => Promise<string | undefined>;
  /** Save the changes to the user's settings. */
  save: () => Promise<void>;
}

/**
 * Check a draft and list what changed. Works on a private copy, which exists
 * until `use` ends.
 */
export async function reviewDraft<T>(
  {
    home,
    draftHome,
    sandboxes,
  }: {
    home: string;
    draftHome: string;
    sandboxes: Pick<Sandboxes, "registeredServers">;
  },
  before: FileTree,
  use: (review: Review) => Promise<T>,
): Promise<T> {
  const after = await readDraft(draftHome, before);
  // From the user's own settings, because the draft can't have these.
  const keys = await readServiceKeys(storagePaths(home).keysFile);
  const copies = await mkdtemp(join(tmpdir(), "rho-wizard-"));
  try {
    const old = await checkedCopy(join(copies, "old"), before);
    const changed = changedPaths(before, after);
    const copy = join(copies, "new");
    const draft = await checkedCopy(copy, after)
      .then(async (draft) => {
        await assertExpected(changed, old, draft);
        await assertKnownServices(old, draft, keys, sandboxes);
        return draft;
      })
      .catch((error) => {
        if (!(error instanceof UserError)) throw error;
        // Name the file in the draft, because this copy is about to go.
        const message = error.message.replaceAll(copy, draftHome);
        throw new UserError(message, "bad-draft");
      });
    const trees: [string, FileTree][] = [
      ["old", pick(before, changed)],
      ["new", pick(after, changed)],
    ];
    return await use({
      id: hashTrees(trees),
      changes: findChanges(old, draft, keys),
      files: () => diffFiles(copies, before, after, changed),
      conflict: async () => {
        const current = await readSettings(home).catch((error) => {
          if (errorCode(error) !== "ENOENT") throw error;
        });
        return current ? findConflict(current, before, changed) : MODELS;
      },
      diff: () =>
        diffTrees(copies, pick(before, changed), pick(after, changed)),
      save: () => save(home, before, after, changed),
    });
  } finally {
    await rm(copies, { recursive: true, force: true });
  }
}

/** Write settings to `home`, and read them as rho does, which checks them. */
async function checkedCopy(home: string, files: FileTree): Promise<Settings> {
  await writeSettings(home, files);
  const { libraryDir, modelsFile } = storagePaths(home);
  await readModelConfig(modelsFile);
  return {
    files,
    library: await readLibrary(libraryDir),
    profiles: await listProfiles(libraryDir),
    models: JSON.parse(await readFile(modelsFile, "utf8")),
  };
}

/** Refuse settings that the wizard couldn't work with. */
export async function assertReadable(home: string): Promise<void> {
  const { libraryDir, modelsFile } = storagePaths(home);
  await readModelConfig(modelsFile);
  await readLibrary(libraryDir);
  await listProfiles(libraryDir);
}

function changedPaths(before: FileTree, after: FileTree): string[] {
  const paths = new Set([...before.keys(), ...after.keys()]);
  return [...paths]
    .filter((path) => !sameTree(pick(before, [path]), pick(after, [path])))
    .sort();
}

function pick(tree: FileTree, paths: string[]): FileTree {
  const picked: FileTree = new Map();
  for (const path of paths) {
    const file = tree.get(path);
    if (file) picked.set(path, file);
  }
  return picked;
}

/** Refuse a change that rho itself wouldn't have made. */
async function assertExpected(
  changed: string[],
  before: Settings,
  after: Settings,
): Promise<void> {
  assertNoNewKeys(before.models, after.models);
  const files = after.library.filter(isFileResource);
  for (const path of changed.filter((path) => after.files.has(path))) {
    const profile = after.profiles.some(
      ({ name }) => path === `${LIBRARY}profiles/${name}.json`,
    );
    if (path === MODELS || USE_CASE_FILE.test(path) || profile) continue;
    const resource = files.find((item) => isWithin(path, treePath(item)));
    if (!resource) {
      throw new UserError(
        `${path} doesn't belong to a resource, a use-case or a profile.`,
      );
    }
    assertGroupName("use-case", resource.useCase);
    if (!isResourceName(resource.name)) {
      throw new UserError(`${resource.id} has a name that rho doesn't accept.`);
    }
    if (resource.type === "extension") {
      await assertNoDependencies(resource.path);
    }
    if (isUserOnly(`${resource.folder}/`)) await readLocalServer(resource.path);
  }
  for (const item of before.library.filter(isFileResource)) {
    if (files.some(({ id }) => id === item.id)) continue;
    const left = [...after.files.keys()].find((path) =>
      isWithin(path, treePath(item)),
    );
    if (left) throw new UserError(`${item.id} is no longer a ${item.type}.`);
  }
}

/**
 * Refuse another server that needs an API key. Only `rho model add` blocks it in
 * the sandboxes that exist, which has to happen before the user stores its key.
 */
function assertNoNewKeys(before: unknown, after: unknown): void {
  const keyed = (models: unknown) =>
    parseProviders(models).filter(({ needsKey }) => needsKey);
  const known = keyed(before).map(({ host }) => host);
  const added = keyed(after).find(({ host }) => !known.includes(host));
  if (!added) return;
  throw new UserError(
    `Provider "${added.name}" in the draft needs an API key for ${added.host}. The wizard can't add that. Use "rho model add --key" yourself.`,
  );
}

/** Refuse a profile that gets a key or server which the user doesn't have. */
async function assertKnownServices(
  before: Settings,
  after: Settings,
  keys: ServiceKey[],
  sandboxes: Pick<Sandboxes, "registeredServers">,
): Promise<void> {
  for (const profile of after.profiles) {
    const old = before.profiles.find(({ name }) => name === profile.name);
    const unknown = addedTo(old?.keys, profile.keys).find(
      (name) => !keys.some((key) => key.name === name),
    );
    if (unknown !== undefined) {
      throw new UserError(
        `Profile "${profile.name}" in the draft lists the key ${unknown}, which rho doesn't have. The wizard can't add it. Use "rho key add ${unknown} --host <host>" yourself.`,
      );
    }
    const servers = addedTo(old?.mcpServers, profile.mcpServers);
    if (servers.length === 0) continue;
    assertUsableServers(servers, await sandboxes.registeredServers());
  }
}

/** Where a resource is in the tree of the user's settings. */
function treePath({ id }: FileResource): string {
  return `${LIBRARY}use-cases/${id}`;
}

function isWithin(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`);
}

/** Compare two trees with Git, in a private folder and never in the draft. */
async function diffTrees(
  copies: string,
  before: FileTree,
  after: FileTree,
): Promise<string> {
  const folder = await mkdtemp(join(copies, "diff-"));
  for (const [name, tree] of [
    ["old", before],
    ["new", after],
  ] as const) {
    await mkdir(join(folder, name));
    await writeTree(join(folder, name), tree);
  }
  // --text, so that a file can't hide its changes by looking like a binary one.
  const options = ["--no-index", "--no-prefix", "--no-color", "--no-renames"];
  const safe = ["--text", "--no-ext-diff", "--no-textconv"];
  const args = ["diff", ...options, ...safe, "--", "old", "new"];
  try {
    const { stdout } = await run("git", args, {
      cwd: folder,
      maxBuffer: MAX_DIFF,
      env: { ...gitEnvironment(), GIT_CEILING_DIRECTORIES: copies },
    });
    return showHidden(stdout);
  } catch (error) {
    // Git exits with 1 when it finds a difference.
    const { code, stdout } = error as { code?: unknown; stdout?: string };
    if (code === 1 && stdout) return showHidden(stdout);
    throw new UserError(`Git couldn't compare the files: ${String(error)}`);
  }
}

/** Compare each file, and split what Git says by file. */
async function diffFiles(
  copies: string,
  before: FileTree,
  after: FileTree,
  changed: string[],
): Promise<FileDiff[]> {
  if (changed.length === 0) return [];
  // Numbers for names keep Git's order the same, and its headers predictable.
  const numbered = (tree: FileTree) => {
    const found: FileTree = new Map();
    for (const [i, path] of changed.entries()) {
      const file = tree.get(path);
      if (file) found.set(String(i).padStart(8, "0"), file);
    }
    return found;
  };
  const text = await diffTrees(copies, numbered(before), numbered(after));
  // Only a header can start like this, because other lines start with a sign.
  const sections = text.split(/^diff --git /m).slice(1);
  if (sections.length !== changed.length) {
    throw new Error("Git compared other files than expected");
  }
  let left = ALL_LINES;
  return changed.map((path, i) => {
    const all = (sections[i] ?? "").replace(/\n$/, "").split("\n");
    const start = all.findIndex((line) => line.startsWith("@@"));
    const lines = start === -1 ? [] : all.slice(start);
    const shown = lines.slice(0, Math.min(FILE_LINES, left));
    left -= shown.length;
    const [a, b] = [before.get(path), after.get(path)];
    const executable = b?.executable ?? false;
    return {
      path: oneLine(path),
      lines: shown,
      omitted: lines.length - shown.length,
      ...(b && executable !== (a?.executable ?? false) && { executable }),
    };
  });
}

/** Save only what changed, unless the user changed the same things meanwhile. */
async function save(
  home: string,
  before: FileTree,
  after: FileTree,
  changed: string[],
): Promise<void> {
  const { libraryDir, modelsFile } = storagePaths(home);
  const current = await readSettings(home).catch((error) => {
    if (errorCode(error) !== "ENOENT") throw error;
    throw new UserError(`${modelsFile} is gone, so nothing was saved.`);
  });
  const conflict = findConflict(current, before, changed);
  if (conflict !== undefined) {
    throw new UserError(
      `You changed ${conflict} while the wizard was open, so nothing was saved.`,
      "conflict",
    );
  }
  const inLibrary = changed.filter((path) => path.startsWith(LIBRARY));
  if (inLibrary.length > 0) {
    await withHistory(libraryDir, "Save changes from the wizard", () =>
      writeLibrary(libraryDir, inLibrary, after),
    );
  }
  const models = after.get(MODELS);
  if (models && changed.includes(MODELS)) {
    await replaceModels(modelsFile, models.data);
  }
}

/** What the user changed that the draft changes too, if anything. */
function findConflict(
  current: FileTree,
  before: FileTree,
  changed: string[],
): string | undefined {
  const conflict = changed.find((path) => {
    // Two edits to one resource don't mix, even in different files.
    const folder = resourceFolder(path);
    const files = (tree: FileTree) =>
      pick(
        tree,
        [...tree.keys()].filter((key) => isWithin(key, folder)),
      );
    return !sameTree(files(before), files(current));
  });
  return conflict === undefined ? undefined : resourceFolder(conflict);
}

/** The path of the resource that a file belongs to, or of any other file. */
function resourceFolder(path: string): string {
  const parts = path.split("/");
  return parts[1] === "use-cases" ? parts.slice(0, 5).join("/") : path;
}

async function writeLibrary(
  libraryDir: string,
  changed: string[],
  after: FileTree,
): Promise<void> {
  const written: FileTree = new Map();
  for (const path of changed) {
    const key = path.slice(LIBRARY.length);
    const file = after.get(path);
    if (file) {
      written.set(key, file);
      continue;
    }
    await rm(join(libraryDir, key), { force: true });
    await removeEmpty(libraryDir, dirname(key));
  }
  await writeTree(libraryDir, written);
}

/** Remove a folder and those around it, up to `root`, while they are empty. */
async function removeEmpty(root: string, folder: string): Promise<void> {
  for (let at = folder; at !== "."; at = dirname(at)) {
    try {
      await rmdir(join(root, at));
    } catch (error) {
      if (errorCode(error) === "ENOENT") continue;
      if (["ENOTEMPTY", "EEXIST"].includes(errorCode(error) ?? "")) return;
      throw error;
    }
  }
}
