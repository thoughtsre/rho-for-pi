import { type Command, CommanderError } from "commander";
import { expect, test } from "vitest";
import { type LaunchEvent, NoProjectError } from "../core/launch.ts";
import type { Project } from "../core/project.ts";
import type { Session } from "../core/sessions.ts";
import { fakeSandboxes } from "../core/test-helpers.ts";
import { type Answer, fakeUi } from "./fake-prompts.ts";
import { createProgram, type InitChoices, splitArgs } from "./program.ts";

const project = (id: string, folderExists: boolean): Project => ({
  id,
  folder: `/code/${id}`,
  folderExists,
  dir: "",
  packages: [],
  settings: {},
});

async function run(
  args: string[],
  projects: Project[] = [],
  { answers, outside }: { answers?: Answer[]; outside?: boolean } = {},
) {
  const { ui, asked, said, printed } = fakeUi(answers);
  let out = "";
  let err = "";
  const calls: string[] = [];
  const { own, pi } = splitArgs(args);
  const actions = {
    init: async ({ profile, mode }: InitChoices) => {
      calls.push(["init", profile, mode].filter(Boolean).join(" "));
    },
    launch: async (piArgs: string[], id = "current", prepared = false) => {
      if (outside && id === "current") throw new NoProjectError("not one");
      const command = prepared ? "launch prepared" : "launch";
      calls.push([command, id, ...piArgs].join(" "));
    },
    prepareLaunch: async (
      report: (event: LaunchEvent) => void,
      id = "current",
    ) => {
      calls.push(`prepare ${id}`);
      report({ type: "started", step: "folder" });
      report({ type: "ready", sandbox: "s" });
    },
    listProjects: async () => projects,
    listSessions: async (): Promise<Session[]> => [],
    resume: async (id: string) => {
      calls.push(`resume ${id}`);
    },
    doctor: async () => [],
    wizard: async () => ({ outcome: "unchanged", code: 0 }) as const,
  };
  const program = createProgram("1.2.3", pi, actions, {
    cwd: "/nowhere",
    home: "/nowhere",
    sandboxes: fakeSandboxes().sandboxes,
    ui,
  });
  // Commander doesn't pass these settings on to existing subcommands.
  const capture = (command: Command) => {
    command.exitOverride().configureOutput({
      writeOut: (text) => {
        out += text;
      },
      writeErr: (text) => {
        err += text;
      },
    });
    command.commands.forEach(capture);
  };
  capture(program);
  let code = 0;
  try {
    await program.parseAsync(own, { from: "user" });
  } catch (error) {
    if (!(error instanceof CommanderError)) throw error;
    code = error.exitCode;
  }
  for (const line of printed) out += `${line}\n`;
  return { out, err, code, calls, asked, said };
}

test("prints its version", async () => {
  const result = await run(["--version"]);
  expect(result).toMatchObject({
    out: "1.2.3\n",
    err: "",
    code: 0,
    calls: [],
  });
});

test("prints help instead of launching with no command", async () => {
  const result = await run([]);
  expect(result.err).toContain("Usage: rho");
  expect(result.calls).toEqual([]);
});

test("passes everything after -- to Pi", async () => {
  const result = await run(["launch", "--", "--continue", "--version", "--"]);
  expect(result.calls).toEqual(["launch current --continue --version --"]);
});

test.each([[["init"]], [["project", "list"]], [["resume"]], [["doctor"]]])(
  "rejects Pi options for %j",
  async (command) => {
    const result = await run([...command, "--", "--continue"]);
    expect(result.err).toContain("only");
    expect(result).toMatchObject({ code: 1, out: "", calls: [] });
  },
);

test("rejects an unknown command", async () => {
  const result = await run(["nonsense"]);
  expect(result.err).toContain("error:");
  expect(result).toMatchObject({ code: 1, calls: [] });
});

