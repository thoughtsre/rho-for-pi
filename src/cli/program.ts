import { Command } from "commander";

export interface Actions {
  launch: (piArgs: string[]) => Promise<void>;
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
  return new Command("rho")
    .description(
      "Run the Pi coding agent in a sandbox that can only see the current folder.",
    )
    .usage("[options] [-- <pi options>]")
    .version(version)
    .action(() => actions.launch(piArgs));
}
