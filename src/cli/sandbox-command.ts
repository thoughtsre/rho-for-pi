import type { Command } from "commander";
import {
  listSandboxes,
  pruneSandboxes,
  removeSandbox,
  resetSandbox,
} from "../core/manage-sandboxes.ts";
import type { Sandboxes } from "../core/sandbox.ts";
import { confirmer, titledTable, type Ui } from "./ui.ts";

/** Add `rho sandbox`, which manages the sandboxes of rho's projects. */
export function addSandboxCommand(
  program: Command,
  context: { cwd: string; home: string; sandboxes: Sandboxes; ui: Ui },
): void {
  const { ui } = context;
  const options = ({ yes }: { yes?: true }) => ({
    ...context,
    notify: ui.notify,
    confirm: confirmer(ui, yes),
  });
  const sandbox = program
    .command("sandbox")
    .description("manage the sandboxes that projects run in");

  sandbox
    .command("list")
    .description("list every project's sandboxes and their workspaces")
    .option("--json", "print JSON")
    .action(async ({ json }: { json?: true }) => {
      const found = await listSandboxes(context);
      if (json) {
        ui.print(JSON.stringify(found, null, 2));
        return;
      }
      if (found.length === 0) {
        ui.print('No sandboxes yet. "rho launch" creates one.');
      }
      const rows = found.map((item) => [
        item.name,
        item.projectId,
        item.running ? "running" : "stopped",
        item.workspaceExists
          ? item.workspace
          : `${item.workspace}  (folder not found)`,
      ]);
      const titles = ["SANDBOX", "PROJECT", "STATUS", "WORKSPACE"];
      for (const line of titledTable(titles, rows)) ui.print(line);
    });

  sandbox
    .command("reset")
    .description("replace the current workspace's sandbox with a new one")
    .option("-y, --yes", "don't ask first")
    .action((flags: { yes?: true }) => resetSandbox(options(flags)));

  sandbox
    .command("remove")
    .description("delete the current workspace's sandbox and its sessions")
    .option("-y, --yes", "don't ask first")
    .action((flags: { yes?: true }) => removeSandbox(options(flags)));

  sandbox
    .command("prune")
    .description("delete sandboxes whose workspace no longer exists")
    .option("-y, --yes", "don't ask first")
    .action((flags: { yes?: true }) => pruneSandboxes(options(flags)));
}
