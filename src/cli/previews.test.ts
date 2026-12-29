import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { init } from "../core/init.ts";
import { listProjects } from "../core/project.ts";
import {
  fakeNpm,
  fakeSandboxes,
  snapshot,
  tempHome,
  write,
  writeUseCase,
} from "../core/test-helpers.ts";
import { fakeUi } from "./fake-prompts.ts";
import { type Actions, createProgram } from "./program.ts";

let home: string;
let work: string;
let fake: ReturnType<typeof fakeSandboxes>;
let npm: ReturnType<typeof fakeNpm>;

beforeEach(async () => {
  home = tempHome();
  work = join(home, "work");
  fake = fakeSandboxes();
  npm = fakeNpm({ "@a/b": "2.0.0" });
  mkdirSync(work);
  writeUseCase(home);
  await rho("resource add ../coding --yes");
  await rho("profile create coding --add coding/skills/init-workflows");
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(home, { recursive: true });
});

/** Runs a command as the app does, with no terminal to answer in. */
async function rho(command: string, cwd = work) {
  const { ui, printed } = fakeUi();
  const context = { cwd, home, sandboxes: fake.sandboxes, ui };
  const actions: Partial<Actions> = {
    async init(choices) {
      await init({ ...context, ...choices, notify: ui.notify });
    },
  };
  const program = createProgram("1.2.3", [], actions as Actions, context);
  await program.parseAsync(command.split(" "), { from: "user" });
  return printed.join("\n");
}
const preview = async (command: string) =>
  JSON.parse(await rho(`${command} --preview`));
const storage = (path: string) => join(home, ".config/rho", path);
const project = async () => (await listProjects(storage("projects")))[0];

const SKILL = "skills/init-workflows";
const NEW = "init --profile coding";
const UPDATE = `${NEW} --update`;
const newProject = async () => {
  await rho(`${NEW} --yes`);
};

/**
 * What to do first, the command, a part of its plan, something that changes
 * what the user saw, and how to see that the command worked.
 */
const cases: {
  command: string;
  before?: () => Promise<unknown>;
  plan: object;
  change: () => unknown;
  done: () => unknown;
}[] = [
  {
    command: NEW,
    plan: { kind: "applyProfile", mode: "create", repoLevel: [SKILL] },
    change: () => write(work, `.pi/${SKILL}/SKILL.md`, "theirs"),
    done: async () => (await project())?.profile === "coding",
  },
  {
    command: UPDATE,
    before: newProject,
    plan: { kind: "applyProfile", mode: "update", adds: ["settings/theme"] },
    change: () => rho("profile edit coding --set theme=light"),
    done: async () => (await project())?.settings.theme === "dark",
  },
  {
    command: `${NEW} --reset`,
    before: async () => {
      await newProject();
      write((await project())?.dir ?? "", "skills/mine/SKILL.md");
    },
    plan: { mode: "reset", removes: ["skills/mine"] },
    change: async () =>
      write((await project())?.dir ?? "", "skills/other/SKILL.md"),
    done: async () =>
      !existsSync(join((await project())?.dir ?? "", "skills/mine")),
  },
  {
    command: `${UPDATE} --keep-existing`,
    before: async () => {
      await newProject();
      await rho("profile edit coding --models local/m");
    },
    plan: { mode: "update", adds: ["models"] },
    change: () => rho("profile edit coding --default-models"),
    done: async () => (await project())?.models?.join() === "local/m",
  },
  {
    command: "project remove",
    before: newProject,
    plan: { kind: "deleteProject", sandboxes: [{ inUse: false }] },
    change: () => fake.attached.add(fake.existing[0]?.name ?? ""),
    done: async () => (await project()) === undefined,
  },
  {
    command: "sandbox reset",
    before: newProject,
    plan: { kind: "resetSandbox", sandboxes: [{ running: true }] },
    change: () => fake.attached.add(fake.existing[0]?.name ?? ""),
    done: () => fake.calls.some((call) => call.startsWith("remove ")),
  },
  {
    command: "sandbox remove",
    before: newProject,
    plan: { kind: "deleteSandboxes" },
    change: () => fake.attached.add(fake.existing[0]?.name ?? ""),
    done: () => fake.existing.length === 0,
  },
  {
    command: "sandbox prune",
    before: async () => {
      await newProject();
      mkdirSync(join(home, "gone"));
      await rho("init", join(home, "gone"));
      rmSync(join(home, "gone"), { recursive: true });
    },
    plan: { kind: "deleteSandboxes", sandboxes: [{ workspaceExists: false }] },
    change: () => fake.attached.add(fake.existing[1]?.name ?? ""),
    done: () => fake.existing.length === 1,
  },
  {
    command: "resource add ../coding",
    before: async () => {
      write(home, "coding/common/skills/commit/SKILL.md", "new");
    },
    plan: { kind: "addResources", replaces: ["coding/skills/commit"] },
    change: () => write(home, "coding/common/skills/commit/SKILL.md", "newer"),
    done: async () =>
      (await preview("resource add ../coding")).replaces.length === 0,
  },
  {
    command: "resource add @a/b --type extension --use-case coding",
    plan: {
      kind: "addResources",
      adds: ["coding/packages/@a/b"],
      packages: ["npm:@a/b@2.0.0"],
    },
    change: () => {
      npm.current["@a/b"] = "2.0.1";
    },
    done: async () =>
      (await rho("resource list")).includes("coding/packages/@a/b"),
  },
  {
    command: "resource remove coding/skills/commit",
    plan: { kind: "removeResource", resource: "coding/skills/commit" },
    change: () => rho("profile edit coding --add coding/skills/commit"),
    done: () => !existsSync(storage("library/use-cases/coding/skills/commit")),
  },
  {
    command: "profile remove coding",
    plan: { kind: "removeProfile", profile: "coding" },
    change: () => rmSync(storage("library/profiles/coding.json")),
    done: () => !existsSync(storage("library/profiles/coding.json")),
  },
  {
    command: "model remove m",
    before: () => rho("profile edit coding --models local/m"),
    plan: {
      ...{ kind: "removeModel", model: "m", start: null, modelsLeft: 0 },
      profiles: [{ name: "coding", lists: 1, start: null }],
    },
    change: () =>
      write(
        home,
        ".config/rho/models.json",
        JSON.stringify({
          providers: {
            local: {
              baseUrl: "https://models.example/v1",
              models: [{ id: "m" }, { id: "n" }],
            },
          },
        }),
      ),
    done: async () => (await rho("model list --json --no-check")) === "[]",
  },
  {
    command: "model remove --provider local",
    plan: { kind: "removeProvider", models: ["m"], start: null, profiles: [] },
    change: () =>
      write(
        home,
        ".config/rho/models.json",
        JSON.stringify({
          providers: {
            local: {
              baseUrl: "https://models.example/v1",
              models: [{ id: "m" }, { id: "n" }],
            },
          },
        }),
      ),
    done: async () => (await rho("model list --json --no-check")) === "[]",
  },
];

