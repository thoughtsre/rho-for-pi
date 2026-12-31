import { UserError } from "./errors.ts";
import { isObject, type JsonObject } from "./json.ts";

/** Pi settings that rho controls in another way, and why they can't be set. */
const REFUSED: Record<string, string> = {
  packages: 'List packages under "packages", next to "settings".',
  defaultProjectTrust: "The sandbox image sets it.",
  sessionDir: "rho looks for sessions in Pi's default folder.",
};

/** Parse the Pi settings in a profile or project. */
export function parseSettings(value: unknown): JsonObject {
  if (value === undefined) return {};
  if (!isObject(value)) throw new UserError("settings must be an object");
  for (const [name, reason] of Object.entries(REFUSED)) {
    if (Object.hasOwn(value, name)) {
      throw new UserError(`settings can't include ${name}. ${reason}`);
    }
  }
  return value;
}

/** Parse settings from the command line, such as `hideThinkingBlock=true`. */
export function parseSettingArgs(args: string[]): JsonObject {
  return Object.fromEntries(args.map(parseSettingArg));
}

function parseSettingArg(arg: string): [string, unknown] {
  const equals = arg.indexOf("=");
  if (equals < 1) {
    throw new UserError(
      `"${arg}" needs a setting and a value, such as defaultThinkingLevel=high.`,
    );
  }
  const name = arg.slice(0, equals);
  const value = arg.slice(equals + 1);
  if (name.includes(".")) {
    throw new UserError(
      `"${name}" is inside another setting, and a profile replaces each top-level setting as a whole. Give all of it as JSON, such as 'compaction={"enabled":false}'.`,
    );
  }
  try {
    return [name, JSON.parse(value)];
  } catch (error) {
    // Text needs no quotes, unless it was meant to be JSON.
    if (!/^\s*[{["]/.test(value)) return [name, value];
    throw new UserError(
      `The value of ${name} isn't valid JSON: ${(error as Error).message}`,
    );
  }
}

/** What a project adds to Pi's own setup in the sandbox. */
export interface PiSetup {
  settings: JsonObject;
  /** Package sources. Pi installs any that are missing when it starts. */
  packages: string[];
  /** Files that rho copied to folders it shares with Pi, such as `bin/x`. */
  files: string[];
  /** Entries for Pi's mcp.json, by the name of the server. */
  mcpServers: JsonObject;
}

/** What the last merge set, and what was there before. */
type Replaced = Record<string, { value: unknown; was?: unknown }>;

/** What the last merge did, so that the next one can undo it. */
interface MergeState {
  settings: Replaced;
  /** Missing in what an older rho wrote. */
  mcpServers?: Replaced;
  packages: string[];
  files: string[];
}

/**
 * Merge a project's setup into the Pi folder. This runs inside the sandbox as
 * text, so it can't use anything from outside the function.
 */
function merge(
  fs: typeof import("node:fs"),
  folder: string,
  wantedText: string,
): void {
  const stateFile = "rho-state.json";
  const read = (name: string) => {
    if (!fs.existsSync(`${folder}/${name}`)) return undefined;
    try {
      return JSON.parse(fs.readFileSync(`${folder}/${name}`, "utf8"));
    } catch (error) {
      throw new Error(`${folder}/${name}: ${(error as Error).message}`);
    }
  };
  const write = (name: string, data: unknown) => {
    const file = `${folder}/${name}`;
    fs.writeFileSync(`${file}.rho-tmp`, `${JSON.stringify(data, null, 2)}\n`);
    fs.renameSync(`${file}.rho-tmp`, file);
  };
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);

  const wanted: PiSetup = JSON.parse(wantedText);
  const last: MergeState = read(stateFile) ?? {
    settings: {},
    packages: [],
    files: [],
  };
  const next: MergeState = {
    settings: {},
    packages: wanted.packages,
    files: wanted.files,
  };
  /**
   * Undo what the last merge set in `target`, and set what is wanted now. With
   * `keepEdits`, a value that was changed inside the sandbox since then stays.
   */
  const mergeInto = (
    target: Record<string, unknown>,
    before: Replaced,
    entries: Record<string, unknown>,
    keepEdits: boolean,
  ): Replaced => {
    const set: Replaced = {};
    for (const [key, { value, was }] of Object.entries(before)) {
      if (Object.hasOwn(entries, key)) continue;
      if (keepEdits && !same(target[key], value)) continue;
      if (was === undefined) delete target[key];
      else target[key] = was;
    }
    for (const [key, value] of Object.entries(entries)) {
      const earlier = Object.hasOwn(before, key)
        ? before[key]
        : { was: target[key] };
      set[key] = { value, was: earlier?.was };
      target[key] = value;
    }
    return set;
  };

  const settings: Record<string, unknown> = read("settings.json") ?? {};
  const before = JSON.stringify(settings);
  next.settings = mergeInto(settings, last.settings, wanted.settings, true);

  const mcp: Record<string, unknown> = read("mcp.json") ?? {};
  const mcpBefore = JSON.stringify(mcp);
  // The image's entry for the gateway is in here too, and stays.
  const servers = (mcp.mcpServers ?? {}) as Record<string, unknown>;
  next.mcpServers = mergeInto(
    servers,
    last.mcpServers ?? {},
    wanted.mcpServers,
    false,
  );
  if (mcp.mcpServers || Object.keys(servers).length > 0) {
    mcp.mcpServers = servers;
  }

  const sourceOf = (entry: string | { source: string }) =>
    typeof entry === "string" ? entry : entry.source;
  const nameOf = (source: string) => source.replace(/^(npm:@?[^@]+)@.*$/, "$1");
  const names = wanted.packages.map(nameOf);
  const current = (settings.packages ?? []) as (string | { source: string })[];
  const kept = current.filter((entry) => {
    const source = sourceOf(entry);
    if (wanted.packages.includes(source)) return true;
    return !last.packages.includes(source) && !names.includes(nameOf(source));
  });
  const missing = wanted.packages.filter(
    (source) => !kept.some((entry) => sourceOf(entry) === source),
  );
  const packages = [...kept, ...missing];
  if (packages.length > 0) settings.packages = packages;
  else delete settings.packages;

  for (const file of last.files) {
    if (wanted.files.includes(file)) continue;
    fs.rmSync(`${folder}/${file}`, { recursive: true, force: true });
  }
  if (JSON.stringify(settings) !== before) write("settings.json", settings);
  if (JSON.stringify(mcp) !== mcpBefore) write("mcp.json", mcp);
  write(stateFile, next);
}

/** Run it with `node -e`, followed by Pi's folder and a PiSetup as JSON. */
export const MERGE_SCRIPT = `(${merge})(require("node:fs"), ...process.argv.slice(1));`;
