import type { Command } from "commander";
import {
  listSandboxes,
  pruneSandboxes,
  removeSandbox,
  resetSandbox,
  withUse,
} from "../core/manage-sandboxes.ts";
import type { ListedSandbox } from "../core/output.ts";
import type { Sandboxes } from "../core/sandbox.ts";
import { stripControl } from "../core/sessions.ts";
import {
  type ApprovalOptions,
  addApprovalOptions,
  withApproval,
} from "./approval.ts";
import { titledTable, type Ui } from "./ui.ts";

const YES = "don't ask first";
const NAME =
  'its name, from "rho sandbox list" (default: the current workspace\'s)';

/** Add `rho sandbox`, which manages the sandboxes of rho's projects. */
export function addSandboxCommand(
  program: Command,
  context: { cwd: string; home: string; sandboxes: Sandboxes; ui: Ui },
): void {
  const { ui } = context;
  const options = { ...context, notify: ui.notify };
  const sandbox = program
    .command("sandbox")
    .description("manage the sandboxes that projects run in");

  sandbox
    .command("list")
    .description("list every project's sandboxes and their workspaces")
    .option("--json", "print JSON")
    .action(async ({ json }: { json?: true }) => {
      // A sandbox can name a worktree, so its folder isn't safe to print.
      const found = (await listSandboxes(context)).map((item) => ({
        ...item,
        workspace: stripControl(item.workspace),
      }));
      if (json) {
        const withUses: ListedSandbox[] = await withUse(
          found,
          context.sandboxes,
        );
        ui.print(JSON.stringify(withUses, null, 2));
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

  const reset = sandbox
    .command("reset")
    .description("replace the current workspace's sandbox with a new one")
    .argument("[name]", NAME);
  addApprovalOptions(reset, YES).action(
    (name: string | undefined, flags: ApprovalOptions) =>
      withApproval(ui, flags, (approval) =>
        resetSandbox({ ...options, name, ...approval }),
      ),
  );

  const remove = sandbox
    .command("remove")
    .description("delete the current workspace's sandbox and its sessions")
    .argument("[name]", NAME);
  addApprovalOptions(remove, YES).action(
    (name: string | undefined, flags: ApprovalOptions) =>
      withApproval(ui, flags, (approval) =>
        removeSandbox({ ...options, name, ...approval }),
      ),
  );

  const prune = sandbox
    .command("prune")
    .description("delete sandboxes whose workspace no longer exists");
  addApprovalOptions(prune, YES).action((flags: ApprovalOptions) =>
    withApproval(ui, flags, (approval) =>
      pruneSandboxes({ ...options, ...approval }),
    ),
  );
}
