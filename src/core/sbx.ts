import { spawn } from "node:child_process";
import { UserError } from "./errors.ts";
import { isObject } from "./json.ts";
import type { StoredKey } from "./model-keys.ts";
import {
  type Diagnosis,
  PI_FOLDER,
  type RegisteredServer,
  type Sandboxes,
  type SandboxInfo,
  type SandboxServers,
} from "./sandbox.ts";
import {
  SESSION_MODEL_SCRIPT,
  SESSIONS_SCRIPT,
  sessionFolder,
  stripControl,
} from "./sessions.ts";
import { MERGE_SCRIPT } from "./settings.ts";

// Pinned by digest, because a version tag can be rebuilt with other contents.
export const PI_IMAGE =
  "docker.io/sbx/pi:1.12.0@sha256:80647ffa5b36b0b2a92e03441f965fd9f49e7631eb69926e6dfb00eee5a1463a";

/** More than this from a script that reads sessions means that something is wrong. */
const MAX_SESSIONS_OUTPUT = 1024 * 1024;

/** Enough for a status and any progress that sbx prints. */
const MAX_STATUS_OUTPUT = 10_000;

/** How long a server has to answer the sandbox, in seconds. */
const STATUS_TIMEOUT = "10";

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
    // By default, code in the sandbox can find and attach any MCP server that is
    // registered with sbx.
    const options = ["--skills=off", "--static-mcp", "none"];
    await capture(["create", "--name", name, ...options, PI_IMAGE, folder]);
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
  async start(name) {
    // sbx has no command for this, but starts a sandbox to run something in it.
    await capture(["exec", name, "true"]);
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
    await setRule("allow", name, host);
  },
  async blockNetwork(name, host) {
    await setRule("deny", name, host);
    if (!(await sbx.allowsNetwork(name, host))) return;
    throw new UserError(
      `Sandbox ${name} can still reach ${host}, although rho blocked it.`,
    );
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
  async diagnose() {
    // sbx starts its daemon when a command needs it, but diagnose only reports
    // that it isn't running. A launch lists the sandboxes first too.
    const list = await run(["ls", "--json"]);
    const args = ["diagnose", "--json"];
    // This prints its report even when it exits with an error.
    const result = await run(args);
    const diagnosis = parseDiagnosis(result.stdout);
    if (diagnosis) {
      if (list.code !== 0) {
        diagnosis.problems.unshift({
          status: "fail",
          name: "Listing sandboxes",
          message: oneLine(list.stderr) || `exit ${list.code}`,
          hint: "",
        });
      }
      return diagnosis;
    }
    // Leave out the unreadable report, because it can hold local paths.
    if (result.code !== 0) throw failure(args, { ...result, stdout: "" });
    throw new UserError("sbx diagnose printed a report that rho can't read.");
  },
  async allowsNetwork(name, host) {
    const args = ["policy", "check", "network", "--json", "--sandbox", name];
    // This exits with an error when the answer is no.
    const result = await run([...args, host]);
    const answer = parseJson(result.stdout);
    if (isObject(answer) && typeof answer.allowed === "boolean") {
      return answer.allowed;
    }
    if (result.code !== 0) throw failure(args, result);
    throw new UserError("sbx policy printed an answer that rho can't read.");
  },
  async httpStatus(name, url, placeholder) {
    const curl = ["curl", "--silent", "--max-time", STATUS_TIMEOUT];
    const output = ["--output", "/dev/null", "--write-out", "%{http_code}"];
    const key = placeholder
      ? ["--header", `Authorization: Bearer ${placeholder}`]
      : [];
    const args = ["exec", name, ...curl, ...key, ...output, url];
    const result = await run(args, MAX_STATUS_OUTPUT);
    // The sandbox is untrusted, so accept nothing but a status.
    const status = result.stdout.trim();
    if (/^\d{3}$/.test(status)) {
      // curl prints 000 if there was no answer, and exits with an error.
      return status === "000" ? undefined : Number(status);
    }
    if (result.code !== 0) throw failure(args, result);
    throw new UserError("The sandbox didn't report an HTTP status.");
  },
  async storedKeys() {
    return parseKeys(await capture(["secret", "ls", "--global", "--json"]));
  },
  async runInTerminal(args) {
    return (await start(args, "inherit")) === 0;
  },
  async removeKey(name) {
    await capture(["secret", "rm", name, "--force"]);
  },
  async registeredServers() {
    return parseServers(await capture(["mcp", "ls", "--json"]));
  },

  async serverHost(server) {
    const result = await run(["mcp", "inspect", server, "--json"]);
    return result.code === 0 ? parseServerHost(result.stdout) : undefined;
  },

  async removeServer(server) {
    await capture(["mcp", "rm", server, "--force"]);
  },

  async mcpServers(name) {
    return parseSandboxServers(await capture(["inspect", "--json", name]));
  },

  async attachServer(name, server) {
    await capture(["mcp", "load", server, "--sandbox", name]);
  },

  async detachServer(name, server) {
    await capture(["mcp", "unload", server, "--sandbox", name]);
  },

  async runPi(name, args, env = {}) {
    // Ctrl+C belongs to Pi while it is running, so it must not stop rho.
    const ignore = () => {};
    process.on("SIGINT", ignore);
    try {
      const variables = Object.entries(env).flatMap(([key, value]) => [
        "--env",
        `${key}=${value}`,
      ]);
      const session = ["run", "--name", name, ...variables, "--", ...args];
      return await start(session, "inherit");
    } finally {
      process.off("SIGINT", ignore);
    }
  },
};

