import { UserError } from "../core/errors.ts";
import type { InitQuestions } from "../core/init.ts";
import { chooseMode, chooseProfile, confirm, type Terminal } from "./choose.ts";

/** How commands talk to the user. */
export interface Ui {
  /** Print a result. */
  print: (line: string) => void;
  /** Print progress or a warning, apart from the results. */
  notify: (line: string) => void;
  /** Undefined if there is nobody to ask. */
  terminal: Terminal | undefined;
}

/** Answers yes for `--yes`. Otherwise asks, or stops if there is no terminal. */
export function confirmer(
  ui: Ui,
  yes: boolean | undefined,
): (question: string) => Promise<boolean> {
  return async (question) => {
    if (yes) return true;
    if (!ui.terminal) {
      throw new UserError(
        `${question}\nThere is no terminal to answer in. Use --yes to agree.`,
      );
    }
    return confirm(question, ui.terminal);
  };
}

/** The questions of `rho init`. Undefined if there is no terminal. */
export function initQuestions({ terminal }: Ui): InitQuestions | undefined {
  if (!terminal) return undefined;
  const cancelled = () => new UserError("Cancelled, so nothing changed.");
  return {
    async profile(profiles, current) {
      const profile = await chooseProfile(profiles, current, terminal);
      if (profile === undefined) throw cancelled();
      return profile ?? undefined;
    },
    async mode() {
      const mode = await chooseMode(terminal);
      if (!mode) throw cancelled();
      return mode;
    },
  };
}

/**
 * A table with a title above each column. Leaves out a column that is empty in
 * every row, and prints nothing if there are no rows.
 */
export function titledTable(titles: string[], rows: string[][]): string[] {
  const used = titles.map((_, i) => rows.some((row) => row[i]));
  return table(
    (rows.length > 0 ? [titles, ...rows] : []).map((row) =>
      row.filter((_, i) => used[i]),
    ),
  );
}

/** Pad every column but the last, so that the columns line up. */
export function table(rows: string[][]): string[] {
  const widths = (rows[0] ?? []).map((_, i) =>
    Math.max(...rows.map((row) => row[i]?.length ?? 0)),
  );
  return rows.map((row) =>
    row
      .map((cell, i) => cell.padEnd(widths[i] ?? 0))
      .join("  ")
      .trimEnd(),
  );
}
