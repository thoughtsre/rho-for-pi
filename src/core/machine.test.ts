import { chmodSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { readMachine } from "./machine.ts";
import { tempHome, write } from "./test-helpers.ts";

let folder: string;
beforeEach(() => {
  folder = tempHome();
  vi.stubEnv("PATH", folder);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true });
});

/** Stands in for a real command. */
function fake(name: string, script: string) {
  write(folder, name, `#!/bin/sh\n${script}\n`);
  chmodSync(join(folder, name), 0o755);
}

test("reads the chip and the versions", async () => {
  fake("sysctl", "echo 1");
  fake("git", "echo 'git version 2.50.1 (Apple Git-155)'");
  expect(await readMachine()).toEqual({
    platform: process.platform,
    appleSilicon: true,
    node: process.versions.node,
    git: { version: "2.50.1 (Apple Git-155)" },
  });
});

test("keeps Git's own error", async () => {
  fake("sysctl", "echo 0");
  fake("git", "echo 'xcrun: error: invalid active developer path' >&2; exit 1");
  expect(await readMachine()).toMatchObject({
    appleSilicon: false,
    git: { error: "xcrun: error: invalid active developer path" },
  });
});

test("works without sysctl and Git", async () => {
  expect(await readMachine()).toMatchObject({
    appleSilicon: false,
    git: { error: "Git isn't installed." },
  });
});