test.each(cases)("$command: a preview changes nothing", async (item) => {
  await item.before?.();
  if (item.command === UPDATE)
    await rho("profile edit coding --set theme=dark");
  const files = snapshot(home);
  const calls = [...fake.calls];
  const { id, ...plan } = await preview(item.command);
  expect(plan).toMatchObject(item.plan);
  expect(snapshot(home)).toEqual(files);
  expect(fake.calls).toEqual(calls);
  // It is the same until something changes.
  expect((await preview(item.command)).id).toBe(id);
  await rho(`${item.command} --approve ${id}`);
  expect(await item.done()).toBe(true);
});

test.each(cases)("$command: stops if it isn't the same", async (item) => {
  await item.before?.();
  if (item.command === UPDATE)
    await rho("profile edit coding --set theme=dark");
  const { id } = await preview(item.command);
  await item.change();
  const files = snapshot(home);
  const calls = [...fake.calls];
  await expect(rho(`${item.command} --approve ${id}`)).rejects.toThrow(
    /Something changed after the preview|still used by|no profile/,
  );
  expect(snapshot(home)).toEqual(files);
  expect(fake.calls).toEqual(calls);
});

test("a preview shows the files in .pi/ that would be replaced", async () => {
  write(work, `.pi/${SKILL}/SKILL.md`, "theirs");
  const file = join(work, ".pi", SKILL, "SKILL.md");
  expect(await preview(NEW)).toMatchObject({
    ...{ overwrites: [file], replaces: [SKILL], leaves: [] },
  });
  const keep = `${NEW} --keep-existing`;
  const kept = await preview(keep);
  expect(kept).toMatchObject({
    ...{ overwrites: [], replaces: [], leaves: [SKILL] },
  });
  await rho(`${keep} --approve ${kept.id}`);
  expect(snapshot(work).join()).toContain(
    Buffer.from("theirs").toString("base64"),
  );
});

test("approving a change to .pi/ stops if that file changed again", async () => {
  const path = `.pi/${SKILL}/SKILL.md`;
  write(work, path, "theirs");
  const { id } = await preview(NEW);
  write(work, path, "their newer version");
  await expect(rho(`${NEW} --approve ${id}`)).rejects.toThrow("changed after");
  expect(await project()).toBeUndefined();
});

test("keeps the library's version if asked", async () => {
  write(home, "coding/common/skills/commit/SKILL.md", "new");
  const keep = "resource add ../coding --keep-existing";
  expect(await preview(keep)).toMatchObject({
    ...{ keeps: ["coding/skills/commit"], replaces: [] },
  });
  expect(await rho(keep)).toContain("Kept the library's version");
});
