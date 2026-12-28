import { chmodSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { UserError } from "./errors.ts";
import { init } from "./init.ts";
import {
  listSandboxes,
  pruneSandboxes,
  removeSandbox,
  resetSandbox,
} from "./manage-sandboxes.ts";
import { fakeSandboxes, tempHome } from "./test-helpers.ts";

let home: string;
let work: string;
let fake: ReturnType<typeof fakeSandboxes>;
let messages: string[];
let questions: string[];
let answer: boolean;

beforeEach(async () => {
  home = tempHome();
  work = join(home, "work");
  fake = fakeSandboxes();
  messages = [];
  questions = [];
  answer = true;
  await addProject(work);
});
afterEach(() => rmSync(home, { recursive: true }));

const options = (cwd = work) => ({
  cwd,
  home,
  sandboxes: fake.sandboxes,
  notify: (message: string) => messages.push(message),
  confirm: async (question: string) => {
    questions.push(question);
    return answer;
  },
});

/** Creates a project with a sandbox. Resolves to the sandbox's name. */
async function addProject(folder: string): Promise<string> {
  mkdirSync(folder, { recursive: true });
  await init(options(folder));
  fake.calls.length = 0;
  messages.length = 0;
  return fake.existing.at(-1)?.name ?? "";
}

test("lists only sandboxes that rho made, and marks missing workspaces", async () => {
  const gone = join(home, "gone");
  const name = await addProject(gone);
  rmSync(gone, { recursive: true });
  fake.existing.push(
    { name: "mine", mounts: [work], running: true },
    { name: `${name}x`, mounts: [gone], running: true },
    { name: "rho-work-123456-0123456789", mounts: [work], running: true },
  );
  const found = await listSandboxes(options());
  expect(found).toMatchObject([
    { workspace: work, workspaceExists: true, running: true },
    { name, workspace: gone, workspaceExists: false },
  ]);
  expect(found[1]?.projectId).toMatch(/^gone-/);
});

test("removes the workspace's sandbox after asking", async () => {
  const name = fake.existing[0]?.name;
  answer = false;
  await removeSandbox(options());
  expect(questions[0]).toContain("sessions");
  expect(questions[0]).not.toContain("in use");
  expect(fake.calls).toEqual([]);

  answer = true;
  fake.attached.add(name ?? "");
  await removeSandbox(options());
  expect(questions[1]).toContain("in use");
  expect(fake.calls).toEqual([`remove ${name}`]);
  await expect(removeSandbox(options())).rejects.toThrow("has no sandbox");
});

test("resets a sandbox, even one with the wrong mounts", async () => {
  fake.existing[0]?.mounts.push("/other");
  await resetSandbox(options());
  expect(fake.existing.map(({ mounts }) => mounts)).toEqual([[work]]);
  expect(fake.calls.slice(0, 2)).toEqual([
    `remove ${fake.existing[0]?.name}`,
    `create ${work}`,
  ]);
  expect(fake.calls.at(-1)).toBe("allow models.example:443");
});

test("reset deletes nothing if the user says no or a check fails", async () => {
  answer = false;
  await resetSandbox(options());
  answer = true;
  rmSync(join(home, ".config", "rho", "models.json"));
  await expect(resetSandbox(options())).rejects.toThrow("No model is set up");
  expect(questions).toHaveLength(1);
  expect(fake.calls).toEqual([]);
  expect(fake.existing).toHaveLength(1);
});

test("reset explains what to do if the new sandbox can't be created", async () => {
  fake.sandboxes.create = async () => {
    throw new UserError("not signed in");
  };
  await expect(resetSandbox(options())).rejects.toThrow(
    /"rho launch" will try again. not signed in/,
  );
});

test("prunes only rho's sandboxes whose workspace is gone", async () => {
  await pruneSandboxes(options());
  expect(questions).toEqual([]);

  const gone = join(home, "gone");
  const name = await addProject(gone);
  rmSync(gone, { recursive: true });
  fake.existing.push({ name: "rho-other", mounts: [gone], running: false });
  answer = false;
  await pruneSandboxes(options());
  expect(fake.calls).toEqual([]);

  answer = true;
  await pruneSandboxes(options());
  expect(questions[1]).toContain(gone);
  expect(questions[1]).not.toContain(work);
  expect(fake.calls).toEqual([`remove ${name}`]);
});

test("a workspace that can't be read isn't missing", async () => {
  const locked = join(home, "locked");
  await addProject(join(locked, "app"));
  chmodSync(locked, 0);
  try {
    await pruneSandboxes(options());
  } finally {
    chmodSync(locked, 0o700);
  }
  expect(questions).toEqual([]);
});

test("acts on a sandbox by its name, from any folder", async () => {
  const name = fake.existing[0]?.name ?? "";
  fake.existing.push({ name: "mine", mounts: [work], running: true });
  const by = (name: string) => ({ ...options(home), name });
  await resetSandbox(by(name));
  expect(fake.calls.slice(0, 2)).toEqual([`remove ${name}`, `create ${work}`]);
  await removeSandbox(by(name));
  expect(fake.existing.map(({ name }) => name)).toEqual(["mine"]);
  for (const other of ["mine", "", name]) {
    await expect(removeSandbox(by(other))).rejects.toThrow("None of rho's");
  }
});

test("removes a sandbox without a workspace, but can't reset it", async () => {
  const name = fake.existing[0]?.name ?? "";
  const by = { ...options(home), name };
  // Something else is there now, which the old sandbox never saw.
  rmSync(work, { recursive: true });
  mkdirSync(join(home, "elsewhere"));
  symlinkSync(join(home, "elsewhere"), work);
  await expect(resetSandbox(by)).rejects.toThrow(/rho project|no longer/);
  rmSync(work);
  await expect(resetSandbox(by)).rejects.toThrow("no longer exists");
  expect(fake.calls).toEqual([]);
  await removeSandbox(by);
  expect(fake.existing).toEqual([]);
});
