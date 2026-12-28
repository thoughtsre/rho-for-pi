import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { basename, dirname, join, sep } from "node:path";
import { promisify } from "node:util";
import { UserError } from "./errors.ts";

const run = promisify(execFile);

export interface Workspace {
  /** The top of the Git repo or worktree, or the current folder outside Git. */
  folder: string;
  /** The .git folder that all worktrees of a repo share. Undefined outside Git. */
  gitCommonDir: string | undefined;
  /** Git doesn't work in the sandbox here, because the main .git isn't mounted. */
  linkedWorktree: boolean;
}

export async function findWorkspace(cwd: string): Promise<Workspace> {
  const current = await realpath(cwd);
  const [top, gitDir, commonDir] = await gitPaths(current, [
    "--show-toplevel",
    "--git-dir",
    "--git-common-dir",
  ]);
  if (!top || !commonDir) {
    return { folder: current, gitCommonDir: undefined, linkedWorktree: false };
  }
  return {
    folder: await realpath(top),
    gitCommonDir: await realpath(commonDir),
    linkedWorktree: gitDir !== commonDir,
  };
}

/** The common directory of the repo in `folder`, ignoring any repo around it. */
export async function gitCommonDir(
  folder: string,
): Promise<string | undefined> {
  const [commonDir] = await gitPaths(folder, ["--git-common-dir"], {
    GIT_CEILING_DIRECTORIES: dirname(folder),
  });
  return commonDir && realpath(commonDir);
}

/**
 * The worktrees linked to the repo in `folder`, ignoring any repo around it.
 * Some may no longer exist. The sandbox can write to .git, so only show these.
 */
export async function linkedWorktrees(folder: string): Promise<string[]> {
  const output = await git(folder, ["worktree", "list", "--porcelain"], {
    GIT_CEILING_DIRECTORIES: dirname(folder),
  });
  const prefix = "worktree ";
  const paths = (output ?? "")
    .split("\n")
    .filter((line) => line.startsWith(prefix))
    .map((line) => line.slice(prefix.length));
  // The first is the main folder, or the bare repo.
  return Promise.all(
    paths.slice(1).map((path) => realpath(path).catch(() => path)),
  );
}

/** Resolves to no paths outside a repo or without Git. */
async function gitPaths(
  cwd: string,
  options: string[],
  env?: NodeJS.ProcessEnv,
): Promise<string[]> {
  const args = ["rev-parse", "--path-format=absolute", ...options];
  const output = await git(cwd, args, env);
  return output?.trimEnd().split("\n") ?? [];
}

/** Undefined if Git fails, such as outside a repo. Git is optional. */
async function git(
  cwd: string,
  args: string[],
  env: NodeJS.ProcessEnv = {},
): Promise<string | undefined> {
  try {
    const { stdout } = await run("git", ["-C", cwd, ...args], {
      env: {
        ...process.env,
        // Git sets these for hooks and aliases. They would override `cwd`.
        GIT_DIR: undefined,
        GIT_WORK_TREE: undefined,
        GIT_COMMON_DIR: undefined,
        ...env,
      },
    });
    return stdout;
  } catch {
    return undefined;
  }
}

export async function assertSafeToMount(
  folder: string,
  home: string,
): Promise<void> {
  const realHome = await realpath(home);
  for (const name of [".ssh", ".pi", join(".config", "rho")]) {
    const secret = join(realHome, name);
    if (contains(folder, secret) || contains(secret, folder)) {
      throw new UserError(
        `rho won't open ${folder}, because the sandbox could then reach ${secret}. Use a project folder instead.`,
        "unsafe-folder",
      );
    }
  }
  // sbx reads PATH:TARGET as two paths, so a colon would change what is mounted.
  if (folder.includes(":")) {
    throw new UserError(
      `rho can't open ${folder}, because its path contains a colon.`,
      "unsafe-folder",
    );
  }
}

/** The main repo folder, or the plain folder, that a workspace belongs to. */
export function projectFolder(workspace: Workspace): string {
  const { folder, gitCommonDir, linkedWorktree } = workspace;
  if (!linkedWorktree || !gitCommonDir) return folder;
  // A bare repo has no main folder, so its own folder stands in for one.
  return basename(gitCommonDir) === ".git"
    ? dirname(gitCommonDir)
    : gitCommonDir;
}

function contains(outer: string, inner: string): boolean {
  const prefix = outer.endsWith(sep) ? outer : outer + sep;
  return inner === outer || inner.startsWith(prefix);
}
