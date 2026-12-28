import { constants } from "node:fs";
import {
  chmod,
  lstat,
  mkdir,
  readdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { errorCode, UserError } from "./errors.ts";

const SKIPPED = new Set([".git", "node_modules", ".DS_Store"]);

interface FileContent {
  data: Buffer;
  executable: boolean;
}

/** Files by their path below the root. A tree that is one file has the path "". */
export type FileTree = Map<string, FileContent>;

export type EntryKind = "file" | "folder" | "symlink" | "other";

/** What is at a path, without following a symlink there. */
export async function entryKind(path: string): Promise<EntryKind | undefined> {
  try {
    const stats = await lstat(path);
    if (stats.isSymbolicLink()) return "symlink";
    if (stats.isDirectory()) return "folder";
    return stats.isFile() ? "file" : "other";
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes(errorCode(error) ?? "")) {
      return undefined;
    }
    throw error;
  }
}

/** The names in a folder that aren't hidden, in order. Empty if it is missing. */
export async function listFolder(folder: string): Promise<string[]> {
  if ((await entryKind(folder)) !== "folder") return [];
  const names = await readdir(folder);
  return names.filter((name) => !name.startsWith(".")).sort();
}

/**
 * Read a file or folder to copy it. Refuses symlinks, which could lead anywhere,
 * and more than `maxBytes` in all.
 */
export async function readTree(
  root: string,
  maxBytes = Number.POSITIVE_INFINITY,
): Promise<FileTree> {
  const tree: FileTree = new Map();
  let bytes = 0;
  const visit = async (path: string, key: string): Promise<void> => {
    const kind = await entryKind(path);
    if (kind === "folder") {
      for (const name of (await readdir(path)).sort()) {
        if (SKIPPED.has(name)) continue;
        await visit(join(path, name), key ? `${key}/${name}` : name);
      }
    } else if (kind === "file") {
      // Count something for an empty file too, so that this limits their number.
      bytes += Math.max((await lstat(path)).size, 1000);
      if (bytes > maxBytes) {
        throw new UserError(`${root} has too much in it for rho to read.`);
      }
      tree.set(key, await readRegularFile(path));
    } else if (kind === "symlink") {
      throw new UserError(
        `${path} is a symlink, and rho doesn't follow those. Use the real file or folder instead.`,
      );
    } else {
      throw new UserError(`${path} isn't a file or folder.`);
    }
  };
  await visit(root, "");
  return tree;
}

/** Write a tree's files, replacing those that exist and leaving any others. */
export async function writeTree(root: string, tree: FileTree): Promise<void> {
  for (const [key, { data, executable }] of tree) {
    const path = key ? join(root, key) : root;
    await mkdir(dirname(path), { recursive: true });
    const { O_WRONLY, O_CREAT, O_TRUNC, O_NOFOLLOW } = constants;
    await writeFile(path, data, {
      flag: O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW,
    });
    await chmod(path, executable ? 0o755 : 0o644);
  }
}

export function sameTree(a: FileTree, b: FileTree): boolean {
  if (a.size !== b.size) return false;
  return [...a].every(([key, file]) => sameFile(file, b.get(key)));
}

/** The files that writing `tree` to `root` would change. */
export async function changedFiles(
  root: string,
  tree: FileTree,
): Promise<string[]> {
  const changed: string[] = [];
  for (const [key, file] of tree) {
    const path = key ? join(root, key) : root;
    if ((await entryKind(path)) === undefined) continue;
    if (!sameFile(file, await readRegularFile(path))) changed.push(path);
  }
  return changed;
}

/**
 * Refuse a path below `root` that has a symlink in it, or a file where a folder
 * is needed. Check this just before writing where the sandbox can write too.
 */
export async function assertPlainPath(
  root: string,
  parts: string[],
): Promise<void> {
  let path = root;
  for (const [i, part] of parts.entries()) {
    path = join(path, part);
    const kind = await entryKind(path);
    if (kind === undefined) return;
    if (kind === "symlink") {
      throw new UserError(
        `${path} is a symlink, so rho won't write there. Replace it with a real file or folder first.`,
      );
    }
    if (kind !== (i === parts.length - 1 ? "file" : "folder")) {
      throw new UserError(`${path} is in the way. Move it first.`);
    }
  }
}

function sameFile(a: FileContent, b: FileContent | undefined): boolean {
  return b?.executable === a.executable && b.data.equals(a.data);
}

async function readRegularFile(path: string): Promise<FileContent> {
  const { O_RDONLY, O_NOFOLLOW } = constants;
  const data = await readFile(path, { flag: O_RDONLY | O_NOFOLLOW });
  const { mode } = await lstat(path);
  return { data, executable: (mode & 0o100) !== 0 };
}
