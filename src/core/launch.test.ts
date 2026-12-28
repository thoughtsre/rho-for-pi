import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { UserError } from "./errors.ts";
import { init } from "./init.ts";
import { type LaunchEvent, launch, prepareLaunch } from "./launch.ts";
import { fakeSandboxes, git, tempHome } from "./test-helpers.ts";

let home: string;
let work: string;
let fake: ReturnType<typeof fakeSandboxes>;
let messages: string[];

beforeEach(() => {
  home = tempHome();
  work = join(home, "work");
  mkdirSync(work);
  fake = fakeSandboxes();
  messages = [];
});
afterEach(() => rmSync(home, { recursive: true }));

function options(cwd: string) {
  const notify = (message: string) => messages.push(message);
  return { cwd, home, sandboxes: fake.sandboxes, notify };
}
const runInit = (cwd = work) =>
  init({ ...options(cwd), confirm: async () => false });
const runLaunch = (cwd = work, piArgs: string[] = []) =>
  launch({ ...options(cwd), piArgs });
const runLaunchById = (projectId: string) =>
  launch({ ...options(home), piArgs: [], projectId });

test("creates the sandbox once, and copies files in at every launch", async () => {
  const project = await runInit();
  expect(fake.calls).toEqual([`create ${work}`]);

  fake.calls.length = 0;
  expect(await runLaunch(work, ["--continue"])).toBe(7);
  expect(fake.calls).toEqual([
    `replace /home/agent/.pi/agent/models.json with ${home}/.config/rho/models.json`,
    ...["skills", "extensions", "prompts", "agents", "workflows"].map(
      (name) =>
        `replace /home/agent/.pi/agent/${name} with ${project.dir}/${name}`,
    ),
    'merge {"settings":{},"packages":[],"files":[]}',
    "allow models.example:443",
    "pi --model local/m --continue",
  ]);
});

test("passes on packages and settings, and copies scripts one by one", async () => {
  const { id, dir } = await runInit();
  writeFileSync(
    join(dir, "project.json"),
    JSON.stringify({
      schemaVersion: 1,
      id,
      folder: work,
      packages: ["npm:ms@2.1.3"],
      settings: { hideThinkingBlock: true },
    }),
  );
  writeFileSync(join(dir, "bin", "test-slot"), "");
  await runLaunch();
  const bin = "/home/agent/.pi/agent/bin";
  expect(fake.calls).toContain(
    `replace ${bin}/test-slot with ${dir}/bin/test-slot`,
  );
  expect(fake.calls.some((call) => call.includes(`${bin} `))).toBe(false);
  expect(fake.calls).toContain(
    'merge {"settings":{"hideThinkingBlock":true},"packages":["npm:ms@2.1.3"],"files":["bin/test-slot"]}',
  );
});

test("launching without a project creates nothing", async () => {
  await expect(runLaunch()).rejects.toThrow("rho init");
  expect(fake.calls).toEqual([]);
  expect(readdirSync(join(home, ".config", "rho"))).toEqual(["models.json"]);
});

test("mounts the project folder when launched from a plain subfolder", async () => {
  await runInit();
  fake.existing.length = 0;
  fake.calls.length = 0;
  mkdirSync(join(work, "notes"));
  await runLaunch(join(work, "notes"));
  expect(fake.calls[0]).toBe(`create ${work}`);
});

test("gives a worktree its own sandbox, with only itself mounted", async () => {
  git(work, "init", "-q");
  git(work, "commit", "-q", "--allow-empty", "-m", "x");
  const tree = join(home, "tree");
  git(work, "worktree", "add", "-q", tree);
  await runInit();
  await runLaunch(tree);
  expect(fake.existing.map(({ mounts }) => mounts)).toEqual([[work], [tree]]);
  expect(fake.existing[0]?.name).not.toBe(fake.existing[1]?.name);
  expect(messages.at(-1)).toContain("Git won't work");
});

test("refuses a second project for the same repo or folder", async () => {
  await runInit();
  await expect(runInit()).rejects.toThrow("already has a project");

  const repo = join(home, "repo");
  mkdirSync(repo);
  git(repo, "init", "-q");
  git(repo, "commit", "-q", "--allow-empty", "-m", "x");
  git(repo, "worktree", "add", "-q", join(home, "tree"));
  await runInit(repo);
  await expect(runInit(join(home, "tree"))).rejects.toThrow(
    "already has a project",
  );
});

test("mentions Git only outside a repo", async () => {
  await runInit();
  expect(messages.join()).toContain("isn't in Git");
  const repo = join(home, "repo");
  mkdirSync(repo);
  git(repo, "init", "-q");
  messages.length = 0;
  await runInit(repo);
  expect(messages.join()).not.toContain("isn't in Git");
});

test("refuses to make an unsafe folder a project", async () => {
  await expect(runInit(home)).rejects.toThrow("won't open");
  expect(readdirSync(join(home, ".config", "rho"))).toEqual(["models.json"]);
});

test("refuses to launch if project.json names an unsafe folder", async () => {
  const { id } = await runInit();
  writeFileSync(
    join(home, ".config", "rho", "projects", id, "project.json"),
    JSON.stringify({ schemaVersion: 1, id, folder: home }),
  );
  fake.calls.length = 0;
  await expect(runLaunch()).rejects.toThrow("won't open");
  expect(fake.calls).toEqual([]);
});

