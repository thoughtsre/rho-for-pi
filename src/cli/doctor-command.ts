import type { Command } from "commander";
import type { Check } from "../core/doctor.ts";
import { UserError } from "../core/errors.ts";
import type { Ui } from "./ui.ts";

export interface DoctorActions {
  /** Check the machine, the model servers and the current folder's sandbox. */
  doctor: () => Promise<Check[]>;
}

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
    .option("--json", "print JSON")
    .action(async ({ json }: { json?: true }) => {
      const checks = json
        ? await actions.doctor()
        : await ui.busy("Checking", actions.doctor);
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
        );
      }
    });
}
