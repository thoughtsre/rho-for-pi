import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  fakeSandboxes,
  git,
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
  writeUseCase(home);
  write(home, "shared/skills/think/SKILL.md");
});
afterEach(() => rmSync(home, { recursive: true }));

/** Runs a command. `typed` stands for a terminal, and ends with Ctrl+D. */
async function rho(command: string, typed?: string) {
  const lines: string[] = [];
  let shown = "";
  const input = new PassThrough();
  const output = new PassThrough();
  output.on("data", (chunk) => {
    shown += chunk;
  });
  input.end(typed);
  const program = createProgram("1.2.3", [], {} as Actions, {
    libraryDir,
    cwd: home,
    home,
    sandboxes: fakeSandboxes().sandboxes,
    ui: {
      print: (line) => lines.push(line),
      notify: (line) => lines.push(line),
      terminal: typed === undefined ? undefined : { input, output },
    },
  });
  await program.parseAsync(command.split(" "), { from: "user" });
  return { out: lines.join("\n"), shown };
}
const profile = (name: string) =>
  JSON.parse(readFileSync(profilePath(name), "utf8"));
const profilePath = (name: string) =>
  join(libraryDir, "profiles", `${name}.json`);
const picks = (name: string) =>
  profile(name).resources.map((item: { resource: string }) => item.resource);

test("adds, lists and removes resources", async () => {
  const added = await rho("resource add coding shared");
  expect(added.out).toContain("Added:\n  coding/skills/commit");
  expect(added.out).toContain("Skipped:\n  coding/claudecode");

  const { out } = await rho("resource list");
  expect(out.split("\n")).toEqual(
    [
      "RESOURCE  DETAILS",
      "coding/skills/commit",
      "coding/skills/init-workflows              repo-level",
      "coding/prompts/sprint.md",
      "coding/agents/triage.md                   repo-level",
      "coding/workflows/sprint.js",
      "coding/bin/test-slot",
      "coding/packages/@tintinweb/pi-subagents  0.27.0",
      "shared/skills/think",
    ].map((line) =>
      line.replace(/^(\S+)\s+(\S+)$/, (_, a, b) => `${a.padEnd(39)}  ${b}`),
    ),
  );
  const json = JSON.parse((await rho("resource list --json")).out);
  expect(json[0]).toEqual({
    id: "coding/skills/commit",
    useCase: "coding",
    type: "skill",
    name: "commit",
    scope: "user",
  });

  await rho("resource remove coding/skills/commit", "n\n");
  expect((await rho("resource list")).out).toContain("coding/skills/commit");
  await expect(rho("resource remove coding/skills/commit")).rejects.toThrow(
    "--yes",
  );
  await rho("resource remove coding/skills/commit -y");
  await rho("resource remove coding/packages/@tintinweb/pi-subagents", "y\n");
  const left = (await rho("resource list")).out;
  expect(left).not.toContain("coding/skills/commit");
  expect(left).not.toContain("pi-subagents");
  await expect(rho("resource remove nope -y")).rejects.toThrow("no resource");
});

test("says how to start when there is nothing yet", async () => {
  expect((await rho("resource list")).out).toContain("rho resource add");
  expect((await rho("resource list --json")).out).toBe("[]");
  expect((await rho("profile list")).out).toContain("rho profile create");
  expect((await rho("profile list --json")).out).toBe("[]");
  await expect(rho("profile create coding", "\n")).rejects.toThrow("empty");
});

test("creates a profile from picked numbers, ranges and use-cases", async () => {
  await rho("resource add coding shared");
  const { out, shown } = await rho("profile create mine", "1-2, 7 shared\n\n");
  expect(shown).toContain("  1 [ ] skills/commit\n");
  expect(shown).toContain("  2 [x] skills/init-workflows  (repo-level)\n");
  expect(shown).toContain("shared\n  8 [x] skills/think\n");
  expect(out).toContain("Saved profile mine: 4 resources");
  expect(profile("mine")).toEqual({
    schemaVersion: 1,
    name: "mine",
    resources: [
      { resource: "coding/skills/commit", scope: "user" },
      { resource: "coding/skills/init-workflows", scope: "repo" },
      { resource: "shared/skills/think", scope: "user" },
    ],
    packages: ["npm:@tintinweb/pi-subagents@0.27.0"],
    settings: {},
  });
  expect(git(libraryDir, "status", "--porcelain")).toBe("");
  await expect(rho("profile create mine", "1\n\n")).rejects.toThrow("exists");
});

