import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { errorCode } from "./errors.ts";

const run = promisify(execFile);

/** What rho needs from the machine that it runs on. */
export interface Machine {
  /** As Node names it, such as `darwin`. */
  platform: string;
  appleSilicon: boolean;
  /** The version of Node that runs rho. */
  node: string;
  git: { version: string } | { error: string };
}

export async function readMachine(): Promise<Machine> {
  const [appleSilicon, git] = await Promise.all([isAppleSilicon(), readGit()]);
  const { platform, versions } = process;
  return { platform, appleSilicon, node: versions.node, git };
}

/** Unlike `process.arch`, this is also right for a Node that runs under Rosetta. */
async function isAppleSilicon(): Promise<boolean> {
  try {
    const { stdout } = await run("sysctl", ["-n", "hw.optional.arm64"]);
    return stdout.trim() === "1";
  } catch {
    return false;
  }
}

/** Runs Git, because macOS has a `git` that only works with Apple's tools. */
async function readGit(): Promise<Machine["git"]> {
  try {
    const { stdout } = await run("git", ["--version"]);
    return { version: stdout.trim().replace(/^git version /, "") };
  } catch (error) {
    if (errorCode(error) === "ENOENT") return { error: "Git isn't installed." };
    const { stderr, message } = error as Error & { stderr?: string };
    return { error: stderr?.trim() || message };
  }
}
