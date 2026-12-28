import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { readLibrary } from "../core/library.ts";
import {
  fakeSandboxes,
  tempHome,
  write,
  writeUseCase,
} from "../core/test-helpers.ts";
import { type Actions, createProgram } from "./program.ts";

let home: string;
let libraryDir: string;

beforeEach(() => {
  home = tempHome();
  libraryDir = join(home, ".config", "rho", "library");
  vi.stubEnv("HOME", home);
  writeUseCase(home);
  write(home, "my skills/think/SKILL.md");
  write(home, "plan-mode/index.ts");
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true });
});

/** Types one answer at each prompt, then Ctrl+D. */
async function add(answers: string[] | undefined, options = "") {
  const input = new PassThrough();
  const output = new PassThrough();
  const left = [...(answers ?? [])];
  let shown = "";
  output.on("data", (chunk) => {
    shown += chunk;
    if (!/(: |\] )$/.test(String(chunk))) return;
    // Like a person, answer only once the question is being waited on.
    setImmediate(() => {
      const next = left.shift();
      if (next === undefined) input.end();
      else input.write(`${next}\n`);
    });
  });
  const program = createProgram("1.2.3", [], {} as Actions, {
    libraryDir,
    cwd: home,
    home,
    sandboxes: fakeSandboxes().sandboxes,
    ui: {
      print: () => {},
      notify: () => {},
      terminal: answers && { input, output },
    },
  });
  const args = ["resource", "add", ...options.split(" ").filter(Boolean)];
  const error = await program.parseAsync(args, { from: "user" }).then(
    () => undefined,
    (error: Error) => error.message,
  );
  return { shown, error, left };
}
const ids = async () => (await readLibrary(libraryDir)).map(({ id }) => id);

test("asks for a name first when there are no use-cases", async () => {
  const { shown, error } = await add([
    "My Work",
    "work",
    "1",
    "coding/common/skills/commit",
  ]);
  expect(error).toBeUndefined();
  expect(shown).toContain("can't be a use-case name");
  expect(shown).toContain("  1  skill      a folder with a SKILL.md\n");
  expect(shown).not.toContain("(new use-case)");
  expect(await ids()).toEqual(["work/skills/commit"]);
});

test("lists the use-cases, and can create another", async () => {
  await add(["work", "skill", "coding/common/skills/commit"]);
  const { shown } = await add([
    "0",
    "3",
    "1",
    "agent",
    "coding/pi/agents/triage.md",
  ]);
  expect(shown).toContain("  1  work\n  2  (new use-case)\n");
  await add(["2", "fun", "4", "coding/pi/agents/triage.md"]);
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

test("explains a bad answer and asks again", async () => {
  mkdirSync(join(home, "empty"));
  const { shown, error } = await add(
    ["", "@a/b", "pi-tools@latest", "missing", "empty", "plan-mode"],
    "--use-case work --type extension",
  );
  expect(error).toBeUndefined();
  expect(shown.match(/needs an exact version/g)).toHaveLength(2);
  expect(shown).toContain("missing doesn't exist");
  expect(shown).toContain("empty isn't an extension");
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
  const { shown } = await add(["pi-tools@1.1.0", "n"], options);
  expect(shown).toContain("Replace them?");
  expect(await readLibrary(libraryDir)).toMatchObject([{ version: "1.0.0" }]);
});

test("adds nothing if cancelled at any question, or without a terminal", async () => {
  for (const answers of [[], ["work"], ["work", "1"]]) {
    expect((await add(answers)).error).toContain("nothing was added");
  }
  expect((await add(undefined)).error).toContain("Without a terminal");
  expect(await ids()).toEqual([]);
});
