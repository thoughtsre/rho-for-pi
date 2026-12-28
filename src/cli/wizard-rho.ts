import { readFileSync } from "node:fs";
import { UserError } from "../core/errors.ts";
import { readInput, type Ui } from "./ui.ts";
import { createWizardProgram } from "./wizard-program.ts";

// The wizard starts this inside its sandbox, with the draft's path before the
// arguments that Pi gives.
const [home = "", ...args] = process.argv.slice(2);
const packageFile = new URL("../../package.json", import.meta.url);
const { version } = JSON.parse(readFileSync(packageFile, "utf8")) as {
  version: string;
};
const ui: Ui = {
  print: (line) => console.log(line),
  notify: (line) => console.error(line),
  busy: (_message, work) => work(),
  input: () => readInput(process.stdin),
  // Pi can't answer questions, even if its shell has a terminal.
  prompts: undefined,
};

try {
  const program = createWizardProgram(version, {
    cwd: process.cwd(),
    home,
    ui,
  });
  await program.parseAsync(args, { from: "user" });
} catch (error) {
  if (!(error instanceof UserError)) throw error;
  console.error(`error: ${error.message}`);
  process.exit(1);
}