test("lists projects and marks missing folders", async () => {
  const projects = [project("app", true), project("notes", false)];
  expect((await run(["project", "list"], projects)).out).toBe(
    "PROJECT  FOLDER\napp      /code/app\nnotes    /code/notes  (folder not found)\n",
  );
  const json = await run(["project", "list", "--json"], projects);
  expect(JSON.parse(json.out)).toEqual([
    { id: "app", folder: "/code/app", folderExists: true },
    { id: "notes", folder: "/code/notes", folderExists: false },
  ]);
});

test("explains an empty list, except in JSON", async () => {
  expect((await run(["project", "list"])).out).toContain("rho init");
  expect((await run(["project", "list", "--json"])).out).toBe("[]\n");
});

test("launches a project by ID", async () => {
  const result = await run(["launch", "app", "--", "--continue"]);
  expect(result.calls).toEqual(["launch app --continue"]);
});

test("prepares a launch in steps, and then runs only Pi", async () => {
  const prepared = await run(["launch", "app", "--prepare", "--json"]);
  expect(prepared.calls).toEqual(["prepare app"]);
  expect(
    prepared.out
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line)),
  ).toEqual([
    { type: "started", step: "folder" },
    { type: "ready", sandbox: "s" },
  ]);
  expect((await run(["launch", "--prepare"])).out).toBe("");
  const args = ["launch", "app", "--prepared", "--", "--continue"];
  expect((await run(args)).calls).toEqual(["launch prepared app --continue"]);
  for (const wrong of [
    ["launch", "--json"],
    ["launch", "--prepare", "--prepared"],
    ["launch", "--prepare", "--interactive"],
    ["launch", "--prepare", "--", "--continue"],
  ]) {
    expect(await run(wrong)).toMatchObject({ code: 1, calls: [] });
  }
});

test("launches the chosen project, offering only those with a folder", async () => {
  const projects = [
    project("app", true),
    project("gone", false),
    project("notes", true),
  ];
  const args = ["launch", "-i", "--", "--continue"];
  const result = await run(args, projects, { answers: ["notes"] });
  expect(result.asked[0]?.choices).toEqual([
    "app    /code/app",
    "notes  /code/notes",
  ]);
  expect(result.calls).toEqual(["launch notes --continue"]);
});

test("launches nothing if no project is chosen", async () => {
  const choices = [project("app", true)];
  await expect(
    run(["launch", "--interactive"], choices, { answers: [] }),
  ).rejects.toThrow("No project was chosen");
  await expect(run(["launch", "--interactive"], choices)).rejects.toThrow(
    "needs a terminal",
  );
  await expect(run(["launch", "--interactive"])).rejects.toThrow("rho init");
});

test("launch offers other projects outside a project", async () => {
  const args = ["launch", "--", "--continue"];
  const projects = [project("app", true), project("gone", false)];
  const result = await run(args, projects, { outside: true, answers: ["app"] });
  expect(result.said).toEqual([expect.stringContaining("rho init")]);
  expect(result.asked[0]?.choices).toEqual(["app  /code/app"]);
  expect(result.calls).toEqual(["launch app --continue"]);
  await expect(
    run(args, projects, { outside: true, answers: [] }),
  ).rejects.toThrow("No project was chosen");
});

test("launch only fails outside a project if it can't offer others", async () => {
  const [app, gone] = [project("app", true), project("gone", false)];
  await expect(run(["launch"], [app], { outside: true })).rejects.toThrow(
    "not one",
  );
  await expect(
    run(["launch"], [gone], { outside: true, answers: ["gone"] }),
  ).rejects.toThrow("not one");
});

test("refuses an ID together with --interactive", async () => {
  const result = await run(["launch", "app", "-i"], [project("app", true)]);
  expect(result).toMatchObject({ code: 1, calls: [] });
});

test("init takes a profile and one way to apply it", async () => {
  expect((await run(["init"])).calls).toEqual(["init"]);
  expect((await run(["init", "--profile", "a", "--update"])).calls).toEqual([
    "init a update",
  ]);
  expect((await run(["init", "--reset"])).calls).toEqual(["init reset"]);
  const both = await run(["init", "--update", "--reset"]);
  expect(both).toMatchObject({ code: 1, calls: [] });
});
