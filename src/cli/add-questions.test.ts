import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { readLibrary } from "../core/library.ts";
import {
  fakeNpm,
  fakeSandboxes,
  tempHome,
  write,
  writeUseCase,
} from "../core/test-helpers.ts";
import { type Answer, fakeUi } from "./fake-prompts.ts";
import { type Actions, createProgram } from "./program.ts";

let home: string;
let libraryDir: string;

beforeEach(() => {
  home = tempHome();
  libraryDir = join(home, ".config", "rho", "library");
  vi.stubEnv("HOME", home);
  fakeNpm({ "@a/b": "2.0.0" });
  writeUseCase(home);
  write(home, "my skills/think/SKILL.md");
  write(home, "plan-mode/index.ts");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(home, { recursive: true });
});

async function add(answers: Answer[] | undefined, options = "") {
  const { ui, asked, said, printed, left } = fakeUi(answers);
  const program = createProgram("1.2.3", [], {} as Actions, {
    cwd: home,
    home,
    sandboxes: fakeSandboxes().sandboxes,
    ui,
  });
  const args = ["resource", "add", ...options.split(" ").filter(Boolean)];
  const error = await program.parseAsync(args, { from: "user" }).then(
    () => undefined,
    (error: Error) => error.message,
  );
  return { asked, said: said.join("\n"), printed, error, left };
}
const ids = async () => (await readLibrary(libraryDir)).map(({ id }) => id);

test("asks for a name first when there are no use-cases", async () => {
  const { asked, said, error } = await add([
    "My Work",
    "work",
    "skill",
    "coding/common/skills/commit",
  ]);
  expect(error).toBeUndefined();
  expect(said).toContain("can't be a use-case name");
  expect(asked.map(({ message }) => message)).toEqual([
    "Name of the new use-case",
    "What type of resource?",
    "Path of the skill",
  ]);
  expect(asked[1]?.choices?.[0]).toBe("skill      a folder with a SKILL.md");
  expect(await ids()).toEqual(["work/skills/commit"]);
});

test("lists the use-cases, and can create another", async () => {
  await add(["work", "skill", "coding/common/skills/commit"]);
  const { asked } = await add(["work", "agent", "coding/pi/agents/triage.md"]);
  expect(asked[0]?.choices).toEqual(["work", "a new use-case"]);
  await add(["a new use-case", "fun", "agent", "coding/pi/agents/triage.md"]);
  expect(await ids()).toEqual([
    "fun/agents/triage.md",
    "work/skills/commit",
    "work/agents/triage.md",
  ]);
});

test("takes a package or a path for an extension", async () => {
  const options = "--use-case work --type extension";
  await add(["@tintinweb/pi-subagents@0.27.0"], options);
  await add(["npm:pi-tools@1.0.0"], options);
  await add(["pi-other@1.0.0"], options);
  await add(["./plan-mode"], options);
  expect(await ids()).toEqual([
    "work/extensions/plan-mode",
    "work/packages/@tintinweb/pi-subagents",
    "work/packages/pi-other",
    "work/packages/pi-tools",
  ]);
});

test("looks up the version of a package, and asks before adding it", async () => {
  const options = "--use-case work --type extension";
  const refused = await add(["@a/b", false], options);
  expect(refused.asked.map(({ message }) => message)).toEqual([
    "Package, or a path",
    "npm's current version of @a/b is 2.0.0. Add it?",
  ]);
  expect(refused.printed).toEqual(["Nothing was added."]);
  expect(await ids()).toEqual([]);
  const { printed } = await add(["@a/b", true], options);
  expect(printed).toEqual(["Added:", "  work/packages/@a/b 2.0.0"]);
});

test("explains a bad answer and asks again", async () => {
  mkdirSync(join(home, "empty"));
  const { said, error, left } = await add(
    ["", "@a/none", "pi-tools@latest", "missing", "empty", "plan-mode"],
    "--use-case work --type extension",
  );
  expect({ error, left }).toEqual({ error: undefined, left: [] });
  expect(said).toContain("Type an answer");
  expect(said).toContain("no public package named @a/none");
  expect(said.match(/needs an exact version/g)).toHaveLength(1);
  expect(said).toContain("missing doesn't exist");
  expect(said).toContain("empty isn't an extension");
  expect(await ids()).toEqual(["work/extensions/plan-mode"]);
});

test("reads paths the way a shell would", async () => {
  for (const [i, path] of [
    "~/my skills/think",
    "my\\ skills/think",
    `'${home}/my skills/think'`,
  ].entries()) {
    await add([path], `--use-case work${"x".repeat(i)} --type skill`);
  }
  expect(await ids()).toHaveLength(3);
});

test("still asks before replacing a changed resource", async () => {
  const options = "--use-case work --type package";
  await add(["pi-tools@1.0.0"], options);
  const { asked } = await add(["pi-tools@1.1.0", false], options);
  expect(asked[1]?.message).toContain("Replace them?");
  expect(await readLibrary(libraryDir)).toMatchObject([{ version: "1.0.0" }]);
});

test("adds nothing if cancelled at any question, or without a terminal", async () => {
  for (const answers of [[], ["work"], ["work", "skill"]]) {
    expect((await add(answers)).error).toContain("nothing was added");
  }
  expect((await add(undefined)).error).toContain("Without a terminal");
  expect(await ids()).toEqual([]);
});
