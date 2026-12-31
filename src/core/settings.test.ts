import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  MERGE_SCRIPT,
  type PiSetup,
  parseSettingArgs,
  parseSettings,
} from "./settings.ts";
import { tempHome, write } from "./test-helpers.ts";

const image = {
  $schema: "https://pi.dev/schemas/settings.schema.json",
  defaultProjectTrust: "always",
  hideThinkingBlock: false,
};

let folder: string;
beforeEach(() => {
  folder = tempHome();
  save(image);
});
afterEach(() => rmSync(folder, { recursive: true }));

const save = (settings: unknown) =>
  write(folder, "settings.json", JSON.stringify(settings));
const read = () =>
  JSON.parse(readFileSync(join(folder, "settings.json"), "utf8"));

/** Runs the script as the sandbox does, but on this machine. */
function merge(wanted: Partial<PiSetup> = {}) {
  const empty = { settings: {}, packages: [], files: [], mcpServers: {} };
  const setup = { ...empty, ...wanted };
  const args = ["-e", MERGE_SCRIPT, folder, JSON.stringify(setup)];
  execFileSync(process.execPath, args, { stdio: "pipe" });
  return read();
}

test("adds settings and packages, and keeps the image's own", () => {
  const wanted = {
    settings: { defaultThinkingLevel: "high" },
    packages: ["npm:ms@2.1.3"],
  };
  const merged = { ...image, ...wanted.settings, packages: wanted.packages };
  expect(merge(wanted)).toEqual(merged);
  expect(merge(wanted)).toEqual(merged);
});

test("takes back what it set, and restores what it replaced", () => {
  merge({
    settings: { hideThinkingBlock: true, theme: "dark" },
    packages: ["npm:ms@2.1.3"],
  });
  merge({ settings: { hideThinkingBlock: true } });
  expect(read()).toEqual({ ...image, hideThinkingBlock: true });
  expect(merge()).toEqual(image);
});

test("keeps what was changed or installed inside the sandbox", () => {
  merge({ settings: { theme: "dark" }, packages: ["npm:ms@2.1.3"] });
  save({
    ...read(),
    theme: "light",
    packages: ["npm:ms@2.1.3", "npm:own@1.0.0"],
  });
  expect(merge()).toEqual({
    ...image,
    theme: "light",
    packages: ["npm:own@1.0.0"],
  });
});

test("replaces a package's version, and keeps filters on the same one", () => {
  merge({ packages: ["npm:@a/b@1.0.0", "npm:ms@2.1.3"] });
  const filtered = { source: "npm:ms@2.1.3", skills: [] };
  save({ ...read(), packages: ["npm:@a/b@1.0.0", filtered] });
  const packages = ["npm:@a/b@1.1.0", "npm:ms@2.1.3"];
  expect(merge({ packages }).packages).toEqual([filtered, "npm:@a/b@1.1.0"]);
});

test("deletes files that rho copied earlier, and no others", () => {
  write(folder, "bin/fd");
  write(folder, "bin/test-slot");
  write(folder, "bin/other");
  merge({ files: ["bin/test-slot", "bin/other"] });
  merge({ files: ["bin/other"] });
  expect(existsSync(join(folder, "bin/test-slot"))).toBe(false);
  expect(existsSync(join(folder, "bin/other"))).toBe(true);
  expect(existsSync(join(folder, "bin/fd"))).toBe(true);
});

const GATEWAY = { "mcp-gateway": { url: "http://gateway/mcp" } };
const saveServers = (mcpServers: object) =>
  write(folder, "mcp.json", JSON.stringify({ mcpServers, other: 1 }));
const servers = () => {
  const file = JSON.parse(readFileSync(join(folder, "mcp.json"), "utf8"));
  expect(file.other).toBe(1);
  return file.mcpServers;
};

test("adds local servers, and keeps the gateway and Pi's own", () => {
  const own = { own: { command: "own" }, a: { command: "old" } };
  saveServers({ ...GATEWAY, ...own });
  const [a, b] = [{ command: "a" }, { command: "b" }];
  merge({ mcpServers: { a, b } });
  merge({ mcpServers: { a, b } });
  expect(servers()).toEqual({ ...GATEWAY, ...own, a, b });
  merge({ mcpServers: { a } });
  expect(servers()).toEqual({ ...GATEWAY, ...own, a });
  merge();
  expect(servers()).toEqual({ ...GATEWAY, ...own });
});

test("takes back a server even if Pi changed it", () => {
  saveServers(GATEWAY);
  merge({ mcpServers: { a: { command: "a" } } });
  saveServers({ ...GATEWAY, a: { command: "a", enabled: false } });
  merge();
  expect(servers()).toEqual(GATEWAY);
});

test("reads what an older rho recorded, and needs no mcp.json", () => {
  const state = { settings: {}, packages: [], files: [] };
  write(folder, "rho-state.json", JSON.stringify(state));
  merge();
  expect(existsSync(join(folder, "mcp.json"))).toBe(false);
  merge({ mcpServers: { a: { command: "a" } } });
  const file = readFileSync(join(folder, "mcp.json"), "utf8");
  expect(JSON.parse(file)).toEqual({ mcpServers: { a: { command: "a" } } });
});

test("works without a settings.json, and stops at a broken one", () => {
  rmSync(join(folder, "settings.json"));
  expect(merge({ settings: { theme: "dark" } })).toEqual({ theme: "dark" });
  write(folder, "settings.json", "{");
  expect(() => merge()).toThrow("settings.json");
});

test("refuses settings that rho depends on", () => {
  expect(() => parseSettings({ sessionDir: "/tmp" })).toThrow("sessionDir");
});

test("reads settings from the command line as JSON, or else as text", () => {
  const args = [
    "defaultThinkingLevel=high",
    "hideThinkingBlock=true",
    "retries=-1",
    'compaction={"enabled":false}',
    'quoted="5"',
    "url=http://a/?b=c",
    "empty=",
  ];
  expect(parseSettingArgs(args)).toEqual({
    defaultThinkingLevel: "high",
    hideThinkingBlock: true,
    retries: -1,
    compaction: { enabled: false },
    quoted: "5",
    url: "http://a/?b=c",
    empty: "",
  });
});

test.each([
  ["theme", "needs a setting and a value"],
  ["=dark", "needs a setting and a value"],
  ["compaction.enabled=false", `'compaction={"enabled":false}'`],
  ["compaction={enabled:false}", "compaction isn't valid JSON"],
  ["list=[1,", "list isn't valid JSON"],
  ['theme="dark', "theme isn't valid JSON"],
])("refuses the setting %s", (arg, message) => {
  expect(() => parseSettingArgs([arg])).toThrow(message);
});
