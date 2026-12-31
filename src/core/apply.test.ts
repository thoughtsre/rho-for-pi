import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type InitOptions, init } from "./init.ts";
import { addResources } from "./library.ts";
import type { ApplyPlan } from "./plan.ts";
import { type Profile, saveProfile } from "./profile.ts";
import { listProjects } from "./project.ts";
import { parsePackages, type Scope } from "./resources.ts";
import { type Services, servicesOf } from "./services.ts";
import {
  fakeSandboxes,
  git,
  tempHome,
  write,
  writeUseCase,
} from "./test-helpers.ts";

let home: string;
let work: string;
let libraryDir: string;
let questions: string[];
let messages: string[];
let answer: boolean;
let fake: ReturnType<typeof fakeSandboxes>;

beforeEach(async () => {
  home = tempHome();
  work = join(home, "work");
  mkdirSync(work);
  libraryDir = join(home, ".config", "rho", "library");
  questions = [];
  messages = [];
  answer = true;
  fake = fakeSandboxes();
  writeUseCase(home);
  await addToLibrary();
});
afterEach(() => rmSync(home, { recursive: true }));

const addToLibrary = () =>
  addResources({
    libraryDir,
    sources: ["coding"],
    cwd: home,
    confirm: async () => true,
  });

const saveCoding = (
  picks: Record<string, Scope>,
  rest: {
    packages?: string[];
    models?: string[];
    settings?: Profile["settings"];
  } & Services = {},
) =>
  saveProfile(libraryDir, {
    name: "coding",
    resources: Object.entries(picks).map(([key, scope]) => ({
      resource: `coding/${key}`,
      scope,
    })),
    packages: parsePackages(rest.packages),
    models: rest.models,
    ...servicesOf(rest),
    settings: rest.settings ?? {},
  });

const run = (options: Partial<InitOptions> = {}) =>
  init({
    cwd: work,
    home,
    sandboxes: fake.sandboxes,
    notify: (message) => messages.push(message),
    confirm: async (question) => {
      questions.push(question);
      return answer;
    },
    ...options,
  });
const apply = (options: Partial<InitOptions> = {}) =>
  run({ profile: "coding", ...options });
const read = (...parts: string[]) => readFileSync(join(...parts), "utf8");
const projects = () => listProjects(join(home, ".config", "rho", "projects"));

/** The user-level resources of a project. */
const contents = (dir: string) =>
  ["skills", "extensions", "prompts", "agents", "workflows", "bin"].flatMap(
    (folder) =>
      readdirSync(join(dir, folder)).map((name) => `${folder}/${name}`),
  );

const SKILL = ".pi/skills/init-workflows/SKILL.md";

test("creates a project from a profile", async () => {
  await saveCoding(
    {
      "skills/commit": "user",
      "bin/test-slot": "user",
      "skills/init-workflows": "repo",
    },
    { packages: ["npm:ms@2.1.3"], settings: { theme: "dark" } },
  );
  const { dir } = await apply();
  expect(contents(dir)).toEqual(["skills/commit", "bin/test-slot"]);
  expect(read(work, SKILL)).toBe("init");
  expect(await projects()).toMatchObject([
    {
      profile: "coding",
      packages: [{ name: "ms", version: "2.1.3" }],
      settings: { theme: "dark" },
    },
  ]);
  expect(questions).toEqual([]);
  expect(fake.calls).toEqual([`create ${work}`]);
  expect(git(dir, "status", "--porcelain")).toBe("");
});

test("update adds and replaces, and keeps the rest", async () => {
  const { dir } = await run();
  write(dir, "skills/mine/SKILL.md", "mine");
  write(dir, "skills/commit/SKILL.md", "edited by hand");
  write(dir, "skills/commit/extra.md");
  const file = JSON.parse(read(dir, "project.json"));
  file.packages = ["npm:ms@2.1.2", "npm:own@1.0.0"];
  file.settings = { theme: "light", hideThinkingBlock: true };
  write(dir, "project.json", JSON.stringify(file));

  await saveCoding(
    { "skills/commit": "user", "prompts/sprint.md": "user" },
    { packages: ["npm:ms@2.1.3"], settings: { theme: "dark" } },
  );
  await apply({ mode: "update" });
  expect(contents(dir)).toEqual([
    "skills/commit",
    "skills/mine",
    "prompts/sprint.md",
  ]);
  expect(read(dir, "skills/commit/SKILL.md")).toBe("commit");
  expect(existsSync(join(dir, "skills/commit/extra.md"))).toBe(false);
  expect(JSON.parse(read(dir, "project.json"))).toEqual({
    ...file,
    profile: "coding",
    packages: ["npm:own@1.0.0", "npm:ms@2.1.3"],
    settings: { theme: "dark", hideThinkingBlock: true },
  });
  expect(git(dir, "show", "HEAD~1:skills/commit/SKILL.md")).toBe(
    "edited by hand",
  );
  expect(questions).toEqual([]);
});

