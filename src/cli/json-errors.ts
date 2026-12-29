import type { UserError } from "../core/errors.ts";
import type { PrintedError } from "../core/output.ts";
import { CHECKS_FAILED } from "./doctor-command.ts";

/** With these, another program reads the output. */
const FOR_PROGRAMS = ["--json", "--preview", "--approve", "--json-input"];

/**
 * An error as one line of JSON, if the command's options ask for JSON. The
 * message for people still goes to stderr.
 */
export function describeError(
  args: string[],
  { code, message }: UserError,
): string | undefined {
  // The checks are JSON already, and say which of them failed.
  if (code === CHECKS_FAILED) return undefined;
  const wanted = args.some((arg) =>
    FOR_PROGRAMS.includes(arg.split("=", 1)[0] ?? ""),
  );
  if (!wanted) return undefined;
  const printed: PrintedError = { error: { code: code ?? "other", message } };
  return JSON.stringify(printed);
}
