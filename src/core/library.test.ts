import {
  chmodSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type AddOptions, addResources, readLibrary } from "./library.ts";
import { fakeNpm, git, tempHome, write, writeUseCase } from "./test-helpers.ts";

let home: string;
let libraryDir: string;
let questions: string[];
let answer: boolean;
let npm: ReturnType<typeof fakeNpm>;

beforeEach(() => {
  home = tempHome();
  libraryDir = join(home, ".config", "rho", "library");
  questions = [];
  answer = true;
  npm = fakeNpm({ "@scope/name": "0.27.0", "pi-tools": "1.1.0" });
  writeUseCase(home);
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(home, { recursive: true });
});

const add = (sources: string[], options: Partial<AddOptions> = {}) =>
  addResources({
    libraryDir,
    sources,
    cwd: home,
    confirm: async (question) => {
      questions.push(question);
      return answer;
    },
    ...options,
  });
const list = async () =>
  (await readLibrary(libraryDir)).map((item) =>
    "scope" in item ? `${item.id} ${item.scope}` : `${item.id} ${item.version}`,
  );
const inLibrary = (path: string) => join(libraryDir, "use-cases", path);

const IMPORTED = [
  "coding/skills/commit user",
  "coding/skills/init-workflows repo",
  "coding/prompts/sprint.md user",
  "coding/agents/triage.md repo",
  "coding/workflows/sprint.js user",
  "coding/bin/test-slot user",
  "coding/packages/@tintinweb/pi-subagents 0.27.0",
];

test("an empty library has no resources", async () => {
  expect(await list()).toEqual([]);
});

test("imports a use-case folder, and says what it skipped", async () => {
  const result = await add(["coding"]);
  expect(await list()).toEqual(IMPORTED);
  expect(result.added).toHaveLength(7);
  expect(result.skipped).toEqual([
    "coding/claudecode: not a resource folder",
    "coding/common/rules: not a resource folder",
    "coding/pi/agents/notes.txt: not a .md file",
    "coding/pi/project-profile.example.json: not a resource folder",
  ]);
  expect(questions).toEqual([]);
  expect(statSync(inLibrary("coding/bin/test-slot")).mode & 0o111).not.toBe(0);
  expect(git(libraryDir, "log", "-1", "--format=%s")).toBe("Add 7 resources\n");
});

test("importing again asks before replacing, and removes nothing", async () => {
  await add(["coding"]);
  expect((await add(["coding"])).unchanged).toHaveLength(7);
  expect(questions).toEqual([]);

  write(home, "coding/common/skills/commit/SKILL.md", "new");
  write(home, "coding/common/skills/pr/SKILL.md");
  rmSync(join(home, "coding/pi/prompts/sprint.md"));
  answer = false;
  expect(await add(["coding"])).toMatchObject({
    added: ["coding/skills/pr"],
    replaced: [],
    kept: ["coding/skills/commit"],
  });
  expect(questions).toHaveLength(1);
  expect(questions[0]).toContain("coding/skills/commit");
  const skill = inLibrary("coding/skills/commit/SKILL.md");
  expect(readFileSync(skill, "utf8")).toBe("commit");

  answer = true;
  await add(["coding"]);
  expect(readFileSync(skill, "utf8")).toBe("new");
  expect(await list()).toContain("coding/prompts/sprint.md user");
});

test("replacing a skill removes files that are gone from it", async () => {
  write(home, "coding/common/skills/commit/old.md");
  await add(["coding"]);
  rmSync(join(home, "coding/common/skills/commit/old.md"));
  expect((await add(["coding"])).replaced).toEqual(["coding/skills/commit"]);
  expect(await readLibrary(libraryDir)).toHaveLength(7);
  expect(() => statSync(inLibrary("coding/skills/commit/old.md"))).toThrow();
});

test("changes nothing if the question can't be asked", async () => {
  await add(["coding"]);
  write(home, "coding/common/skills/commit/SKILL.md", "new");
  write(home, "coding/common/skills/pr/SKILL.md");
  const confirm = async () => {
    throw new Error("no terminal");
  };
  await expect(add(["coding"], { confirm })).rejects.toThrow("no terminal");
  expect(await list()).toEqual(IMPORTED);
});