test("reset asks first, then leaves only the profile", async () => {
  const { dir } = await run();
  write(dir, "skills/mine/SKILL.md", "mine");
  await saveCoding({ "prompts/sprint.md": "user" });

  answer = false;
  await apply({ mode: "reset" });
  expect(questions).toHaveLength(1);
  expect(questions[0]).toContain("skills/mine");
  expect(contents(dir)).toEqual(["skills/mine"]);

  answer = true;
  await apply({ mode: "reset" });
  expect(contents(dir)).toEqual(["prompts/sprint.md"]);
  expect(git(dir, "show", "HEAD~1:skills/mine/SKILL.md")).toBe("mine");
  await apply({ mode: "reset" });
  expect(questions).toHaveLength(2);
  expect(fake.calls).toEqual([`create ${work}`]);
});

test("changes to the library reach a project only on request", async () => {
  await saveCoding({ "skills/commit": "user" });
  const { dir } = await apply();
  write(home, "coding/common/skills/commit/SKILL.md", "new");
  await addToLibrary();
  expect(read(dir, "skills/commit/SKILL.md")).toBe("commit");
  await run({ mode: "update" });
  expect(read(dir, "skills/commit/SKILL.md")).toBe("new");
});

test("moves a resource that is now repo-level", async () => {
  await saveCoding({ "skills/commit": "user" });
  const { dir } = await apply();
  await saveCoding({ "skills/commit": "repo" });
  await apply({ mode: "update" });
  expect(contents(dir)).toEqual([]);
  expect(read(work, ".pi/skills/commit/SKILL.md")).toBe("commit");
});

test("asks before overwriting files in .pi/, and never deletes any", async () => {
  await saveCoding({
    "skills/init-workflows": "repo",
    "agents/triage.md": "repo",
  });
  write(work, SKILL, "theirs");
  write(work, ".pi/skills/init-workflows/own.md", "own");
  answer = false;
  await apply();
  expect(questions).toEqual([expect.stringContaining(join(work, SKILL))]);
  expect(read(work, SKILL)).toBe("theirs");
  expect(read(work, ".pi/agents/triage.md")).toBe("triage");
  expect(messages.join()).toContain("Left as they are");

  answer = true;
  await apply({ mode: "reset" });
  expect(read(work, SKILL)).toBe("init");
  expect(read(work, ".pi/skills/init-workflows/own.md")).toBe("own");
  questions.length = 0;
  await apply({ mode: "reset" });
  expect(questions).toEqual([]);
});

test.each([
  ".pi",
  ".pi/skills",
  ".pi/skills/init-workflows",
  ".pi/skills/init-workflows/references",
  SKILL,
])("refuses if %s is a symlink, and creates nothing", async (path) => {
  await saveCoding({ "skills/init-workflows": "repo" });
  const outside = join(home, "outside");
  mkdirSync(outside);
  mkdirSync(join(work, path, ".."), { recursive: true });
  symlinkSync(outside, join(work, path));
  await expect(apply()).rejects.toThrow("symlink");
  expect(readdirSync(outside)).toEqual([]);
  expect(await projects()).toEqual([]);
});

test("refuses if a file is where a folder should be", async () => {
  await saveCoding({ "skills/init-workflows": "repo" });
  write(work, ".pi/skills", "");
  await expect(apply()).rejects.toThrow("in the way");
});

test("creates no project if the profile can't be used", async () => {
  await expect(apply()).rejects.toThrow("no profile");
  await saveCoding({ "skills/gone": "user" });
  await expect(apply()).rejects.toThrow("coding/skills/gone");
  const confirm = async () => {
    throw new Error("no terminal");
  };
  await saveCoding({ "skills/init-workflows": "repo" });
  write(work, SKILL, "theirs");
  await expect(apply({ confirm })).rejects.toThrow("no terminal");
  expect(await projects()).toEqual([]);
});

test("asks which profile to use, and how to apply it", async () => {
  await saveCoding({ "skills/commit": "user" });
  const asked: unknown[] = [];
  const ask = (pick: boolean): InitOptions["ask"] => ({
    profile: async (profiles, current) => {
      asked.push(current);
      return pick ? profiles[0] : undefined;
    },
    mode: async () => {
      asked.push("mode");
      return "update";
    },
  });
  const { dir } = await run({ ask: ask(false) });
  expect(contents(dir)).toEqual([]);
  await run({ ask: ask(false) });
  expect(messages.at(-1)).toBe("Nothing changed.");
  await run({ ask: ask(true) });
  expect(contents(dir)).toEqual(["skills/commit"]);
  await run({ ask: ask(false) });
  expect(asked).toEqual([undefined, undefined, undefined, "mode", "coding"]);
});

/** Leaves only a model that needs a key. */
const useKeyServer = () =>
  write(
    home,
    ".config/rho/models.json",
    JSON.stringify({
      providers: {
        paid: {
          baseUrl: "https://paid.example/v1",
          apiKey: "sbx-paid",
          models: [{ id: "p" }],
        },
      },
    }),
  );

test("applies an empty profile", async () => {
  await saveCoding({});
  const { dir, profile } = await apply();
  expect(profile).toBe("coding");
  expect(contents(dir)).toEqual([]);
  expect(messages.join("\n")).not.toContain("can't start");
});

