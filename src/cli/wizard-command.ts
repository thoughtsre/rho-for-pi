import type { Command } from "commander";
import { showHidden } from "../core/draft.ts";
import type { Change } from "../core/draft-changes.ts";
import { UserError } from "../core/errors.ts";
import type { WizardOptions, WizardResult } from "../core/wizard.ts";
import { confirmer, type Ui } from "./ui.ts";

export interface WizardActions {
  wizard: (
    choices: Pick<WizardOptions, "confirm" | "decide">,
  ) => Promise<WizardResult>;
}

/** Add `rho wizard`, which lets Pi change the user's settings. */
export function addWizardCommand(
  program: Command,
  actions: WizardActions,
  ui: Ui,
): void {
  program
    .command("wizard")
    .description("tell Pi what to change in rho's settings, then review it")
    .action(async () => {
      const { prompts } = ui;
      if (!prompts) {
        throw new UserError(
          '"rho wizard" needs a terminal, for Pi and to review its changes.',
        );
      }
      const { outcome, code } = await actions.wizard({
        confirm: confirmer(ui, false),
        async decide({ changes, diff }) {
          for (const line of describeChanges(changes)) ui.notify(line);
          while (true) {
            const chosen = await prompts.select({
              message: "What do you want to do with these changes?",
              choices: [
                { value: "save", label: "Save them" },
                { value: "diff", label: "Show the full diff" },
                { value: "discard", label: "Discard them" },
              ],
            });
            if (chosen === "diff") ui.notify(await diff());
            else return (chosen as "save" | "discard" | undefined) ?? "keep";
          }
        },
      });
      ui.print(
        {
          unchanged: "Pi changed nothing.",
          discarded: "Discarded the changes.",
          saved:
            'Saved. Existing projects keep their copies until you run "rho init" there. Changed models apply at the next launch.',
        }[outcome],
      );
      if (outcome === "unchanged") process.exitCode = code;
    });
}

const RISKS = {
  server: "Check these servers. Pi sends them your prompts and code:",
  code: "Check this code. It will run in the sandboxes of projects that use it:",
};

/** One line for each change and each detail. Safe to print. */
export function describeChanges(changes: Change[]): string[] {
  const lines: string[] = [];
  const section = (title: string, items: Change[]) => {
    if (items.length === 0) return;
    lines.push("", title);
    for (const { action, name, details } of items) {
      lines.push(`  ${action.padEnd(7)}  ${oneLine(name)}`);
      for (const detail of details)
        lines.push(`             ${oneLine(detail)}`);
    }
  };
  for (const risk of ["server", "code"] as const) {
    section(
      RISKS[risk],
      changes.filter((change) => change.risk === risk),
    );
  }
  const others = changes.filter(({ risk }) => !risk);
  const all = others.length === changes.length;
  section(all ? "Pi made these changes:" : "Other changes:", others);
  return [...lines, ""];
}

/** A name can hold line breaks, which could look like another change. */
function oneLine(text: string): string {
  return showHidden(text).replaceAll("\n", "<U+000A>").replaceAll("\t", " ");
}
