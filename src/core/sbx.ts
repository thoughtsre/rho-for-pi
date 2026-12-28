import { spawn } from "node:child_process";
import { UserError } from "./errors.ts";
import { PI_FOLDER, type Sandboxes, type SandboxInfo } from "./sandbox.ts";
import {
  SESSION_MODEL_SCRIPT,
  SESSIONS_SCRIPT,
  sessionFolder,
} from "./sessions.ts";
import { MERGE_SCRIPT } from "./settings.ts";

// Pinned by digest, because a version tag can be rebuilt with other contents.
const PI_IMAGE =
  "docker.io/sbx/pi:1.12.0@sha256:80647ffa5b36b0b2a92e03441f965fd9f49e7631eb69926e6dfb00eee5a1463a";

/** More than this from a script that reads sessions means that something is wrong. */
const MAX_SESSIONS_OUTPUT = 1024 * 1024;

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
  async remove(name) {
    // rho has asked already, and sbx can't ask without a terminal.
    await capture(["rm", "--force", name]);
  },
  async inUse(name) {
    const details = JSON.parse(await capture(["inspect", "--json", name])) as {
      sessions?: number;
    };
    return (details.sessions ?? 0) > 0;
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
  readSessions(name, workspace, limit) {
    const folder = `${PI_FOLDER}/sessions/${sessionFolder(workspace)}`;
    const script = ["node", "-e", SESSIONS_SCRIPT, folder, String(limit)];
    return capture(["exec", name, ...script], MAX_SESSIONS_OUTPUT);
  },
  readSessionModel(name, workspace, sessionId) {
    const folder = `${PI_FOLDER}/sessions/${sessionFolder(workspace)}`;
    const script = ["node", "-e", SESSION_MODEL_SCRIPT, folder, sessionId];
    return capture(["exec", name, ...script], MAX_SESSIONS_OUTPUT);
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
  const items = JSON.parse(json) as {
    name: string;
    status?: string;
    workspaces?: string[];
  }[];
  return items.map((item) => ({
    name: item.name,
    mounts: item.workspaces ?? [],
    running: item.status === "running",
  }));
}

/** Resolves to what sbx prints. Stops it if that is more than `maxLength`. */
async function capture(
  args: string[],
  maxLength = Number.POSITIVE_INFINITY,
): Promise<string> {
  let stdout = "";
  let stderr = "";
  const code = await start(args, "pipe", (stream, text) => {
    if (stream === "stdout") stdout += text;
    else stderr += text;
    return stdout.length + stderr.length <= maxLength;
  });
  if (stdout.length + stderr.length > maxLength) {
    throw new UserError(`sbx ${args[0]} was stopped: it printed too much.`);
  }
  if (code !== 0) {
    // This can come from inside the sandbox, so keep escape codes out of it.
    const detail = (stderr || stdout).replace(/[^\P{C}\n]/gu, "").trim();
    throw new UserError(`sbx ${args[0]} failed: ${detail || `exit ${code}`}`);
  }
  return stdout;
}

/** Resolves to the exit code. Stops sbx if `onText` returns false. */
function start(
  args: string[],
  output: "inherit" | "pipe",
  onText?: (stream: "stdout" | "stderr", text: string) => boolean,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn("sbx", args, {
      stdio: [output === "inherit" ? "inherit" : "ignore", output, output],
    });
    for (const stream of ["stdout", "stderr"] as const) {
      child[stream]?.setEncoding("utf8").on("data", (text: string) => {
        if (onText?.(stream, text) === false) child.kill();
      });
    }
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