test("says if a new project has no model, and still creates it", async () => {
  useKeyServer();
  await saveCoding({});
  await apply();
  expect(messages.at(-1)).toContain("Pi can't start in this project yet");
  expect(messages.at(-1)).toContain("rho profile create <name>");
  expect(await projects()).toHaveLength(1);
});

test("says nothing if the profile of a new project lists a model", async () => {
  useKeyServer();
  await saveCoding({}, { models: ["paid/p"] });
  await apply();
  expect(messages.join("\n")).not.toContain("can't start");
});

test("explains what is missing when there is nobody to ask", async () => {
  await saveCoding({ "skills/commit": "user" });
  await expect(apply({ mode: "update" })).rejects.toThrow(
    "isn't a project yet",
  );
  await run();
  await expect(run()).rejects.toThrow("already has a project");
  await expect(apply()).rejects.toThrow("--update");
});

test("puts repo-level resources in the worktree where it runs", async () => {
  git(work, "init", "-q");
  git(work, "commit", "-q", "--allow-empty", "-m", "x");
  const tree = join(home, "tree");
  git(work, "worktree", "add", "-q", tree);
  await saveCoding({ "skills/init-workflows": "repo" });
  await apply({ cwd: tree });
  expect(existsSync(join(tree, SKILL))).toBe(true);
  expect(existsSync(join(work, ".pi"))).toBe(false);
});

test("an update keeps the project's models unless the profile has some", async () => {
  const models = async () => (await projects())[0]?.models;
  await saveCoding({ "skills/commit": "user" }, { models: ["a/1", "b/2"] });
  await apply();
  expect(await models()).toEqual(["a/1", "b/2"]);

  await saveCoding({ "skills/commit": "user" }, { models: ["b/2", "a/1"] });
  await apply({ mode: "update" });
  expect(await models()).toEqual(["b/2", "a/1"]);

  await saveCoding({ "skills/commit": "user" });
  await apply({ mode: "update" });
  expect(await models()).toEqual(["b/2", "a/1"]);
  expect(questions).toEqual([]);

  await apply({ mode: "reset" });
  expect(await models()).toBeUndefined();
  expect(questions.join()).toContain("models");
});

test("plans say what happens to the models", async () => {
  const plans: ApplyPlan[] = [];
  const plan = async (mode: "update" | "reset") => {
    const approve: InitOptions["approve"] = async (plan) => {
      plans.push(plan as ApplyPlan);
      throw new Error("only a preview");
    };
    await expect(apply({ mode, approve })).rejects.toThrow("only a preview");
    const { adds, replaces, removes, contents } = plans.at(-1) as ApplyPlan;
    return { adds, replaces, removes, contents };
  };
  await saveCoding({});
  await apply();
  await saveCoding({}, { models: ["a/1"] });
  const added = await plan("update");
  expect(added).toMatchObject({ adds: ["models"], replaces: [], removes: [] });
  await apply({ mode: "update" });
  expect(await plan("update")).toMatchObject({ adds: [], replaces: [] });
  await saveCoding({}, { models: ["a/2"] });
  const replaced = await plan("reset");
  expect(replaced).toMatchObject({ replaces: ["models"], removes: [] });
  expect(replaced.contents).not.toBe(added.contents);
  await saveCoding({});
  expect(await plan("reset")).toMatchObject({ removes: ["models"] });
  expect(await plan("update")).toMatchObject({ removes: [] });
});

test("update adds keys and variables, and reset replaces them", async () => {
  const { dir } = await run();
  const file = JSON.parse(read(dir, "project.json"));
  const own = {
    keys: ["OWN_KEY", "SWITCHED"],
    env: { A: "1", B: "1" },
    mcpServers: ["linear"],
  };
  write(dir, "project.json", JSON.stringify({ ...file, ...own }));
  await saveCoding(
    {},
    {
      keys: ["NEW_KEY"],
      env: { B: "2", SWITCHED: "x" },
      mcpServers: ["notion"],
    },
  );
  const plans: ApplyPlan[] = [];
  const approve: InitOptions["approve"] = async (plan) => {
    if (plan.kind === "applyProfile") plans.push(plan);
  };
  await apply({ mode: "update", approve });
  expect(plans[0]).toMatchObject({
    adds: ["keys/NEW_KEY", "env/SWITCHED", "mcpServers/notion"],
    replaces: ["env/B"],
    removes: ["keys/SWITCHED"],
  });
  expect(JSON.parse(read(dir, "project.json"))).toMatchObject({
    keys: ["OWN_KEY", "NEW_KEY"],
    env: { A: "1", B: "2", SWITCHED: "x" },
    mcpServers: ["linear", "notion"],
  });

  await saveCoding({}, { env: { B: "2" } });
  await apply({ mode: "reset", approve });
  expect(plans[1]).toMatchObject({
    adds: [],
    removes: [
      ...["keys/OWN_KEY", "keys/NEW_KEY", "env/A", "env/SWITCHED"],
      ...["mcpServers/linear", "mcpServers/notion"],
    ],
  });
  const after = JSON.parse(read(dir, "project.json"));
  expect(after.env).toEqual({ B: "2" });
  expect(after).not.toHaveProperty("keys");
});
