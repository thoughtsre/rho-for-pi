import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { git, tempHome } from "./test-helpers.ts";
import {
  assertSafeToMount,
  findWorkspace,
  linkedWorktrees,
} from "./workspace.ts";

let home: string;

beforeEach(() => {
  home = tempHome();
});
afterEach(() => rmSync(home, { recursive: true }));

function folder(...parts: string[]) {
  const path = join(home, ...parts);
  mkdirSync(path, { recursive: true });
  return path;
}

test("uses a plain folder as it is", async () => {
  const notes = folder("research", "notes");
  const found = await findWorkspace(notes);
  expect(found).toEqual({
    folder: notes,
    gitCommonDir: undefined,
    linkedWorktree: false,
  });
});

test("uses the top of a Git repo from a subfolder", async () => {
  const sub = folder("repo", "src");
  git(join(home, "repo"), "init", "-q");
  const found = await findWorkspace(sub);
  expect(found).toMatchObject({
    folder: join(home, "repo"),
    linkedWorktree: false,
  });
});

test("gives a linked worktree its own folder but the same Git common directory", async () => {
  const repo = folder("repo");
  git(repo, "init", "-q");
  git(repo, "commit", "-q", "--allow-empty", "-m", "x");
  git(repo, "worktree", "add", "-q", join(home, "tree"));
  const main = await findWorkspace(repo);
  const tree = await findWorkspace(join(home, "tree"));
  expect(tree).toMatchObject({
    folder: join(home, "tree"),
    linkedWorktree: true,
  });
  expect(tree.gitCommonDir).toBe(main.gitCommonDir);
});

test("lists the worktrees of a normal repo and a bare repo", async () => {
  const repo = folder("repo");
  git(repo, "init", "-q");
  git(repo, "commit", "-q", "--allow-empty", "-m", "x");
  expect(await linkedWorktrees(repo)).toEqual([]);
  git(repo, "worktree", "add", "-q", join(home, "tree"));
  git(repo, "worktree", "add", "-q", join(home, "gone"));
  rmSync(join(home, "gone"), { recursive: true });
  const found = await linkedWorktrees(repo);
  expect(found.sort()).toEqual([join(home, "gone"), join(home, "tree")]);

  const bare = join(home, "bare.git");
  git(home, "clone", "-q", "--bare", repo, bare);
  git(bare, "worktree", "add", "-q", join(home, "bare-tree"));
  expect(await linkedWorktrees(bare)).toEqual([join(home, "bare-tree")]);
});

test("a plain folder has no worktrees, even inside a repo that has some", async () => {
  expect(await linkedWorktrees(folder("notes"))).toEqual([]);
  expect(await linkedWorktrees(join(home, "missing"))).toEqual([]);

  const repo = folder("repo");
  git(repo, "init", "-q");
  git(repo, "commit", "-q", "--allow-empty", "-m", "x");
  git(repo, "worktree", "add", "-q", join(home, "tree"));
  expect(await linkedWorktrees(folder("repo", "notes"))).toEqual([]);
});

test("follows a symlink to the real folder", async () => {
  const real = folder("real");
  symlinkSync(real, join(home, "link"));
  expect((await findWorkspace(join(home, "link"))).folder).toBe(real);
});

test.each([["."], [".config"], [".config/rho"], [".ssh"], [".pi/agent"]])(
  "refuses to mount ~/%s",
  async (path) => {
    await expect(assertSafeToMount(folder(path), home)).rejects.toThrow(
      "won't open",
    );
  },
);

test("refuses to mount the file system root", async () => {
  await expect(assertSafeToMount("/", home)).rejects.toThrow("won't open");
});

test("refuses a path that sbx would read as two paths", async () => {
  await expect(assertSafeToMount(folder("a:b"), home)).rejects.toThrow("colon");
});

test("ignores Git variables set by a hook or alias", async () => {
  const repo = folder("repo");
  const other = folder("other");
  git(repo, "init", "-q");
  git(other, "init", "-q");
  process.env.GIT_DIR = join(other, ".git");
  try {
    expect((await findWorkspace(repo)).folder).toBe(repo);
    expect((await findWorkspace(repo)).gitCommonDir).toBe(join(repo, ".git"));
  } finally {
    delete process.env.GIT_DIR;
  }
});
