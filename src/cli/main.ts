#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { UserError } from "../core/errors.ts";
import { init } from "../core/init.ts";
import { launch } from "../core/launch.ts";
import { storagePaths } from "../core/paths.ts";
import { listProjects } from "../core/project.ts";
import { sbx } from "../core/sbx.ts";
import { chooseProject } from "./choose.ts";
import { createProgram, splitArgs } from "./program.ts";

const packageFile = new URL("../../package.json", import.meta.url);
const { version } = JSON.parse(readFileSync(packageFile, "utf8")) as {
  version: string;
};

const args = splitArgs(process.argv.slice(2));
const context = {
  cwd: process.cwd(),
  home: homedir(),
  sandboxes: sbx,
  notify: (message: string) => console.error(message),
};
const program = createProgram(version, args.pi, {
  async init() {
    await init(context);
  },
  async launch(piArgs, projectId) {
    process.exitCode = await launch({ ...context, piArgs, projectId });
  },
  async chooseProject(projects) {
    if (!process.stdin.isTTY) {
      throw new UserError(
        "--interactive needs a terminal. Give a project ID instead.",
      );
    }
    return chooseProject(projects, process.stdin, process.stderr);
  },
  listProjects: () => listProjects(storagePaths(context.home).projectsDir),
  print: (line) => console.log(line),
});

try {
  await program.parseAsync(args.own, { from: "user" });
} catch (error) {
  if (!(error instanceof UserError)) throw error;
  console.error(`error: ${error.message}`);
  process.exitCode = 1;
}
