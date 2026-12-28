import { Command } from "commander";

export function createProgram(version: string): Command {
  const program = new Command("rho");
  program
    .description("Launch the Pi coding agent in a Docker sandbox.")
    .version(version)
    .action(() => program.outputHelp());
  return program;
}
