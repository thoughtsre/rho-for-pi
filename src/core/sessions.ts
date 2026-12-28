import { UserError } from "./errors.ts";
import { isObject } from "./json.ts";
import {
  assertMounts,
  findTarget,
  type LaunchOptions,
  launch,
} from "./launch.ts";
import { sandboxName } from "./names.ts";
import { storagePaths } from "./paths.ts";
import type { SandboxInfo } from "./sandbox.ts";

/** How many sessions rho lists. */
const LATEST = 20;

/** The longest name or message that rho shows. */
const MAX_TEXT = 80;

export interface Session {
  id: string;
  /** The name that the user gave it in Pi. */
  name?: string;
  /** The first thing the user typed. */
  firstMessage?: string;
  /** When Pi last wrote to it. */
  modified: Date;
}

type Options = Omit<LaunchOptions, "piArgs" | "projectId" | "model">;

/** The latest sessions of the current workspace, newest first. */
export async function listSessions(
  options: Options & {
    /** Refuse a stopped sandbox instead of starting it. */
    noStart?: boolean | undefined;
  },
): Promise<Session[]> {
  const found = await findSandbox(options);
  if (!found) return [];
  const { sandbox, folder } = found;
  assertMounts(sandbox, folder);
  if (options.noStart && !sandbox.running) {
    throw new UserError(
      "The sandbox is stopped, and rho has to start it to read its sessions.",
      "sandbox-stopped",
    );
  }
  options.notify(
    sandbox.running
      ? "Reading sessions from the sandbox"
      : "Starting the sandbox to read its sessions",
  );
  const { sandboxes } = options;
  return parseSessions(
    await sandboxes.readSessions(sandbox.name, folder, LATEST),
    LATEST,
  );
}

/**
 * Run Pi with an earlier session of the current workspace, given its ID or the
 * start of it. Keeps the session's model. Resolves to Pi's exit code.
 */
export async function resume(
  options: Options & { sessionId: string },
): Promise<number> {
  const { sessionId, ...rest } = options;
  if (!isSessionId(sessionId)) {
    throw new UserError(
      `${JSON.stringify(sessionId)} isn't a session ID. Run "rho sessions" to see them.`,
    );
  }
  const found = await findSandbox(options);
  if (!found) {
    throw new UserError(
      "This workspace has no sandbox, so it has no sessions to resume.",
    );
  }
  const { sandbox, folder } = found;
  assertMounts(sandbox, folder);
  if (!sandbox.running) options.notify("Starting the sandbox");
  // rho has to name a model, and Pi would use that instead of the session's.
  const model = parseSessionModel(
    await options.sandboxes.readSessionModel(sandbox.name, folder, sessionId),
  );
  return launch({ ...rest, model, piArgs: ["--session", sessionId] });
}

async function findSandbox({
  cwd,
  home,
  sandboxes,
}: Options): Promise<{ sandbox: SandboxInfo; folder: string } | undefined> {
  const { projectsDir } = storagePaths(home);
  const { project, folder } = await findTarget(projectsDir, cwd);
  const name = sandboxName(project.id, folder);
  const sandbox = (await sandboxes.list()).find((s) => s.name === name);
  return sandbox && { sandbox, folder };
}

/** Pi's own rule for IDs. It takes anything ending in .jsonl as a file path. */
function isSessionId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    id.length <= 128 &&
    /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/.test(id) &&
    !id.endsWith(".jsonl")
  );
}

/**
 * Parse what SESSIONS_SCRIPT printed. Pi can change anything in the sandbox, so
 * this skips entries that make no sense, and cleans text for the terminal.
 */
export function parseSessions(json: string, limit: number): Session[] {
  let items: unknown;
  try {
    items = JSON.parse(json);
  } catch {
    // Handled below, like any other output that isn't a list.
  }
  if (!Array.isArray(items)) {
    throw new UserError("The sandbox didn't return a list of sessions.");
  }
  const sessions: Session[] = [];
  for (const item of items.slice(0, limit)) {
    if (!isObject(item) || !isSessionId(item.id)) continue;
    if (typeof item.modified !== "number") continue;
    const modified = new Date(item.modified);
    if (Number.isNaN(modified.getTime())) continue;
    const name = cleanText(item.name);
    const firstMessage = cleanText(item.firstMessage);
    sessions.push({
      id: item.id,
      ...(name && { name }),
      ...(firstMessage && { firstMessage }),
      modified,
    });
  }
  return sessions;
}

/**
 * Parse what SESSION_MODEL_SCRIPT printed, as Pi's `provider/id`. The result is
 * safe to print, but check it against models.json before using it.
 */
export function parseSessionModel(json: string): string | undefined {
  let model: unknown;
  try {
    model = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (!isObject(model)) return undefined;
  const { provider, modelId } = model;
  if (typeof provider !== "string" || typeof modelId !== "string") {
    return undefined;
  }
  const name = stripControl(`${provider}/${modelId}`);
  return name.length <= 500 ? name : undefined;
}

/**
 * Remove control characters, which could send escape codes to the terminal, and
 * invisible ones, which could reorder the text.
 */
export function stripControl(text: string): string {
  return text.replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, "");
}

/** One short line that is safe to print. */
function cleanText(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = stripControl(value.replace(/\s+/gu, " ")).trim();
  const characters = [...text];
  if (characters.length <= MAX_TEXT) return text;
  return `${characters.slice(0, MAX_TEXT - 1).join("")}…`;
}

