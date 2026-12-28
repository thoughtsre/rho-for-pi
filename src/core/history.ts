import { execFile } from "node:child_process";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { errorCode, UserError } from "./errors.ts";
import { entryKind } from "./files.ts";

const run = promisify(execFile);

const IGNORED = ["auth.json", "node_modules", ".DS_Store"];

/**
 * Change one of rho's own folders and commit the result to its Git repo. Edits
 * made by hand since the last commit are committed first, so none are lost.
 */
export async function withHistory<T>(
  folder: string,
  message: string,
  change: () => Promise<T>,
): Promise<T> {
  await mkdir(folder, { recursive: true });
  if ((await readdir(folder)).length > 0) {
    await commit(folder, "Save changes made by hand");
  }
  const result = await change();
  await commit(folder, message);
  return result;
}

async function commit(folder: string, message: string): Promise<void> {
  if (!(await entryKind(join(folder, ".git")))) {
    await git(folder, "init", "--quiet", "--template=");
  }
  await writeFile(join(folder, ".gitignore"), `${IGNORED.join("\n")}\n`, {
    flag: "wx",
  }).catch((error) => {
    if (errorCode(error) !== "EEXIST") throw error;
  });
  await assertNoNestedRepo(folder);
  // --force, because a resource can bring its own .gitignore.
  const exclude = IGNORED.flatMap((name) => [
    `:(exclude,glob)**/${name}`,
    `:(exclude,glob)**/${name}/**`,
  ]);
  await git(folder, "add", "--all", "--force", "--", ".", ...exclude);
  const staged = await git(folder, "diff", "--cached", "--shortstat");
  if (staged) await git(folder, "commit", "--quiet", "--message", message);
}

/** Git would record only the ID of a repo's commit, and none of its files. */
async function assertNoNestedRepo(folder: string, top = true): Promise<void> {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.name === ".git") {
      if (top) continue;
      throw new UserError(
        `${folder} is a Git repo of its own, so rho can't keep a history of its files. Delete its .git to continue.`,
      );
    }
    if (entry.isDirectory() && entry.name !== "node_modules") {
      await assertNoNestedRepo(join(folder, entry.name), false);
    }
  }
}

/** An environment for Git without the user's settings or a surrounding repo. */
export function gitEnvironment(): NodeJS.ProcessEnv {
  const inherited = Object.entries(process.env).filter(
    ([name]) => !name.startsWith("GIT_"),
  );
  return {
    ...Object.fromEntries(inherited),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
  };
}

/** Runs Git without the user's settings, so no hooks, signing or filters. */
async function git(folder: string, ...args: string[]): Promise<string> {
  const options = ["-C", folder, "-c", "core.hooksPath=/dev/null"];
  try {
    const { stdout } = await run("git", [...options, ...args], {
      env: {
        ...gitEnvironment(),
        GIT_DIR: join(folder, ".git"),
        GIT_WORK_TREE: folder,
        GIT_AUTHOR_NAME: "rho",
        GIT_AUTHOR_EMAIL: "rho@localhost",
        GIT_COMMITTER_NAME: "rho",
        GIT_COMMITTER_EMAIL: "rho@localhost",
      },
    });
    return stdout;
  } catch (error) {
    if (errorCode(error) === "ENOENT") {
      throw new UserError("rho needs Git to keep a history of its own files.");
    }
    const { stderr, message } = error as Error & { stderr?: string };
    throw new UserError(
      `Git failed in ${folder}: ${stderr?.trim() || message}`,
    );
  }
}