test("adds single resources, by folder name, shape or --type", async () => {
  write(home, "extensions/plan-mode/index.ts");
  write(home, "extensions/plan-mode/node_modules/ms/index.js");
  write(home, "extensions/plan-mode/.git/config");
  write(home, "somewhere/think/SKILL.md");
  write(home, "somewhere/review.md");
  const useCase = "shared";
  await add(["extensions/plan-mode", "somewhere/think"], { useCase });
  await expect(add(["somewhere/review.md"], { useCase })).rejects.toThrow(
    "--type",
  );
  await add([join(home, "somewhere/review.md")], { useCase, type: "prompt" });
  expect(await list()).toEqual([
    "shared/skills/think user",
    "shared/extensions/plan-mode user",
    "shared/prompts/review.md user",
  ]);
  const copied = git(libraryDir, "ls-files", "use-cases/shared/extensions");
  expect(copied).toBe("use-cases/shared/extensions/plan-mode/index.ts\n");
});

test("records a package, and asks before changing its version", async () => {
  const useCase = "coding";
  await add(["npm:pi-tools@1.0.0"], { useCase });
  await add(["npm:pi-tools@1.0.0"], { useCase });
  expect(questions).toEqual([]);
  await add(["npm:pi-tools@1.1.0"], { useCase });
  expect(questions).toHaveLength(1);
  expect(questions[0]).toContain("pi-tools (new version: 1.1.0)");
  expect(await list()).toEqual(["coding/packages/pi-tools 1.1.0"]);
  expect(npm.asked).toEqual([]);
});

test.each([
  ["@scope/name", "extension", "@scope/name 0.27.0"],
  ["@scope/name", undefined, "@scope/name 0.27.0"],
  ["@scope/name", "package", "@scope/name 0.27.0"],
  ["@scope/name@0.1.0", "extension", "@scope/name 0.1.0"],
  ["pi-tools@1.0.0", undefined, "pi-tools 1.0.0"],
  ["npm:pi-tools", "extension", "pi-tools 1.1.0"],
  ["npm:pi-tools", undefined, "pi-tools 1.1.0"],
  ["npm:pi-tools@1.0.0", "extension", "pi-tools 1.0.0"],
  ["pi-tools", "package", "pi-tools 1.1.0"],
])("adds %s with type %s as a package", async (source, type, added) => {
  const { versions } = await add([source], { useCase: "x", type });
  expect(await list()).toEqual([`x/packages/${added}`]);
  const [id = "", version] = `x/packages/${added}`.split(" ");
  expect([...versions]).toEqual([[id, version]]);
  // A version that the user typed needs no question.
  const given = /.@/.test(source);
  expect(npm.asked).toHaveLength(given ? 0 : 1);
  expect(questions).toEqual(
    given
      ? []
      : [`npm's current version of ${added.replace(" ", " is ")}. Add it?`],
  );
});

test("takes a path that exists before a package with that name", async () => {
  write(home, "@scope/name/index.ts");
  write(home, "pi-tools/index.ts");
  const useCase = "x";
  await add(["@scope/name"], { useCase, type: "extension" });
  await add(["pi-tools"], { useCase });
  expect(await list()).toEqual([
    "x/extensions/name user",
    "x/extensions/pi-tools user",
  ]);
  await add(["pi-tools"], { useCase, type: "package" });
  await add(["npm:@scope/name"], { useCase });
  expect(npm.asked).toEqual(["pi-tools", "@scope/name"]);
});

test("suggests npm: for a name that isn't a path", async () => {
  const useCase = "x";
  const suggestion = "use npm:pi-tools.";
  for (const type of [undefined, "extension"]) {
    await expect(add(["pi-tools"], { useCase, type })).rejects.toThrow(
      suggestion,
    );
  }
  for (const [source, type] of [
    ["pi-tools", "skill"],
    ["tools.ts", "extension"],
    ["./pi-tools", undefined],
  ] as const) {
    await expect(add([source], { useCase, type })).rejects.toThrow(
      /doesn't exist\.$/,
    );
  }
  expect(npm.asked).toEqual([]);
});

test("adds nothing if the user doesn't want npm's version", async () => {
  answer = false;
  const sources = ["@scope/name", "npm:pi-tools", "coding/pi/bin/test-slot"];
  const result = await add(sources, { useCase: "x" });
  expect(result).toMatchObject({ added: [], replaced: [], kept: [] });
  expect(questions).toEqual([
    "These are npm's current versions:\n  @scope/name 0.27.0\n  pi-tools 1.1.0\nAdd them?",
  ]);
  expect(await list()).toEqual([]);
});