/** Add a rule for one sandbox, and replace the opposite one if it has that. */
async function setRule(
  decision: "allow" | "deny",
  name: string,
  host: string,
): Promise<void> {
  const args = ["policy", decision, "network", "--sandbox", name, host];
  const result = await run(args);
  if (result.code === 0) return;
  const old = ["--force", "--sandbox", name, "--resource", host];
  const removed = await run(["policy", "rm", "network", ...old]);
  // Without an old rule, the first error is the one that explains the problem.
  if (removed.code !== 0) throw failure(args, result);
  await capture(args);
}

/** Leaves out the values, which `sbx` shows with most of the key hidden. */
export function parseKeys(json: string): StoredKey[] {
  const { secrets = [], custom_secrets: custom = [] } = JSON.parse(json) as {
    secrets?: { type?: string; name: string }[];
    custom_secrets?: { placeholder: string; targets?: string[] }[];
  };
  return [
    ...secrets
      .filter(({ type }) => type === "service")
      .map(({ name }) => ({ name, hosts: [] })),
    ...custom.map(({ placeholder, targets = [] }) => ({
      name: placeholder,
      hosts: targets,
    })),
  ];
}

export function parseList(json: string): SandboxInfo[] {
  const items = JSON.parse(json) as {
    name: string;
    status?: string;
    workspaces?: string[];
    last_used_at?: string;
  }[];
  return items.map((item) => ({
    name: item.name,
    mounts: item.workspaces ?? [],
    running: item.status === "running",
    ...(item.last_used_at && { lastUsed: item.last_used_at }),
  }));
}

const SERVER_STATUS: Record<string, RegisteredServer["status"]> = {
  ready: "ready",
  "needs-auth": "needs-login",
  "needs-secret": "needs-key",
};

/** Read the output of `sbx mcp ls`. */
export function parseServers(json: string): RegisteredServer[] {
  const items = parseJson(json);
  if (!Array.isArray(items)) {
    throw new UserError("sbx didn't list its MCP servers in a way rho knows.");
  }
  return items.filter(isObject).map(({ name, status, type }) => ({
    name: oneLine(name),
    status: SERVER_STATUS[String(status)] ?? "unknown",
    // Treat a type that rho doesn't know as the unsafe one.
    onHost: type !== "remote",
  }));
}

/**
 * Read the host from `sbx mcp inspect`. Leaves out the rest of the address, which
 * could hold a key.
 */
export function parseServerHost(json: string): string | undefined {
  const details = parseJson(json);
  const url = isObject(details) ? details.url : undefined;
  if (typeof url !== "string" || !URL.canParse(url)) return undefined;
  return new URL(url).host || undefined;
}

/** Read the MCP part of `sbx inspect`. */
export function parseSandboxServers(json: string): SandboxServers {
  const details = parseJson(json);
  const { mcp_mode: mode, mcp_servers: servers = [] } = isObject(details)
    ? details
    : {};
  if (servers !== null && !Array.isArray(servers)) {
    throw new UserError("sbx didn't list a sandbox's MCP servers as expected.");
  }
  // Without a mode that rho knows, assume the less safe one.
  return { open: mode !== "static", attached: (servers ?? []).map(String) };
}

/**
 * Read the report of `sbx diagnose`. Undefined if it isn't one. Leaves out each
 * check's `detail`, because it holds local paths.
 */
export function parseDiagnosis(json: string): Diagnosis | undefined {
  const report = parseJson(json);
  const checks = isObject(report) ? report.checks : undefined;
  if (!Array.isArray(checks) || checks.length === 0) return undefined;
  if (!checks.every(isObject)) return undefined;
  const passed = (id: string) =>
    checks.find((check) => check.id === id && check.status === "pass");
  const version = oneLine(passed("binary-version")?.message);
  return {
    version: version.replace(/^v/, "") || undefined,
    signedIn: passed("authentication") !== undefined,
    problems: checks
      .filter(({ status }) => status !== "pass" && status !== "skip")
      .map(({ id, name, status, message, hint }) => ({
        // A status that rho doesn't know could be a failure, so treat it as one.
        status: status === "warn" ? "warn" : "fail",
        name: oneLine(name) || oneLine(id) || "unnamed check",
        message: oneLine(message),
        hint: oneLine(hint),
      })),
  };
}

function oneLine(value: unknown): string {
  if (typeof value !== "string") return "";
  return stripControl(value.replace(/\s+/gu, " ")).trim();
}

/** Undefined if it isn't JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

interface Result {
  code: number;
  stdout: string;
  stderr: string;
}

/** Resolves to what sbx prints, and throws if it exits with an error. */
async function capture(args: string[], maxLength?: number): Promise<string> {
  const result = await run(args, maxLength);
  if (result.code !== 0) throw failure(args, result);
  return result.stdout;
}

function failure(args: string[], { code, stdout, stderr }: Result): UserError {
  // This can come from inside the sandbox, so keep escape codes out of it.
  const detail = (stderr || stdout).replace(/[^\P{C}\n]/gu, "").trim();
  return new UserError(`sbx ${args[0]} failed: ${detail || `exit ${code}`}`);
}

/** Runs sbx to its end. Stops it if it prints more than `maxLength`. */
async function run(
  args: string[],
  maxLength = Number.POSITIVE_INFINITY,
): Promise<Result> {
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
  return { code, stdout, stderr };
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
              "sbx-missing",
            )
          : error,
      );
    });
    child.on("close", (code) => resolve(code ?? 1));
  });
}
