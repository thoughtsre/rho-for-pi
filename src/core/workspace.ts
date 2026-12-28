import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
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

/** Resolves to no paths outside a repo or without Git, because Git is optional. */
async function gitPaths(
  cwd: string,
  options: string[],
  env: NodeJS.ProcessEnv = {},
): Promise<string[]> {
  const args = ["-C", cwd, "rev-parse", "--path-format=absolute", ...options];
  try {
    const { stdout } = await run("git", args, {
      env: {
        ...process.env,
        // Git sets these for hooks and aliases. They would override `cwd`.
        GIT_DIR: undefined,
        GIT_WORK_TREE: undefined,
        GIT_COMMON_DIR: undefined,
        ...env,
      },
    });
    return stdout.trimEnd().split("\n");
  } catch {
    return [];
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
      );
    }
  }
  // sbx reads PATH:TARGET as two paths, so a colon would change what is mounted.
  if (folder.includes(":")) {
    throw new UserError(
      `rho can't open ${folder}, because its path contains a colon.`,
    );
  }
}

function contains(outer: string, inner: string): boolean {
  const prefix = outer.endsWith(sep) ? outer : outer + sep;
  return inner === outer || inner.startsWith(prefix);
}
