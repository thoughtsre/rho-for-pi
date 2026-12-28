import { UserError } from "../core/errors.ts";
import type { Prompts } from "./prompts.ts";

/** How commands talk to the user. */
export interface Ui {
  /** Print a result. */
  print: (line: string) => void;
  /** Print progress or a warning, apart from the results. */
  notify: (line: string) => void;
  /** Show that `work` is running, if there is a terminal to show it in. */
  busy: <T>(message: string, work: () => Promise<T>) => Promise<T>;
  /** Read what another program sends, until it ends. */
  input: () => Promise<string>;
  /** Undefined if there is nobody to ask. */
  prompts: Prompts | undefined;
}

const MAX_INPUT = 5_000_000;

/** Read all of a stream as text. */
export async function readInput(
  stream: AsyncIterable<Uint8Array | string>,
): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const data = Buffer.from(chunk);
    size += data.length;
    if (size > MAX_INPUT) throw new UserError("The input is too long.");
    chunks.push(data);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const ERASE_LINE = "\u001b[2K";

/** Show a spinner while `work` runs. Other output can overwrite its line. */
export async function spin<T>(
  output: { write: (text: string) => void; columns?: number },
  message: string,
  work: () => Promise<T>,
): Promise<T> {
  let frame = 0;
  // A line that wraps can't be erased.
  const text = ` ${message}`.slice(0, (output.columns ?? 80) - 2);
  const draw = () =>
    output.write(`${ERASE_LINE}${"⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"[frame++ % 10]}${text}\r`);
  draw();
  const timer = setInterval(draw, 80);
  try {
    return await work();
  } finally {
    clearInterval(timer);
    output.write(ERASE_LINE);
  }
}

/** Print a line, over any spinner. */
export function printOver(
  output: { write: (text: string) => void; isTTY?: boolean },
  line: string,
): void {
  output.write(`${output.isTTY ? ERASE_LINE : ""}${line}\n`);
}

/** Answers yes for `--yes`. Otherwise asks, or stops if there is no terminal. */
export function confirmer(
  ui: Ui,
  yes: boolean | undefined,
): (question: string) => Promise<boolean> {
  return async (question) => {
    if (yes) return true;
    if (!ui.prompts) {
      throw new UserError(
        `${question}\nThere is no terminal to answer in. Use --yes to agree.`,
      );
    }
    return (await ui.prompts.confirm(question)) ?? false;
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
