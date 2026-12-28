import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createProject, findProject, listProjects } from "./project.ts";
import { git, tempHome } from "./test-helpers.ts";
import { findWorkspace } from "./workspace.ts";

let home: string;
let projects: string;

beforeEach(() => {
  home = tempHome();
  projects = join(home, ".config", "rho", "projects");
});
afterEach(() => rmSync(home, { recursive: true }));

function folder(...parts: string[]) {
  const path = join(home, ...parts);
  mkdirSync(path, { recursive: true });
  return path;
}

function repo(name: string) {
  const path = folder(name);
  git(path, "init", "-q");
  git(path, "commit", "-q", "--allow-empty", "-m", "x");
  return path;
}

const create = async (path: string) =>
  createProject(projects, await findWorkspace(path));
const find = async (path: string) =>
  (await findProject(projects, await findWorkspace(path)))?.id;

test("lists no projects before the first one is created", async () => {
  expect(await listProjects(projects)).toEqual([]);
});

test("lists created projects, and skips folders without a project.json", async () => {
  const a = await create(folder("a"));
  const b = await create(folder("b"));
  mkdirSync(join(projects, "leftover"));
  writeFileSync(join(projects, ".DS_Store"), "");
  expect(await listProjects(projects)).toEqual([a, b]);
});

test("marks a project whose folder is gone, and doesn't find it", async () => {
  await create(folder("a"));
  renameSync(join(home, "a"), join(home, "moved"));
  expect(await listProjects(projects)).toMatchObject([
    { folder: join(home, "a"), folderExists: false },
  ]);
  expect(await find(join(home, "moved"))).toBeUndefined();
});

test("finds a repo's project from a subfolder and from a worktree", async () => {
  const main = repo("main");
  git(main, "worktree", "add", "-q", join(home, "tree"));
  const { id } = await create(main);
  expect(await find(folder("main", "src"))).toBe(id);
  expect(await find(join(home, "tree"))).toBe(id);
  expect(await find(repo("other"))).toBeUndefined();
});

test("names the main repo folder when created from a worktree", async () => {
  const main = repo("main");
  git(main, "worktree", "add", "-q", join(home, "tree"));
  const project = await create(join(home, "tree"));
  expect(project.folder).toBe(main);
  expect(await find(main)).toBe(project.id);
});

test("supports the worktrees of a bare repo", async () => {
  const main = repo("main");
  git(home, "clone", "-q", "--bare", main, join(home, "bare"));
  git(join(home, "bare"), "worktree", "add", "-q", join(home, "tree"));
  const project = await create(join(home, "tree"));
  expect(project.folder).toBe(join(home, "bare"));
  expect(await find(join(home, "tree"))).toBe(project.id);
});

test("finds the nearest plain folder", async () => {
  const outer = await create(folder("research"));
  const inner = await create(folder("research", "llm"));
  expect(await find(folder("research", "notes", "old"))).toBe(outer.id);
  expect(await find(folder("research", "llm", "notes"))).toBe(inner.id);
  expect(await find(folder("elsewhere"))).toBeUndefined();
});

test("keeps a plain folder's project after git init", async () => {
  const { id } = await create(folder("notes"));
  git(join(home, "notes"), "init", "-q");
  expect(await find(join(home, "notes"))).toBe(id);
});

test("doesn't extend a plain folder's project to a repo around it", async () => {
  await create(folder("outer", "notes"));
  git(join(home, "outer"), "init", "-q");
  expect(await find(join(home, "outer"))).toBeUndefined();
});

test("doesn't use a plain folder's project for a repo inside it", async () => {
  await create(folder("research"));
  folder("research", "code");
  expect(await find(repo("research/code"))).toBeUndefined();
});

test("never overwrites a project.json", async () => {
  const path = folder("a");
  await create(path);
  await expect(create(path)).rejects.toThrow("already exists");
});

test.each([
  ["broken JSON", "{", "project.json"],
  ["null", "null", "schemaVersion"],
  ["another version", '{"schemaVersion":2}', "schemaVersion"],
  ["another ID", '{"schemaVersion":1,"id":"b"}', "id must be"],
  [
    "a relative folder",
    '{"schemaVersion":1,"id":"a","folder":"x"}',
    "absolute",
  ],
  [
    "an unpinned package",
    '{"schemaVersion":1,"id":"a","folder":"/x","packages":["npm:ms"]}',
    "exact version",
  ],
  [
    "a setting that rho controls",
    '{"schemaVersion":1,"id":"a","folder":"/x","settings":{"packages":[]}}',
    "can't include packages",
  ],
])("refuses a project.json with %s", async (_name, text, message) => {
  mkdirSync(join(projects, "a"), { recursive: true });
  writeFileSync(join(projects, "a", "project.json"), text);
  await expect(listProjects(projects)).rejects.toThrow(message);
});

test("reads a project.json from before profiles", async () => {
  mkdirSync(join(projects, "a"), { recursive: true });
  writeFileSync(
    join(projects, "a", "project.json"),
    '{"schemaVersion":1,"id":"a","folder":"/nowhere"}',
  );
  expect(await listProjects(projects)).toEqual([
    {
      id: "a",
      folder: "/nowhere",
      folderExists: false,
      dir: join(projects, "a"),
      packages: [],
      settings: {},
    },
  ]);
});
