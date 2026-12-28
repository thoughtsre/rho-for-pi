#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { doctor } from "../core/doctor.ts";
import { UserError } from "../core/errors.ts";
import { init } from "../core/init.ts";
import { launch } from "../core/launch.ts";
import { readMachine } from "../core/machine.ts";
import { storagePaths } from "../core/paths.ts";
import { listProjects } from "../core/project.ts";
import { sbx } from "../core/sbx.ts";
import { listSessions, resume } from "../core/sessions.ts";
import { chooseCommand } from "./menu.ts";
import { type Actions, createProgram, splitArgs } from "./program.ts";
import { clackPrompts } from "./prompts.ts";
import { printOver, spin, type Ui } from "./ui.ts";

const packageFile = new URL("../../package.json", import.meta.url);
const { version, engines } = JSON.parse(readFileSync(packageFile, "utf8")) as {
  version: string;
  engines: { node: string };
};

const args = splitArgs(process.argv.slice(2));
const home = homedir();
const cwd = process.cwd();
const { libraryDir, projectsDir } = storagePaths(home);
// Questions and progress go to stderr, so that they don't mix with results.
const { stdin, stderr } = process;
const ui: Ui = {
  print: (line) => console.log(line),
  notify: (line) => printOver(stderr, line),
  busy: (message, work) =>
    stderr.isTTY ? spin(stderr, message, work) : work(),
  prompts:
    stdin.isTTY && stderr.isTTY
      ? clackPrompts({ input: stdin, output: stderr })
      : undefined,
};
const context = { cwd, home, sandboxes: sbx, notify: ui.notify };
const actions: Actions = {
  async init(choices) {
    await init({ ...context, ...choices });
  },
  async launch(piArgs, projectId) {
    process.exitCode = await launch({ ...context, piArgs, projectId });
  },
  listProjects: () => listProjects(projectsDir),
  listSessions: () => listSessions(context),
  async resume(sessionId) {
    process.exitCode = await resume({ ...context, sessionId });
  },
  doctor: async () =>
    doctor({
      ...context,
      machine: await readMachine(),
      nodeRange: engines.node,
    }),
};
const program = createProgram(version, args.pi, actions, {
  libraryDir,
  cwd,
  home,
  sandboxes: sbx,
  ui,
});

try {
  const own =
    process.argv.length === 2 && ui.prompts
      ? await chooseCommand(program, ui.prompts)
      : args.own;
  if (own) await program.parseAsync(own, { from: "user" });
} catch (error) {
  if (!(error instanceof UserError)) throw error;
  console.error(`error: ${error.message}`);
  // Don't wait for a request to a server that the user stopped waiting for.
  process.exit(1);
}
