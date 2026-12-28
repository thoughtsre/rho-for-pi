import { Command } from "commander";
import type { Project } from "../core/project.ts";

export interface Actions {
  init: () => Promise<void>;
  launch: (piArgs: string[]) => Promise<void>;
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
    .description("run Pi in the current project's sandbox")
    .usage("[options] [-- <pi options>]")
    .action(() => actions.launch(piArgs));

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