test("keeps the project if its sandbox can't be created", async () => {
  const { create } = fake.sandboxes;
  fake.sandboxes.create = async () => {
    throw new UserError("sbx create failed: not signed in");
  };
  await expect(runInit()).rejects.toThrow("not signed in");
  fake.sandboxes.create = create;
  expect(await runLaunch()).toBe(7);
  expect(fake.calls[0]).toBe(`create ${work}`);
});

test("refuses a sandbox that has anything else mounted", async () => {
  await runInit();
  fake.existing[0]?.mounts.push("/other");
  fake.calls.length = 0;
  await expect(runLaunch()).rejects.toThrow('/other. Run "rho sandbox reset');
  expect(fake.calls).toEqual([]);
});

test("checks models.json and extensions before creating a sandbox", async () => {
  const extensionsDir = join((await runInit()).dir, "extensions");
  fake.existing.length = 0;
  fake.calls.length = 0;
  mkdirSync(join(extensionsDir, "x"));
  const manifest = join(extensionsDir, "x", "package.json");
  writeFileSync(manifest, '{"dependencies":{"ms":"1"}}');
  await expect(runLaunch()).rejects.toThrow("npm packages");
  rmSync(join(home, ".config", "rho", "models.json"));
  await expect(runLaunch()).rejects.toThrow("No model is set up");
  expect(fake.calls).toEqual([]);
});

test("launches a project by ID from any folder", async () => {
  const { id } = await runInit();
  expect(await runLaunchById(id)).toBe(7);
  expect(fake.existing.map(({ mounts }) => mounts)).toEqual([[work]]);
});

test("launching by ID mounts only the project, not a repo around it", async () => {
  const notes = join(work, "notes");
  mkdirSync(notes);
  const { id } = await runInit(notes);
  git(work, "init", "-q");
  await runLaunchById(id);
  expect(fake.existing.map(({ mounts }) => mounts)).toEqual([[notes]]);
});

test("explains an ID that can't be launched", async () => {
  await expect(runLaunchById("nope")).rejects.toThrow("rho project list");

  const { id } = await runInit();
  rmSync(work, { recursive: true });
  fake.calls.length = 0;
  await expect(runLaunchById(id)).rejects.toThrow("no longer exists");
  expect(fake.calls).toEqual([]);
});

test("refuses to launch a bare repo by ID", async () => {
  const bare = join(home, "bare");
  const tree = join(home, "tree");
  git(work, "init", "-q");
  git(work, "commit", "-q", "--allow-empty", "-m", "x");
  git(home, "clone", "-q", "--bare", work, bare);
  git(bare, "worktree", "add", "-q", tree);
  const { id } = await runInit(tree);
  await expect(runLaunchById(id)).rejects.toThrow("bare repo");
});

async function prepare(cwd = work) {
  const events: LaunchEvent[] = [];
  const report = (event: LaunchEvent) => events.push(event);
  const error = await prepareLaunch({ ...options(cwd), report }).then(
    () => undefined,
    (error: UserError) => error,
  );
  const steps = events.map((event) =>
    "step" in event ? `${event.type} ${event.step}` : event.type,
  );
  return { events, steps, error };
}

test("prepares a launch step by step, and then runs only Pi", async () => {
  const project = await runInit();
  const [sandbox] = fake.existing;
  if (sandbox) sandbox.running = false;
  fake.calls.length = 0;
  const { events, steps } = await prepare();
  expect(steps).toEqual([
    ...["started folder", "plan", "done folder"],
    ...["started sandbox", "done sandbox"],
    ...["started copy", "done copy"],
    ...["started network", "done network", "ready"],
  ]);
  expect(events[1]).toEqual({
    ...{ type: "plan", project: project.id, folder: work },
    ...{ resources: 0, packages: 0, settings: 0 },
    ...{ hosts: ["models.example:443"], model: "local/m" },
  });
  expect(events).toContainEqual({
    ...{ type: "done", step: "sandbox", was: "stopped" },
  });
  expect(fake.calls[0]).toBe(`start ${sandbox?.name}`);
  expect(fake.calls.some((call) => call.startsWith("pi "))).toBe(false);

  fake.calls.length = 0;
  await launch({ ...options(work), piArgs: [], prepared: true });
  expect(fake.calls).toEqual(["pi --model local/m"]);
});

test("checks the mounts again before it runs a prepared sandbox", async () => {
  await runInit();
  await prepare();
  fake.calls.length = 0;
  fake.existing[0]?.mounts.push("/other");
  const run = () => launch({ ...options(work), piArgs: [], prepared: true });
  await expect(run()).rejects.toThrow("/other");
  fake.existing.length = 0;
  await expect(run()).rejects.toThrow("no sandbox any more");
  expect(fake.calls).toEqual([]);
});

test("stops at the step that fails", async () => {
  await runInit();
  fake.existing[0]?.mounts.push("/other");
  const { steps, error } = await prepare();
  expect(steps.at(-1)).toBe("started sandbox");
  expect(error?.code).toBe("wrong-mounts");
});
