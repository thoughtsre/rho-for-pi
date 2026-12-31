import { Command } from "commander";
import { UserError } from "../core/errors.ts";
import { addSettingsCommands } from "./program.ts";
import type { Ui } from "./ui.ts";

/** The commands that need the user's folders or `sbx`, which Pi can't reach. */
export const UNAVAILABLE = [
  "init",
  "launch",
  "resume",
  "sessions",
  "project",
  "sandbox",
  "key",
  "mcp",
  "wizard",
  "doctor",
];

/**
 * The `rho` that Pi runs in the wizard's sandbox. It changes only the settings
 * below `home`, which is the draft.
 */
export function createWizardProgram(
  version: string,
  { cwd, home, ui }: { cwd: string; home: string; ui: Ui },
): Command {
  const program = new Command("rho")
    .description("Change a draft of the user's rho settings.")
    .version(version);
  addSettingsCommands(program, { cwd, home, ui, inSandbox: true });
  for (const name of UNAVAILABLE) {
    program
      .command(name, { hidden: true })
      .argument("[args...]")
      .allowUnknownOption()
      .helpOption(false)
      .action(() => {
        throw new UserError(
          `"rho ${name}" isn't available in the wizard. Tell the user to run it after they exit Pi.`,
        );
      });
  }
  return program;
}

/** The help of every command that does something, for Pi's prompt. */
export function commandHelp(program: Command): string {
  const help: string[] = [];
  const visit = (command: Command) => {
    const visible = command
      .createHelp()
      .visibleCommands(command)
      .filter((item) => item.name() !== "help");
    if (visible.length > 0) visible.forEach(visit);
    // Its own width, because the default depends on the user's terminal.
    else help.push(command.configureHelp({ helpWidth: 100 }).helpInformation());
  };
  visit(program);
  return help.join("\n").trimEnd();
}
