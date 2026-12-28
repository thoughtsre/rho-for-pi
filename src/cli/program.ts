import { Command, Option } from "commander";
import { UserError } from "../core/errors.ts";
import type { InitOptions } from "../core/init.ts";
import type { Project } from "../core/project.ts";
import type { Sandboxes } from "../core/sandbox.ts";
import { addProfileCommand } from "./profile-command.ts";
import { addResourceCommand } from "./resource-command.ts";
import { addSandboxCommand } from "./sandbox-command.ts";
import { addSessionCommands, type SessionActions } from "./session-commands.ts";
import { confirmer, initQuestions, type Ui } from "./ui.ts";

export type InitChoices = Pick<
  InitOptions,
  "profile" | "mode" | "ask" | "confirm"
>;

export interface Actions extends SessionActions {
  init: (choices: InitChoices) => Promise<void>;
  /** Without a project ID, launch the current folder's project. */
  launch: (piArgs: string[], projectId?: string) => Promise<void>;
  /** Resolves to undefined if the user cancels. */
  chooseProject: (projects: Project[]) => Promise<Project | undefined>;
  listProjects: () => Promise<Project[]>;
}

export interface Context {
  libraryDir: string;
  cwd: string;
  home: string;
  sandboxes: Sandboxes;
  ui: Ui;
}

/** Everything after `--` is for Pi. */
export function splitArgs(args: string[]): { own: string[]; pi: string[] } {
  const at = args.indexOf("--");
  if (at === -1) return { own: args, pi: [] };
  return { own: args.slice(0, at), pi: args.slice(at + 1) };
}

export function createProgram(
  version: string,
  piArgs: string[],
  actions: Actions,
  context: Context,
): Command {
  const { libraryDir, cwd, ui } = context;
  const program = new Command("rho")
    .description(
      "Run the Pi coding agent in a sandbox that can only see the current project.",
    )
    .version(version)
    .hook("preAction", (_program, command) => {
      if (piArgs.length > 0 && command.name() !== "launch") {
        command.error('error: only "rho launch" takes options after --');
      }
    });

  program
    .command("init")
    .description(
      "make the current repo or folder a project, or apply a profile to it",
    )
    .option("--profile <name>", "the profile to apply")
    .addOption(
      new Option(
        "--update",
        "for an existing project: add the profile, and keep the rest",
      ).conflicts("reset"),
    )
    .option(
      "--reset",
      "for an existing project: replace everything with the profile",
    )
    .option("-y, --yes", "overwrite and remove without asking")
    .action(
      (options: {
        profile?: string;
        update?: true;
        reset?: true;
        yes?: true;
      }) =>
        actions.init({
          profile: options.profile,
          mode: options.update ? "update" : options.reset && "reset",
          ask: initQuestions(ui),
          confirm: confirmer(ui, options.yes),
        }),
    );

  program
    .command("launch")
    .description("run Pi in a project's sandbox")
    .usage("[options] [project] [-- <pi options>]")
    .argument("[project]", "project ID (default: the current folder's project)")
    .option("-i, --interactive", "choose the project from a list")
    .action(
      async (
        id: string | undefined,
        options: { interactive?: true },
        command: Command,
      ) => {
        if (!options.interactive) return actions.launch(piArgs, id);
        if (id) {
          command.error("error: use either a project ID or --interactive");
        }
        const projects = (await actions.listProjects()).filter(
          (project) => project.folderExists,
        );
        if (projects.length === 0) {
          throw new UserError(
            'There are no projects to choose from. Run "rho init" in a folder to add one.',
          );
        }
        const chosen = await actions.chooseProject(projects);
        if (!chosen) throw new UserError("No project was chosen.");
        return actions.launch(piArgs, chosen.id);
      },
    );

  addSessionCommands(program, actions, ui);

  program
    .command("project")
    .description("manage projects")
    .command("list")
    .description("list projects and their folders")
    .option("--json", "print JSON")
    .action(async (options: { json?: true }) => {
      const projects = await actions.listProjects();
      if (options.json) {
        const data = projects.map(({ id, folder, folderExists }) => ({
          id,
          folder,
          folderExists,
        }));
        ui.print(JSON.stringify(data, null, 2));
        return;
      }
      if (projects.length === 0) {
        ui.print('No projects yet. Run "rho init" in a folder to add one.');
      }
      const width = Math.max(...projects.map(({ id }) => id.length));
      for (const { id, folder, folderExists } of projects) {
        const note = folderExists ? "" : "  (folder not found)";
        ui.print(`${id.padEnd(width)}  ${folder}${note}`);
      }
    });

  addSandboxCommand(program, context);
  addResourceCommand(program, libraryDir, cwd, ui);
  addProfileCommand(program, libraryDir, ui);
  return program;
}
