import type { Command } from "commander";
import { UserError } from "../core/errors.ts";
import type { Session } from "../core/sessions.ts";
import { chooseSession, localTime, sessionTitle } from "./choose.ts";
import { titledTable, type Ui } from "./ui.ts";

export interface SessionActions {
  /** The current workspace's latest sessions. */
  listSessions: (options?: { noStart?: boolean }) => Promise<Session[]>;
  /** Run Pi with one of them, given its ID or the start of it. */
  resume: (sessionId: string) => Promise<void>;
}

const LISTING = "Looking for sessions";

/** Add `rho resume` and `rho sessions`. */
export function addSessionCommands(
  program: Command,
  actions: SessionActions,
  ui: Ui,
): void {
  program
    .command("resume")
    .description("continue an earlier session of the current workspace")
    .argument(
      "[session]",
      "its ID, or the start of it. Without one, rho shows a list.",
    )
    .action(async (id: string | undefined) => {
      if (id !== undefined) return actions.resume(id);
      // Check this first, because listing can start the sandbox.
      const { prompts } = ui;
      if (!prompts) {
        throw new UserError(
          'Choosing a session needs a terminal. Give an ID from "rho sessions" instead.',
        );
      }
      const sessions = await ui.busy(LISTING, () => actions.listSessions());
      if (sessions.length === 0) {
        throw new UserError("This workspace has no sessions to resume.");
      }
      const chosen = await chooseSession(sessions, prompts);
      if (!chosen) throw new UserError("No session was chosen.");
      return actions.resume(chosen.id);
    });

  program
    .command("sessions")
    .description("list the current workspace's latest sessions")
    .option("--json", "print JSON")
    .option("--no-start", "stop if the sandbox would have to be started")
    .action(async ({ json, start }: { json?: true; start: boolean }) => {
      const list = () => actions.listSessions({ noStart: !start });
      const sessions = json ? await list() : await ui.busy(LISTING, list);
      if (json) {
        ui.print(JSON.stringify(sessions, null, 2));
        return;
      }
      if (sessions.length === 0) ui.print("This workspace has no sessions.");
      const rows = sessions.map((session) => [
        session.id,
        localTime(session.modified),
        sessionTitle(session),
      ]);
      const titles = ["SESSION", "LAST CHANGED", "NAME OR FIRST MESSAGE"];
      for (const line of titledTable(titles, rows)) ui.print(line);
    });
}
