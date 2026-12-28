import { type Command, Option } from "commander";
import { UserError } from "../core/errors.ts";
import { type Approve, type Plan, planId } from "../core/plan.ts";
import { confirmer, type Ui } from "./ui.ts";

/** The options of a command that asks before it changes something. */
export interface ApprovalOptions {
  yes?: true;
  preview?: true;
  approve?: string;
}

/** Add `--yes`, and the options that let another program show the question. */
export function addApprovalOptions(command: Command, yes: string): Command {
  return command
    .option("-y, --yes", yes)
    .addOption(
      new Option(
        "--preview",
        "print what would happen as JSON with an ID, and change nothing",
      ).conflicts(["yes", "approve"]),
    )
    .addOption(
      new Option(
        "--approve <id>",
        "do what the preview with this ID said, and stop if that has changed",
      ).conflicts("yes"),
    );
}

export interface Approval {
  confirm: (question: string) => Promise<boolean>;
  approve: Approve;
}

/** Ends an operation just before its first change. */
class Previewed extends Error {
  readonly plan: Plan;

  constructor(plan: Plan) {
    super("This was only a preview.");
    this.plan = plan;
  }
}

/**
 * Run an operation that asks first. It must call `approve` before it changes
 * anything, even if there was nothing to ask.
 */
export async function withApproval(
  ui: Ui,
  { yes, preview, approve: approved }: ApprovalOptions,
  act: (approval: Approval) => Promise<unknown>,
): Promise<void> {
  if (!preview && approved === undefined) {
    await act({ confirm: confirmer(ui, yes), approve: async () => {} });
    return;
  }
  try {
    await act({
      // The plan has everything that the questions say.
      confirm: async () => true,
      approve: async (plan) => {
        if (preview) throw new Previewed(plan);
        if (planId(plan) !== approved) {
          throw new UserError(
            "Something changed after the preview, so nothing was done. Look at a new preview.",
            "changed",
          );
        }
      },
    });
  } catch (error) {
    if (!(error instanceof Previewed)) throw error;
    const plan: Plan & { id?: never } = error.plan;
    ui.print(JSON.stringify({ id: planId(plan), ...plan }, null, 2));
    return;
  }
  if (preview) throw new Error("This command has no preview.");
}