test("saves nothing without a pick, a terminal or a final Enter", async () => {
  await rho("resource add coding");
  const nothing = rho("profile create mine", "\n99\n6-9\nnope\n0\n");
  await expect(nothing).rejects.toThrow("nothing was saved");
  await expect(rho("profile create mine", "1\n")).rejects.toThrow("Cancelled");
  await expect(rho("profile create mine")).rejects.toThrow("terminal");
  await expect(rho("profile create ../x", "1\n\n")).rejects.toThrow("can't be");
  expect((await rho("profile list --json")).out).toBe("[]");
});

test("asks again when two picks have the same name", async () => {
  write(home, "other/skills/Commit/SKILL.md");
  await rho("resource add coding other");
  const { shown } = await rho("profile create mine", "1 other\n\n-other\n\n");
  expect(shown).toContain("have the same name. Pick one.");
  expect(picks("mine")).toEqual(["coding/skills/commit"]);
});

test("edit marks the current picks, and keeps settings and scopes", async () => {
  await rho("resource add coding shared");
  await rho("profile create mine", "1-3\n\n");
  const edited = {
    ...profile("mine"),
    packages: ["npm:by-hand@1.0.0"],
    settings: { hideThinkingBlock: true },
  };
  edited.resources[0].scope = "repo";
  writeFileSync(profilePath("mine"), JSON.stringify(edited));

  const { shown } = await rho("profile edit mine", "-2-3 shared\n\n");
  expect(shown).toContain("  1 [x] skills/commit\n");
  expect(profile("mine")).toEqual({
    ...edited,
    resources: [
      { resource: "coding/skills/commit", scope: "repo" },
      { resource: "shared/skills/think", scope: "user" },
    ],
  });
});

test("edit takes a package's new version, and drops missing resources", async () => {
  await rho("resource add coding");
  await rho("profile create mine", "coding\n\n");
  await rho(
    "resource add npm:@tintinweb/pi-subagents@0.28.0 --use-case coding -y",
  );
  rmSync(join(libraryDir, "use-cases/coding/skills/commit"), {
    recursive: true,
  });
  expect((await rho("profile show mine")).out).toMatch(
    /coding\/skills\/commit +user-level, not in the library/,
  );
  const { out } = await rho("profile edit mine", "\n");
  expect(out).toContain("Dropped coding/skills/commit");
  expect(out).toContain("changed from 0.27.0 to 0.28.0");
  expect(profile("mine").packages).toEqual([
    "npm:@tintinweb/pi-subagents@0.28.0",
  ]);
  expect(picks("mine")).not.toContain("coding/skills/commit");
});

test("a resource can't be removed while a profile uses it", async () => {
  await rho("resource add coding");
  await rho("profile create mine", "1 7\n\n");
  for (const id of ["skills/commit", "packages/@tintinweb/pi-subagents"]) {
    await expect(rho(`resource remove coding/${id} -y`)).rejects.toThrow(
      "still used by: mine",
    );
  }
  await rho("resource remove coding/prompts/sprint.md -y");
  await rho("profile remove mine", "y\n");
  await rho("resource remove coding/skills/commit -y");
  await expect(rho("profile show mine")).rejects.toThrow("no profile");
  await expect(rho("profile remove ../../models -y")).rejects.toThrow(
    "can't be a profile name",
  );
});

test("shows a profile, as text and JSON", async () => {
  await rho("resource add coding");
  await rho("profile create mine", "1 7\n\n");
  expect((await rho("profile list")).out).toBe(
    "PROFILE  RESOURCES\nmine     2",
  );
  const { out } = await rho("profile show mine");
  expect(out).toContain(`File: ${profilePath("mine")}`);
  const json = JSON.parse((await rho("profile show mine --json")).out);
  expect(json).toEqual({
    name: "mine",
    file: profilePath("mine"),
    resources: [{ resource: "coding/skills/commit", scope: "user" }],
    packages: ["npm:@tintinweb/pi-subagents@0.27.0"],
    settings: {},
  });
});
