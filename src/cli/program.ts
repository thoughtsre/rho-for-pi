import { Command } from "commander";
import { UserError } from "../core/errors.ts";
import type { Project } from "../core/project.ts";

export interface Actions {
  init: () => Promise<void>;
  /** Without a project ID, launch the current folder's project. */
  launch: (piArgs: string[], projectId?: string) => Promise<void>;
  /** Resolves to undefined if the user cancels. */
  chooseProject: (projects: Project[]) => Promise<Project | undefined>;
  listProjects: () => Promise<Project[]>;
  print: (line: string) => void;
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
): Command {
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
    .description("make the current repo or folder a project")
    .action(() => actions.init());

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
        actions.print(JSON.stringify(data, null, 2));
        return;
      }
      if (projects.length === 0) {
        actions.print(
          'No projects yet. Run "rho init" in a folder to add one.',
        );
      }
      const width = Math.max(...projects.map(({ id }) => id.length));
      for (const { id, folder, folderExists } of projects) {
        const note = folderExists ? "" : "  (folder not found)";
        actions.print(`${id.padEnd(width)}  ${folder}${note}`);
      }
    });

  return program;
}