test("asks about npm's version only if the library has another", async () => {
  const useCase = "x";
  await add(["npm:pi-tools@1.1.0"], { useCase });
  expect((await add(["npm:pi-tools"], { useCase })).unchanged).toHaveLength(1);
  expect(questions).toEqual([]);
  npm.current["pi-tools"] = "1.2.0";
  await add(["npm:pi-tools"], { useCase });
  expect(questions).toHaveLength(1);
  expect(questions[0]).toContain("pi-tools (new version: 1.2.0)");
  expect(await list()).toEqual(["x/packages/pi-tools 1.2.0"]);
});

test("needs a use-case for anything but a use-case folder", async () => {
  await expect(add(["npm:pi-tools@1.0.0"])).rejects.toThrow("--use-case");
  await expect(add(["coding/pi/bin/test-slot"])).rejects.toThrow("--use-case");
  await add(["coding"], { useCase: "work" });
  expect(await list()).toContain("work/skills/commit user");
});

test("refuses what it can't use, without adding anything", async () => {
  const useCase = "coding";
  write(home, "extensions/needy/index.ts");
  write(home, "extensions/needy/package.json", '{"dependencies":{"ms":"1"}}');
  mkdirSync(join(home, "empty"));
  for (const [source, options, message] of [
    ["missing", {}, "doesn't exist"],
    ["empty", {}, "can't tell"],
    ["empty", { type: "skill" }, "a folder with a SKILL.md"],
    ["empty", { type: "theme" }, "no resource type"],
    ["extensions/needy", {}, "npm packages"],
    ["npm:pi-tools@latest", {}, "exact version"],
    ["pi-tools@^1", { type: "package" }, "exact version"],
    ["@scope/name@latest", { type: "extension" }, "exact version"],
    ["npm:missing", {}, "no public package"],
    ["npm:pi-tools@1.0.0", { type: "agent" }, "a package, not an agent"],
    ["git:github.com/a/b@v1", {}, "isn't supported"],
    ["coding", { useCase: "../x" }, "can't be a use-case name"],
  ] as const) {
    await expect(add([source], { useCase, ...options })).rejects.toThrow(
      message,
    );
  }
  const mixed = ["coding/pi/bin/test-slot", "missing"];
  await expect(add(mixed, { useCase })).rejects.toThrow("doesn't exist");
  expect(await list()).toEqual([]);
});

test("refuses symlinks anywhere in what it copies", async () => {
  write(home, "secret", "key");
  const secret = join(home, "secret");
  const link = (target: string, path: string) => {
    symlinkSync(target, join(home, path));
    return path;
  };
  mkdirSync(join(home, "bin"));
  const useCase = "x";
  await expect(add([link(secret, "bin/key")], { useCase })).rejects.toThrow(
    "symlink",
  );
  const inSkill = link(secret, "coding/common/skills/commit/key");
  await expect(add(["coding"])).rejects.toThrow("symlink");
  rmSync(join(home, inSkill));
  const folder = link(join(home, "bin"), "coding/pi/extensions");
  await expect(add(["coding"])).rejects.toThrow("symlink");
  rmSync(join(home, folder));
  mkdirSync(join(home, "other"));
  link(join(home, "coding", "pi"), "other/pi");
  await expect(add(["other"])).rejects.toThrow("symlink");
  expect(await list()).toEqual([]);
});

test("keeps a script's permission to run, and notices if it changes", async () => {
  await add(["coding"]);
  chmodSync(join(home, "coding/pi/bin/test-slot"), 0o644);
  expect((await add(["coding"])).replaced).toEqual(["coding/bin/test-slot"]);
});

test("refuses one name in both common/ and pi/", async () => {
  write(home, "coding/pi/skills/commit/SKILL.md");
  await expect(add(["coding"])).rejects.toThrow("comes from two places");
});

test("refuses a name that differs only by case", async () => {
  await add(["coding"]);
  write(home, "more/skills/Commit/SKILL.md", "other");
  await expect(
    add(["more/skills/Commit"], { useCase: "coding" }),
  ).rejects.toThrow("upper and lower case");
  expect(await list()).toEqual(IMPORTED);
});
