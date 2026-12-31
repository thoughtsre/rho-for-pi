import type { Command } from "commander";
import type { Change } from "../core/draft-changes.ts";
import { UserError } from "../core/errors.ts";
import type { Sandboxes } from "../core/sandbox.ts";
import { oneLine } from "../core/text.ts";
import {
  type Decision,
  discardWizard,
  finishWizard,
  reviewWizard,
  saveWizard,
  type WizardOptions,
  type WizardResult,
  wizardStatus,
} from "../core/wizard.ts";
import type { Prompts } from "./prompts.ts";
import { confirmer, type Ui } from "./ui.ts";

export interface WizardActions {
  wizard: (
    choices: Pick<WizardOptions, "confirm" | "decide">,
  ) => Promise<WizardResult>;
}

const OUTCOMES = {
  unchanged: "Pi changed nothing.",
  discarded: "Discarded the changes.",
  saved:
    'Saved. Existing projects keep their copies until you run "rho init" there. Changed models apply at the next launch.',
  waiting:
    'Pi\'s changes are waiting, and nothing is saved yet. Go back to the rho app to check them, or run "rho wizard review".',
};

const STATES = {
  none: "There is no draft.",
  open: "The wizard is open in a terminal.",
  interrupted:
    'The wizard\'s terminal was closed. Run "rho wizard finish", then "rho wizard review".',
  waiting: 'Changes are waiting. Run "rho wizard review" to see them.',
  unusable:
    'There is a draft that isn\'t complete. Run "rho wizard discard" to delete it.',
};

/** Add `rho wizard`, which lets Pi change the user's settings. */
export function addWizardCommand(
  program: Command,
  actions: WizardActions,
  context: { home: string; sandboxes: Sandboxes; ui: Ui },
): void {
  const { ui } = context;
  const command = program
    .command("wizard")
    .description("tell Pi what to change in rho's settings, then review it")
    .option(
      "--review-later",
      "leave the changes for the commands below, instead of asking",
    )
    .action(async ({ reviewLater }: { reviewLater?: true }) => {
      const { prompts } = ui;
      if (!prompts) {
        throw new UserError(
          '"rho wizard" needs a terminal, for Pi and to review its changes.',
        );
      }
      const { outcome, code } = await actions.wizard({
        confirm: confirmer(ui, false),
        decide: reviewLater ? undefined : (review) => decide(review, prompts),
      });
      ui.print(OUTCOMES[outcome]);
      if (outcome === "unchanged") process.exitCode = code;
    });

  async function decide(
    { changes, diff }: Parameters<NonNullable<WizardOptions["decide"]>>[0],
    prompts: Prompts,
  ): Promise<Decision> {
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
  }

  command
    .command("status")
    .description("say whether the wizard is open, or left changes to review")
    .option("--json", "print JSON")
    .action(async ({ json }: { json?: true }) => {
      const status = await wizardStatus(context);
      if (json) ui.print(JSON.stringify(status, null, 2));
      else ui.print(STATES[status.state]);
    });

  command
    .command("review")
    .description("show the changes that wait, and their ID")
    .option("--json", "print JSON")
    .action(async ({ json }: { json?: true }) => {
      const review = await reviewWizard(context);
      if (json) {
        ui.print(JSON.stringify(review, null, 2));
        return;
      }
      if (review.changes.length === 0) {
        ui.print(`${OUTCOMES.unchanged} Run "rho wizard discard".`);
        return;
      }
      for (const line of describeChanges(review.changes)) ui.print(line);
      for (const { path, lines, omitted, executable } of review.files) {
        ui.print(path);
        if (executable !== undefined) {
          ui.print(`  (${executable ? "now" : "no longer"} a program)`);
        }
        for (const line of lines) ui.print(`  ${line}`);
        if (omitted > 0) ui.print(`  (${omitted} more lines)`);
        ui.print("");
      }
      if (review.conflict) {
        ui.print(
          `You changed ${review.conflict} meanwhile, so these changes can't be saved.`,
        );
      } else ui.print(`To save them, run: rho wizard save ${review.id}`);
    });

  command
    .command("save")
    .description("save the changes that the review showed")
    .argument("<id>", 'the ID from "rho wizard review"')
    .option("--json", "print an error as JSON")
    .action(async (id: string) => {
      await saveWizard(context, id);
      ui.print(OUTCOMES.saved);
    });

  command
    .command("discard")
    .description("delete the changes that wait")
    .option("-y, --yes", "don't ask first")
    .option("--json", "print an error as JSON")
    .action(async ({ yes }: { yes?: true }) => {
      const confirm = confirmer(ui, yes);
      const done = await discardWizard({ ...context, confirm });
      ui.print(done ? OUTCOMES.discarded : "Nothing changed.");
    });

  command
    .command("finish")
    .description("delete the sandbox that a closed terminal left")
    .option("--json", "print an error as JSON")
    .action(async () => {
      await finishWizard(context);
      ui.print(STATES[(await wizardStatus(context)).state]);
    });
}

const RISKS = {
  server:
    "Check these first. They choose where prompts and code go, or who can use your keys and logins:",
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
