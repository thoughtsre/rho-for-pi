import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { sandboxName } from "../core/names.ts";
import { fakeSandboxes, git, tempHome, write } from "../core/test-helpers.ts";
import { fakeUi } from "./fake-prompts.ts";
import { type Actions, createProgram } from "./program.ts";

let home: string;
let repo: string;
let dir: string;
let fake: ReturnType<typeof fakeSandboxes>;

beforeEach(() => {
  home = tempHome();
  repo = join(home, "repo");
  dir = join(home, ".config/rho/projects/app");
  fake = fakeSandboxes();
  mkdirSync(repo);
  write(
    dir,
    "project.json",
    JSON.stringify({
      schemaVersion: 1,
      id: "app",
      folder: repo,
      profile: "coding",
      packages: ["npm:@a/b@1.2.3"],
      settings: { theme: "dark" },
    }),
  );
  write(dir, "skills/commit/SKILL.md");
});
afterEach(() => rmSync(home, { recursive: true }));

/** Runs a command in the project's folder, without a terminal. */
async function rho(...args: string[]): Promise<string> {
  const { ui, printed, notified } = fakeUi();
  const program = createProgram("1.2.3", [], {} as Actions, {
    cwd: repo,
    home,
    sandboxes: fake.sandboxes,
    ui,
  });
  await program.parseAsync(["project", ...args], { from: "user" });
  return [...printed, ...notified].join("\n");
}

function addSandbox(running: boolean): string {
  const name = sandboxName("app", repo);
  fake.existing.push({ name, mounts: [repo], running });
  return name;
}

test("shows a project as text", async () => {
  const name = addSandbox(false);
  expect((await rho("show")).split("\n")).toEqual([
    "Project: app",
    `Folder: ${repo}`,
    "Last profile: coding",
    "Resources:",
    "  skills/commit",
    "Packages:",
    "  @a/b  1.2.3",
    "Models: every model that needs no API key",
    'Settings: {"theme":"dark"}',
    `Storage: ${dir}`,
    "Workspaces:",
    `  ${"FOLDER".padEnd(repo.length)}  ${"SANDBOX".padEnd(name.length)}  STATUS`,
    `  ${repo}  ${name}  stopped`,
  ]);
});

test("shows a project as JSON", async () => {
  const name = addSandbox(true);
  fake.attached.add(name);
  write(repo, ".pi/prompts/own.md");
  expect(JSON.parse(await rho("show", "app", "--json"))).toEqual({
    id: "app",
    folder: repo,
    folderExists: true,
    profile: "coding",
    dir,
    git: false,
    resources: ["skills/commit"],
    repoResources: ["prompts/own.md"],
    packages: ["npm:@a/b@1.2.3"],
    settings: { theme: "dark" },
    workspaces: [
      {
        ...{ folder: repo, folderExists: true, linkedWorktree: false },
        sandbox: { name, running: true, inUse: true },
      },
    ],
  });
});

test("keeps escape codes in a worktree's path out of the terminal", async () => {
  git(repo, "init", "-q");
  git(repo, "commit", "-q", "--allow-empty", "-m", "x");
  git(
    repo,
    "worktree",
    "add",
    "-q",
    "-b",
    "tree",
    join(home, "a\u001b[2Jb\u202ec"),
  );
  const cleaned = join(home, "a[2Jbc");
  expect(await rho("show")).toContain(`  ${cleaned}  none`);
  const { workspaces } = JSON.parse(await rho("show", "--json"));
  expect(workspaces[1].folder).toBe(cleaned);
});

test("moves a project to the folder that the user names", async () => {
  const moved = join(home, "moved");
  mkdirSync(moved);
  await expect(rho("move", "app", "../moved")).rejects.toThrow("still exists");
  rmSync(repo, { recursive: true });
  expect(JSON.parse(await rho("move", "app", "../moved", "--json"))).toEqual({
    id: "app",
    folder: moved,
  });
});

test("remove needs --yes without a terminal", async () => {
  const name = addSandbox(true);
  await expect(rho("remove")).rejects.toThrow("Use --yes to agree");
  expect(fake.calls).toEqual([]);
  expect(existsSync(dir)).toBe(true);

  expect(await rho("remove", "--yes")).toContain("Deleted project app");
  expect(fake.calls).toEqual([`remove ${name}`]);
  expect(existsSync(dir)).toBe(false);
  expect(existsSync(repo)).toBe(true);
});
