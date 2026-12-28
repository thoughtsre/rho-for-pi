import { spawn } from "node:child_process";
import { UserError } from "./errors.ts";
import { PI_FOLDER, type Sandboxes, type SandboxInfo } from "./sandbox.ts";
import { MERGE_SCRIPT } from "./settings.ts";

// Pinned by digest, because a version tag can be rebuilt with other contents.
const PI_IMAGE =
  "docker.io/sbx/pi:1.12.0@sha256:80647ffa5b36b0b2a92e03441f965fd9f49e7631eb69926e6dfb00eee5a1463a";

/** Deletes each path, and creates the folder that it goes in. */
const MAKE_ROOM = `set -e
for path; do
  rm -rf -- "$path"
  install -d -o agent -g agent -- "$(dirname -- "$path")"
done`;

/** Runs sandboxes with Docker's `sbx` command. */
export const sbx: Sandboxes = {
  async list() {
    return parseList(await capture(["ls", "--json"]));
  },
  async create(name, folder) {
    await capture(["create", "--name", name, "--skills=off", PI_IMAGE, folder]);
  },
  async replace(name, copies) {
    const asRoot = ["exec", "-u", "root", name];
    const targets = copies.map(({ to }) => to);
    // sbx would put a folder inside an existing one instead of replacing it.
    await capture([...asRoot, "sh", "-c", MAKE_ROOM, "sh", ...targets]);
    for (const { from, to } of copies) {
      await capture(["cp", from, `${name}:${to}`]);
    }
    // sbx keeps the host's owner and permissions, so Pi might not have access.
    await capture([...asRoot, "chown", "-hR", "agent:agent", ...targets]);
  },
  async mergeSettings(name, wanted) {
    const args = [PI_FOLDER, JSON.stringify(wanted)];
    await capture(["exec", name, "node", "-e", MERGE_SCRIPT, ...args]);
  },
  async allowNetwork(name, host) {
    await capture(["policy", "allow", "network", "--sandbox", name, host]);
  },
  async runPi(name, args) {
    // Ctrl+C belongs to Pi while it is running, so it must not stop rho.
    const ignore = () => {};
    process.on("SIGINT", ignore);
    try {
      return await start(["run", "--name", name, "--", ...args], "inherit");
    } finally {
      process.off("SIGINT", ignore);
    }
  },
};

export function parseList(json: string): SandboxInfo[] {
  const items = JSON.parse(json) as { name: string; workspaces?: string[] }[];
  return items.map((item) => ({
    name: item.name,
    mounts: item.workspaces ?? [],
  }));
}

async function capture(args: string[]): Promise<string> {
  let stdout = "";
  let stderr = "";
  const code = await start(args, "pipe", (stream, text) => {
    if (stream === "stdout") stdout += text;
    else stderr += text;
  });
  if (code !== 0) {
    const detail = (stderr || stdout).trim();
    throw new UserError(`sbx ${args[0]} failed: ${detail || `exit ${code}`}`);
  }
  return stdout;
}

function start(
  args: string[],
  output: "inherit" | "pipe",
  onText?: (stream: "stdout" | "stderr", text: string) => void,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn("sbx", args, {
      stdio: [output === "inherit" ? "inherit" : "ignore", output, output],
    });
    child.stdout?.setEncoding("utf8").on("data", (t) => onText?.("stdout", t));
    child.stderr?.setEncoding("utf8").on("data", (t) => onText?.("stderr", t));
    child.on("error", (error: NodeJS.ErrnoException) => {
      reject(
        error.code === "ENOENT"
          ? new UserError(
              "sbx isn't installed. See https://docs.docker.com/sandboxes-cli/install/",
            )
          : error,
      );
    });
    child.on("close", (code) => resolve(code ?? 1));
  });
}
