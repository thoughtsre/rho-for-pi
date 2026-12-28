import type { Command } from "commander";
import { rows } from "./choose.ts";
import type { Prompts } from "./prompts.ts";

/**
 * Ask which command to run, and then which of its subcommands. Resolves to its
 * arguments, or to undefined if the user cancels.
 */
export async function chooseCommand(
  program: Command,
  prompts: Prompts,
): Promise<string[] | undefined> {
  const args: string[] = [];
  let group = program;
  while (group.commands.length > 0) {
    const chosen = await prompts.select({
      message:
        args.length === 0 ? "What do you want to do?" : `rho ${args.join(" ")}`,
      choices: rows([...group.commands], (command) => [
        command.name(),
        command.description(),
      ]),
    });
    if (!chosen) return undefined;
    args.push(chosen.name());
    group = chosen;
  }
  return args;
}
