#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { UserError } from "../core/errors.ts";
import { launch } from "../core/launch.ts";
import { sbx } from "../core/sbx.ts";
import { createProgram, splitArgs } from "./program.ts";

const packageFile = new URL("../../package.json", import.meta.url);
const { version } = JSON.parse(readFileSync(packageFile, "utf8")) as {
  version: string;
};

const args = splitArgs(process.argv.slice(2));
const program = createProgram(version, args.pi, {
  async launch(piArgs) {
    process.exitCode = await launch({
      cwd: process.cwd(),
      home: homedir(),
      piArgs,
      sandboxes: sbx,
      notify: (message) => console.error(message),
    });
  },
});

try {
  await program.parseAsync(args.own, { from: "user" });
} catch (error) {
  if (!(error instanceof UserError)) throw error;
  console.error(`error: ${error.message}`);
  process.exitCode = 1;
}
