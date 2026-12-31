import { basename, join } from "node:path";
import { UserError } from "./errors.ts";
import { listFolder } from "./files.ts";
import { isObject, type JsonObject, readJson } from "./json.ts";
import {
  isPinned,
  LOCAL_SERVER_FOLDER,
  type PackageSource,
} from "./resources.ts";
import { assertKeyName, looksSecret } from "./service-names.ts";

/** An MCP server that Pi starts in the sandbox, as Pi's mcp.json has it. */
export interface LocalServer extends JsonObject {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

/** What the image calls the servers that `sbx` connects to. */
const GATEWAY = "mcp-gateway";

/** Runners that would download whatever version is current. */
const RUNNERS = ["npx", "bunx", "uvx"];

/** The options of those that name a package, instead of the first argument. */
const PACKAGE_OPTIONS = ["-p", "--package", "--from"];

/** The local servers in a project's folder, by name. */
export async function readLocalServers(
  dir: string,
): Promise<Record<string, LocalServer>> {
  const folder = join(dir, LOCAL_SERVER_FOLDER);
  const servers: Record<string, LocalServer> = {};
  for (const file of await listFolder(folder)) {
    servers[serverName(file)] = await readLocalServer(join(folder, file));
  }
  return servers;
}

/**
 * A server from an npm package, with an exact version. It gets these variables
 * from the sandbox.
 */
export function packageServer(
  { name, version }: Pick<PackageSource, "name" | "version">,
  variables: string[],
): LocalServer {
  variables.forEach(assertKeyName);
  const env = variables.map((name) => [name, `$\{${name}}`]);
  return parseLocalServer({
    command: "npx",
    args: ["-y", `${name}@${version}`],
    ...(env.length > 0 && { env: Object.fromEntries(env) }),
  });
}

/** Refuse a name that a local server can't have. */
export function assertLocalServerName(name: string): void {
  if (!/^[A-Za-z0-9_-]+$/.test(name)) {
    throw new UserError(
      "the name of a server can have only letters, digits, dashes and underscores",
    );
  }
  // Pi takes a dash and an underscore for the same.
  if (name.toLowerCase().replaceAll("_", "-") === GATEWAY) {
    throw new UserError(`${GATEWAY} is the sandbox's own server`);
  }
}

/** Read and check the file of one local server. */
export async function readLocalServer(path: string): Promise<LocalServer> {
  try {
    assertLocalServerName(serverName(basename(path)));
    return parseLocalServer(await readJson(path));
  } catch (error) {
    if (!(error instanceof UserError) || error.message.startsWith(path)) {
      throw error;
    }
    throw new UserError(`${path}: ${error.message}`);
  }
}

function serverName(file: string): string {
  return file.replace(/\.json$/, "");
}

export function parseLocalServer(data: unknown): LocalServer {
  if (!isObject(data)) throw new UserError("a local MCP server is an object");
  if ("url" in data) {
    throw new UserError(
      'a server with a url is a remote one. Register it with "rho mcp add", so that its key or login stays outside the sandbox',
    );
  }
  if (isObject(data.mcpServers)) {
    throw new UserError(
      "give one server's own entry, without mcpServers and its name around it",
    );
  }
  const { command, args = [], env = {} } = data;
  if (typeof command !== "string" || command.trim() === "") {
    throw new UserError("a local MCP server needs a command");
  }
  if (!Array.isArray(args) || !args.every((arg) => typeof arg === "string")) {
    throw new UserError("args must be a list of texts");
  }
  if (!isObject(env)) throw new UserError("env must be an object");
  for (const [name, value] of Object.entries(env)) {
    if (typeof value !== "string") {
      throw new UserError(`the value of ${name} in env must be a text`);
    }
    checkValue(name, value);
  }
  assertPinned(basename(command), args);
  return data as LocalServer;
}

/** Refuse what could be a real key, and references that Pi can't resolve. */
function checkValue(name: string, value: string): void {
  const references = [...value.matchAll(/\$\{([^}]*)\}/g)];
  for (const [text, variable = ""] of references) {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(variable)) continue;
    throw new UserError(
      `${name} has ${text}, but Pi only replaces plain names such as \${LOG_LEVEL}`,
    );
  }
  if (references.length > 0 || value === "" || !looksSecret(name)) return;
  // Don't repeat the value.
  throw new UserError(
    `${name} looks like a key, so its value can't be here. Use "\${${name}}", and add the key with "rho key add"`,
  );
}

/** Refuse a package that could change without the user knowing. */
function assertPinned(command: string, args: string[]): void {
  if (!RUNNERS.includes(command)) return;
  const packages: string[] = [];
  let named = false;
  for (let i = 0; i < args.length; i++) {
    const [option = "", ...value] = (args[i] ?? "").split("=");
    if (PACKAGE_OPTIONS.includes(option) || option === "--with") {
      const text = value.length > 0 ? value.join("=") : args[++i];
      packages.push(text ?? "");
      named ||= option !== "--with";
    } else if (!option.startsWith("-")) {
      // After a named package, this is one of its commands.
      if (!named) packages.push(args[i] ?? "");
      break;
    }
  }
  const isExact = command === "uvx" ? isPinnedPython : isPinned;
  const loose = packages.find((item) => !isExact(item));
  if (loose === undefined && packages.length > 0) return;
  const example = command === "uvx" ? "my-server==1.2.3" : "my-server@1.2.3";
  throw new UserError(
    `${command} needs a package with an exact version, such as ${example}${loose ? `, and not ${JSON.stringify(loose)}` : ""}`,
  );
}

function isPinnedPython(text: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*(\[[A-Za-z0-9,._-]+\])?(==|@)\d+(\.\d+)+[A-Za-z0-9.+!-]*$/.test(
    text,
  );
}

/** Variables that every sandbox has. */
const ALWAYS_SET = ["HOME", "PATH"];

/** The variables that a server's `env` refers to. */
export function neededVariables({ env = {} }: LocalServer): string[] {
  const names = Object.values(env).flatMap((value) =>
    [...value.matchAll(/\$\{([^}]*)\}/g)].map(([, name = ""]) => name),
  );
  return [...new Set(names)].filter((name) => !ALWAYS_SET.includes(name));
}
