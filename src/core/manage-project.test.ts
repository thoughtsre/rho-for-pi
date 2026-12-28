import {
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { UserError } from "./errors.ts";
import { init } from "./init.ts";
import { launch } from "./launch.ts";
import { moveProject, removeProject, showProject } from "./manage-project.ts";
import { storagePaths } from "./paths.ts";
import { listProjects } from "./project.ts";
import { fakeSandboxes, git, tempHome, write } from "./test-helpers.ts";

let home: string;
let repo: string;
let tree: string;
let fake: ReturnType<typeof fakeSandboxes>;
let messages: string[];
let questions: string[];
let answer: boolean;

beforeEach(() => {
  home = tempHome();
  repo = join(home, "repo");
  tree = join(home, "tree");
  fake = fakeSandboxes();
  messages = [];
  questions = [];
  answer = true;
});
afterEach(() => rmSync(home, { recursive: true }));

const options = (cwd: string, projectId?: string) => ({
  cwd,
  home,
  projectId,
  sandboxes: fake.sandboxes,
  notify: (message: string) => messages.push(message),
  confirm: async (question: string) => {
    questions.push(question);
    return answer;
  },
});

/** Makes a folder a project with a sandbox. Resolves to the project's ID. */
async function addProject(folder: string): Promise<string> {
  mkdirSync(folder, { recursive: true });
  await init(options(folder));
  fake.calls.length = 0;
  messages.length = 0;
  const projects = await listProjects(storagePaths(home).projectsDir);
  return projects.find((project) => project.folder === folder)?.id ?? "";
}

/** A repo with one linked worktree, which has no sandbox yet. */
async function addRepo(): Promise<string> {
  mkdirSync(repo);
  git(repo, "init", "-q");
  git(repo, "commit", "-q", "--allow-empty", "-m", "x");
  git(repo, "worktree", "add", "-q", tree);
  return addProject(repo);
}

async function launchIn(folder: string): Promise<void> {
  await launch({ ...options(folder), piArgs: [] });
  fake.calls.length = 0;
  messages.length = 0;
}

const projectDir = (id: string) => join(storagePaths(home).projectsDir, id);

test("shows a project from its worktree, which may have no sandbox", async () => {
  const id = await addRepo();
  write(projectDir(id), "skills/commit/SKILL.md");
  const found = await showProject(options(tree));
  expect(found.project.id).toBe(id);
  expect(found.resources).toEqual(["skills/commit"]);
  expect(found.workspaces).toEqual([
    {
      folder: repo,
      folderExists: true,
      linkedWorktree: false,
      sandbox: { name: fake.existing[0]?.name, running: true, inUse: false },
    },
    { folder: tree, folderExists: true, linkedWorktree: true },
  ]);
  expect(found.git).toBe(true);
  expect(fake.calls).toEqual([]);
});

test("shows a deleted worktree once while it still has a sandbox", async () => {
  await addRepo();
  await launchIn(tree);
  rmSync(tree, { recursive: true });
  const gone = {
    folder: tree,
    folderExists: false,
    sandbox: { name: fake.existing[1]?.name },
  };
  const before = await showProject(options(repo));
  expect(before.workspaces).toMatchObject([{ folder: repo }, gone]);
  git(repo, "worktree", "prune");
  const after = await showProject(options(repo));
  expect(after.workspaces).toMatchObject([{ folder: repo }, gone]);
});

test("leaves out a bare repo's own folder", async () => {
  await addRepo();
  const bare = join(home, "bare.git");
  const bareTree = join(home, "bare-tree");
  git(home, "clone", "-q", "--bare", repo, bare);
  git(bare, "worktree", "add", "-q", bareTree);
  await init(options(bareTree));
  const { project, workspaces } = await showProject(options(bareTree));
  expect(project.folder).toBe(bare);
  expect(workspaces.map(({ folder }) => folder)).toEqual([bareTree]);
});

test("shows and removes a project whose folder is gone, by ID", async () => {
  const notes = join(home, "notes");
  const id = await addProject(notes);
  rmSync(notes, { recursive: true });
  const found = await showProject(options(home, id));
  expect(found.project.folderExists).toBe(false);
  expect(found.workspaces).toMatchObject([
    { folder: notes, folderExists: false, sandbox: { running: true } },
  ]);
  await removeProject(options(home, id));
  expect(questions[0]).not.toContain("stays as it is");
  expect(fake.existing).toEqual([]);
  expect(existsSync(projectDir(id))).toBe(false);
});

test("removes only the project's own sandboxes and storage", async () => {
  const id = await addRepo();
  await launchIn(tree);
  const names = fake.existing.map(({ name }) => name);
  const other = await addProject(join(home, "other"));
  fake.existing.push({ name: `rho-${id}-x`, mounts: [repo], running: true });
  write(repo, ".pi/skills/mine/SKILL.md");

  await removeProject(options(repo));
  expect(questions).toHaveLength(1);
  for (const text of [id, projectDir(id), repo, tree, "sessions", "undone"]) {
    expect(questions[0]).toContain(text);
  }
  expect(questions[0]).not.toContain("in use");
  expect(fake.calls).toEqual(names.map((name) => `remove ${name}`));
  expect(existsSync(projectDir(id))).toBe(false);
  expect(existsSync(projectDir(other))).toBe(true);
  expect(existsSync(join(repo, ".pi/skills/mine/SKILL.md"))).toBe(true);
  expect(existsSync(tree)).toBe(true);
});

test("changes nothing if the user says no, and warns about use", async () => {
  const id = await addRepo();
  await launchIn(tree);
  fake.attached.add(fake.existing[1]?.name ?? "");
  answer = false;
  await removeProject(options(repo));
  expect(questions[0]).toContain(`${repo}\n`);
  expect(questions[0]).toContain(`${tree}  (in use now`);
  expect(messages).toEqual(["Nothing changed."]);
  expect(fake.calls).toEqual([]);
  expect(existsSync(projectDir(id))).toBe(true);
});

test("keeps the project if a sandbox can't be deleted, and can finish later", async () => {
  const id = await addRepo();
  await launchIn(tree);
  const { remove } = fake.sandboxes;
  const stuck = fake.existing[1]?.name;
  fake.sandboxes.remove = async (name) => {
    if (name === stuck) throw new UserError("sbx rm failed");
    return remove(name);
  };
  await expect(removeProject(options(repo))).rejects.toThrow(
    /isn't deleted yet.*sbx rm failed/,
  );
  expect(existsSync(projectDir(id))).toBe(true);

  fake.sandboxes.remove = remove;
  await removeProject(options(repo));
  expect(fake.existing).toEqual([]);
  expect(existsSync(projectDir(id))).toBe(false);
});

test("deletes nothing if the sandboxes can't be listed", async () => {
  const id = await addRepo();
  fake.sandboxes.list = async () => {
    throw new UserError("sbx isn't installed");
  };
  await expect(removeProject(options(repo))).rejects.toThrow("sbx");
  expect(questions).toEqual([]);
  expect(existsSync(projectDir(id))).toBe(true);
});

test("lists what is in .pi/, but doesn't follow it elsewhere", async () => {
  await addProject(join(home, "notes"));
  const notes = options(join(home, "notes"));
  expect(await showProject(notes)).toMatchObject({
    repoResources: [],
    git: false,
  });
  write(home, "notes/.pi/skills/mine/SKILL.md");
  expect((await showProject(notes)).repoResources).toEqual(["skills/mine"]);
  rmSync(join(home, "notes/.pi"), { recursive: true });
  write(home, "elsewhere/skills/secret/SKILL.md");
  symlinkSync(join(home, "elsewhere"), join(home, "notes/.pi"));
  expect((await showProject(notes)).repoResources).toEqual([]);
});

test("moves a project to its folder's new place", async () => {
  const id = await addRepo();
  const moved = join(home, "moved");
  await expect(moveProject({ home, projectId: id }, tree)).rejects.toThrow(
    "still exists",
  );
  renameSync(repo, moved);
  // A subfolder of a repo stands for the repo, as in `rho init`.
  mkdirSync(join(moved, "src"));
  const to = join(moved, "src");
  expect(await moveProject({ home, projectId: id }, to)).toEqual({
    id,
    folder: moved,
  });
  const found = await showProject(options(moved));
  expect(found.project).toMatchObject({ id, folder: moved });
  expect(found.workspaces).toMatchObject([
    { folder: moved, folderExists: true },
    ...(found.workspaces.length > 2 ? [{ folder: tree }] : []),
    { folder: repo, folderExists: false, sandbox: { running: true } },
  ]);
  expect(git(projectDir(id), "status", "--porcelain")).toBe("");
});

test("refuses to move a project where init would refuse", async () => {
  const id = await addProject(join(home, "notes"));
  const taken = await addProject(join(home, "other"));
  rmSync(join(home, "notes"), { recursive: true });
  const move = (to: string) => moveProject({ home, projectId: id }, to);
  write(home, "file.txt");
  mkdirSync(join(home, ".ssh"));
  symlinkSync(join(home, ".ssh"), join(home, "link"));
  await expect(move(join(home, "nowhere"))).rejects.toThrow("isn't a folder");
  await expect(move(join(home, "file.txt"))).rejects.toThrow("isn't a folder");
  await expect(move(join(home, "other"))).rejects.toThrow(taken);
  for (const secret of [home, join(home, ".ssh"), join(home, "link")]) {
    await expect(move(secret)).rejects.toThrow("the sandbox could then reach");
  }
  const { project } = await showProject(options(home, id));
  expect(project.folder).toBe(join(home, "notes"));
});

test("explains an unknown ID and a folder that isn't a project", async () => {
  await addRepo();
  for (const act of [showProject, removeProject]) {
    await expect(act(options(repo, "nope"))).rejects.toThrow(
      'There is no project "nope"',
    );
    // Such as from an unset shell variable.
    await expect(act(options(repo, ""))).rejects.toThrow("There is no project");
    await expect(act(options(home))).rejects.toThrow(
      /isn't a rho project.*rho project list/,
    );
  }
  expect(questions).toEqual([]);
});
