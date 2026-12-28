import type { Command } from "commander";
import { expect, test } from "vitest";
import type { Project } from "../core/project.ts";
import { createProgram, splitArgs } from "./program.ts";

const project = (id: string, folderExists: boolean): Project => ({
  id,
  folder: `/code/${id}`,
  folderExists,
  skillsDir: "",
  extensionsDir: "",
});

async function run(args: string[], projects: Project[] = []) {
  let out = "";
  let err = "";
  const calls: string[] = [];
  const { own, pi } = splitArgs(args);
  const program = createProgram("1.2.3", pi, {
    init: async () => {
      calls.push("init");
    },
    launch: async (piArgs) => {
      calls.push(["launch", ...piArgs].join(" "));
    },
    listProjects: async () => projects,
    print: (line) => {
      out += `${line}\n`;
    },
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
    code = (error as { exitCode: number }).exitCode;
  }
  return { out, err, code, calls };
}

test("prints its version", async () => {
  const result = await run(["--version"]);
  expect(result).toEqual({ out: "1.2.3\n", err: "", code: 0, calls: [] });
});

test("prints help instead of launching with no command", async () => {
  const result = await run([]);
  expect(result.err).toContain("Usage: rho");
  expect(result.calls).toEqual([]);
});

test("passes everything after -- to Pi", async () => {
  const result = await run(["launch", "--", "--continue", "--version", "--"]);
  expect(result.calls).toEqual(["launch --continue --version --"]);
});

test.each([[["init"]], [["project", "list"]]])(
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
    "app    /code/app\nnotes  /code/notes  (folder not found)\n",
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
