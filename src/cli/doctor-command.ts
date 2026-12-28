import type { Command } from "commander";
import type { Check } from "../core/doctor.ts";
import { UserError } from "../core/errors.ts";
import type { Ui } from "./ui.ts";

export interface DoctorActions {
  /**
   * Check the machine, the model servers, and the sandbox of a project or of
   * the current folder.
   */
  doctor: (options: {
    projectId?: string | undefined;
    noStart: boolean;
  }) => Promise<Check[]>;
}

/** The code of the error when the checks worked, but found a problem. */
export const CHECKS_FAILED = "checks-failed";

const SYMBOLS = { pass: "✓", warn: "!", fail: "✗", skip: "-" };

/** Add `rho doctor`. */
export function addDoctorCommand(
  program: Command,
  actions: DoctorActions,
  ui: Ui,
): void {
  program
    .command("doctor")
    .description("check that Pi would be able to use its model")
    .argument("[project]", "project ID (default: the current folder's project)")
    .option("--json", "print JSON")
    .option("--no-start", "skip the sandbox if it is stopped")
    .action(async (projectId: string | undefined, options) => {
      const { json, start }: { json?: true; start: boolean } = options;
      const run = () => actions.doctor({ projectId, noStart: !start });
      const checks = json ? await run() : await ui.busy("Checking", run);
      if (json) {
        ui.print(JSON.stringify(checks, null, 2));
      } else {
        for (const { name, status, message } of checks) {
          ui.print(`${SYMBOLS[status]} ${name}: ${message}`);
        }
      }
      const failed = checks.filter(({ status }) => status === "fail").length;
      if (failed > 0) {
        throw new UserError(
          failed === 1 ? "1 check failed." : `${failed} checks failed.`,
          CHECKS_FAILED,
        );
      }
    });
}
