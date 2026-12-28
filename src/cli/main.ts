#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { createProgram } from "./program.ts";

const packageFile = new URL("../../package.json", import.meta.url);
const { version } = JSON.parse(readFileSync(packageFile, "utf8")) as {
  version: string;
};

await createProgram(version).parseAsync();
