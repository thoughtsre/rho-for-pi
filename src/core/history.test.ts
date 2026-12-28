import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { withHistory } from "./history.ts";
import { git, tempHome, write } from "./test-helpers.ts";

let home: string;
let folder: string;

beforeEach(() => {
  home = tempHome();
  folder = join(home, "rho-data");
});
afterEach(() => rmSync(home, { recursive: true }));

const log = () => git(folder, "log", "--format=%s", "--reverse").trim();
const files = () => git(folder, "ls-files").trim().split("\n").sort().join(" ");

test("commits each change, and edits made by hand before it", async () => {
  await withHistory(folder, "First", async () => write(folder, "a", "1"));
  write(folder, "a", "2");
  await withHistory(folder, "Second", async () => write(folder, "a", "3"));
  await withHistory(folder, "Nothing", async () => {});
  expect(log().split("\n")).toEqual([
    "First",
    "Save changes made by hand",
    "Second",
  ]);
  expect(git(folder, "show", "HEAD~1:a")).toBe("2");
  expect(git(folder, "log", "-1", "--format=%an %ae")).toBe(
    "rho rho@localhost\n",
  );
});

test("ignores auth.json, but not what a resource ignores", async () => {
  await withHistory(folder, "Add", async () => {
    write(folder, "auth.json", "secret");
    write(folder, "skills/x/auth.json", "secret");
    write(folder, "extensions/x/node_modules/ms/index.js");
    write(folder, "skills/x/.gitignore", "*");
    write(folder, "skills/x/SKILL.md");
  });
  expect(files()).toBe(".gitignore skills/x/.gitignore skills/x/SKILL.md");
});

test("keeps working after the folder moves", async () => {
  await withHistory(folder, "Add", async () => write(folder, "a", "1"));
  expect(git(folder, "config", "--list", "--local")).not.toContain(folder);
});

test("doesn't use a repo around the folder", async () => {
  git(home, "init", "-q");
  await withHistory(folder, "Add", async () => write(folder, "a", "1"));
  expect(log()).toBe("Add");
  expect(git(home, "status", "--porcelain")).toContain("rho-data/");
});

test("doesn't run hooks", async () => {
  await withHistory(folder, "Add", async () => write(folder, "a", "1"));
  mkdirSync(join(folder, ".git", "hooks"), { recursive: true });
  const hook = join(folder, ".git", "hooks", "pre-commit");
  writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  await withHistory(folder, "Change", async () => write(folder, "a", "2"));
  expect(log()).toContain("Change");
});

test("refuses a nested repo before changing anything", async () => {
  write(folder, "skills/x/SKILL.md");
  git(join(folder, "skills", "x"), "init", "-q");
  let changed = false;
  await expect(
    withHistory(folder, "Change", async () => {
      changed = true;
    }),
  ).rejects.toThrow("Git repo of its own");
  expect(changed).toBe(false);
});
