import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";
import { basename, join, sep } from "node:path";
import { promisify } from "node:util";
import { UserError } from "./errors.ts";

const run = promisify(execFile);

export interface Workspace {
  /** The one host folder that the sandbox can see. */
  folder: string;
  sandboxName: string;
  /** Git doesn't work in the sandbox here, because the main .git isn't mounted. */
  linkedWorktree: boolean;
}

/** Find the folder to mount: the top of the Git repo or worktree, or `cwd` itself. */
export async function findWorkspace(
  cwd: string,
  home: string,
): Promise<Workspace> {
  const current = await realpath(cwd);
  const git = await gitInfo(current);
  const folder = git ? await realpath(git.top) : current;
  await assertSafeToMount(folder, home);
  return {
    folder,
    sandboxName: sandboxName(folder),
    linkedWorktree: git?.linkedWorktree ?? false,
  };
}

export function sandboxName(folder: string): string {
  const hash = createHash("sha256").update(folder).digest("hex").slice(0, 10);
  const slug = basename(folder)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 30)
    .replace(/^-+|-+$/g, "");
  return slug ? `rho-${slug}-${hash}` : `rho-${hash}`;
}

async function gitInfo(cwd: string) {
  try {
    const { stdout } = await run("git", [
      "-C",
      cwd,
      "rev-parse",
      "--path-format=absolute",
      "--show-toplevel",
      "--git-dir",
      "--git-common-dir",
    ]);
    const [top, gitDir, commonDir] = stdout.trimEnd().split("\n");
    if (!top) return undefined;
    return { top, linkedWorktree: gitDir !== commonDir };
  } catch {
    // Not a repo, or Git isn't installed. Git is optional.
    return undefined;
  }
}

async function assertSafeToMount(folder: string, home: string) {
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
