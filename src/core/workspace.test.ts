import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { findWorkspace, sandboxName } from "./workspace.ts";

let home: string;

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "rho-test-")));
});
afterEach(() => rmSync(home, { recursive: true }));

function folder(...parts: string[]) {
  const path = join(home, ...parts);
  mkdirSync(path, { recursive: true });
  return path;
}

function git(cwd: string, ...args: string[]) {
  execFileSync("git", [
    "-C",
    cwd,
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@example.com",
    ...args,
  ]);
}

test("uses a plain folder as it is", async () => {
  const notes = folder("research", "notes");
  const found = await findWorkspace(notes, home);
  expect(found).toMatchObject({ folder: notes, linkedWorktree: false });
});

test("uses the top of a Git repo from a subfolder", async () => {
  const sub = folder("repo", "src");
  git(join(home, "repo"), "init", "-q");
  const found = await findWorkspace(sub, home);
  expect(found).toMatchObject({
    folder: join(home, "repo"),
    linkedWorktree: false,
  });
});

test("gives a linked worktree its own folder and sandbox", async () => {
  const repo = folder("repo");
  git(repo, "init", "-q");
  git(repo, "commit", "-q", "--allow-empty", "-m", "x");
  git(repo, "worktree", "add", "-q", join(home, "tree"));
  const main = await findWorkspace(repo, home);
  const tree = await findWorkspace(join(home, "tree"), home);
  expect(tree).toMatchObject({
    folder: join(home, "tree"),
    linkedWorktree: true,
  });
  expect(tree.sandboxName).not.toBe(main.sandboxName);
});

test("follows a symlink to the real folder", async () => {
  const real = folder("real");
  symlinkSync(real, join(home, "link"));
  expect((await findWorkspace(join(home, "link"), home)).folder).toBe(real);
});

test.each([["."], [".config"], [".config/rho"], [".ssh"], [".pi/agent"]])(
  "refuses to mount ~/%s",
  async (path) => {
    await expect(findWorkspace(folder(path), home)).rejects.toThrow(
      "won't open",
    );
  },
);

test("refuses to mount the file system root", async () => {
  await expect(findWorkspace("/", home)).rejects.toThrow("won't open");
});

test("refuses a path that sbx would read as two paths", async () => {
  await expect(findWorkspace(folder("a:b"), home)).rejects.toThrow("colon");
});

test("makes sandbox names that sbx accepts", () => {
  for (const path of [
    "/a/My App!",
    "/a/日本",
    "/a/-x-",
    `/a/${"y".repeat(99)}`,
  ]) {
    expect(sandboxName(path)).toMatch(/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/);
  }
  expect(sandboxName("/a/app")).not.toBe(sandboxName("/b/app"));
});