/** The name of the folder where Pi keeps a workspace's sessions. */
export function sessionFolder(workspace: string): string {
  return `--${workspace.replace(/^\//, "").replace(/[/\\:]/g, "-")}--`;
}

/**
 * The session files in a folder, newest first. This runs inside the sandbox as
 * text, so it can't use anything from outside the function.
 */
function sessionFiles(
  fs: typeof import("node:fs"),
  folder: string,
): { path: string; modified: number }[] {
  const files: { path: string; modified: number }[] = [];
  for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
    const path = `${folder}/${name}`;
    const stats = fs.lstatSync(path, { throwIfNoEntry: false });
    if (name.endsWith(".jsonl") && stats?.isFile()) {
      files.push({ path, modified: stats.mtimeMs });
    }
  }
  return files.sort((a, b) => b.modified - a.modified);
}

/**
 * Print the latest sessions in a folder as JSON. This runs inside the sandbox
 * as text, so it can't use anything from outside the function.
 */
async function printSessions(
  fs: typeof import("node:fs"),
  readline: typeof import("node:readline"),
  listFiles: typeof sessionFiles,
  folder: string,
  limit: string,
): Promise<void> {
  const parse = (line: string) => {
    try {
      return JSON.parse(line);
    } catch {
      return undefined;
    }
  };
  // Keeps the output small. The host shortens it further.
  const shorten = (text: unknown) =>
    typeof text === "string" ? text.trim().slice(0, 500) : "";
  const textOf = (content: unknown) =>
    Array.isArray(content)
      ? content
          .filter((block) => block?.type === "text")
          .map((block) => block.text)
          .join(" ")
      : content;

  const read = async (path: string) => {
    let id: unknown;
    let name = "";
    let firstMessage = "";
    const input = fs.createReadStream(path, "utf8");
    for await (const line of readline.createInterface({ input })) {
      // Sessions can be large, so parse only the lines that matter.
      if (id && firstMessage && !line.includes('"session_info"')) continue;
      const entry = parse(line);
      if (!entry) continue;
      if (!id) {
        if (entry.type !== "session" || !entry.id) return undefined;
        id = entry.id;
      } else if (entry.type === "session_info") {
        // The latest name counts, and an empty one clears it.
        name = shorten(entry.name);
      } else if (entry.type === "message" && !firstMessage) {
        const { role, content } = entry.message ?? {};
        if (role === "user") firstMessage = shorten(textOf(content));
      }
    }
    return id ? { id, name, firstMessage } : undefined;
  };

  const sessions: object[] = [];
  for (const { path, modified } of listFiles(fs, folder)) {
    if (sessions.length === Number(limit)) break;
    // Skip a file that can't be read, as Pi does.
    const session = await read(path).catch(() => undefined);
    if (session) sessions.push({ ...session, modified });
  }
  process.stdout.write(JSON.stringify(sessions));
}

/** Run it with `node -e`, followed by the folder and how many to print. */
export const SESSIONS_SCRIPT = `(${printSessions})(require("node:fs"), require("node:readline"), ${sessionFiles}, ...process.argv.slice(1));`;

/**
 * Print the model that a session used last as JSON, or null. This runs inside
 * the sandbox as text, so it can't use anything from outside the function.
 */
async function printSessionModel(
  fs: typeof import("node:fs"),
  readline: typeof import("node:readline"),
  listFiles: typeof sessionFiles,
  folder: string,
  sessionId: string,
): Promise<void> {
  async function* entriesOf(path: string) {
    const input = fs.createReadStream(path, "utf8");
    try {
      for await (const line of readline.createInterface({ input })) {
        let entry: ReturnType<typeof JSON.parse>;
        try {
          entry = JSON.parse(line);
        } catch {
          continue;
        }
        if (entry) yield entry;
      }
    } finally {
      input.destroy();
    }
  }
  const idOf = async (path: string) => {
    for await (const { type, id } of entriesOf(path)) {
      return type === "session" && typeof id === "string" ? id : "";
    }
    return "";
  };

  // As in Pi, an exact ID wins over one that only starts the same.
  let file: string | undefined;
  for (const { path } of listFiles(fs, folder)) {
    const id = await idOf(path).catch(() => "");
    if (id.startsWith(sessionId)) file ??= path;
    if (id !== sessionId) continue;
    file = path;
    break;
  }

  // A session is a tree. The last entry is the end of the branch in use.
  const entries = new Map<unknown, { parent: unknown; model?: object }>();
  let current: unknown;
  for await (const entry of file ? entriesOf(file) : []) {
    const { type, id, parentId: parent, provider, modelId, message } = entry;
    if (type === "session" || !id) continue;
    current = id;
    if (type === "model_change") {
      entries.set(id, { parent, model: { provider, modelId } });
    } else if (type === "message" && message?.role === "assistant") {
      const model = { provider: message.provider, modelId: message.model };
      entries.set(id, { parent, model });
    } else {
      entries.set(id, { parent });
    }
  }
  let entry = entries.get(current);
  while (entry && !entry.model) {
    // Visit each entry once, in case the file has a loop.
    entries.delete(current);
    current = entry.parent;
    entry = entries.get(current);
  }
  process.stdout.write(JSON.stringify(entry?.model ?? null));
}

/** Run it with `node -e`, followed by the folder and the session's ID. */
export const SESSION_MODEL_SCRIPT = `(${printSessionModel})(require("node:fs"), require("node:readline"), ${sessionFiles}, ...process.argv.slice(1));`;
