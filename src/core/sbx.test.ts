import { chmodSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { parseList, sbx } from "./sbx.ts";
import { tempHome, write } from "./test-helpers.ts";

let folder: string;
beforeEach(() => {
  folder = tempHome();
  vi.stubEnv("PATH", `${folder}:${process.env.PATH}`);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true });
});

/** Stands in for the real sbx command. */
function fakeSbx(script: string) {
  write(folder, "sbx", `#!/bin/sh\n${script}\n`);
  chmodSync(join(folder, "sbx"), 0o755);
}

test("reads which sandboxes are running", () => {
  const json = JSON.stringify([
    { name: "a", status: "running", workspaces: ["/a"] },
    { name: "b", status: "stopped" },
  ]);
  expect(parseList(json)).toEqual([
    { name: "a", mounts: ["/a"], running: true },
    { name: "b", mounts: [], running: false },
  ]);
});

test("reads whether a sandbox is in use", async () => {
  fakeSbx(`echo '{"sessions": 1}'`);
  expect(await sbx.inUse("a")).toBe(true);
  fakeSbx(`echo '{"sessions": 0}'`);
  expect(await sbx.inUse("a")).toBe(false);
});

test("stops a sandbox that prints sessions without end", async () => {
  fakeSbx("exec yes");
  await expect(sbx.readSessions("a", "/a", 20)).rejects.toThrow("too much");
});

test("keeps escape codes out of error messages", async () => {
  fakeSbx("printf '\\033[31mfirst\\nsecond\\007' >&2; exit 1");
  await expect(sbx.readSessions("a", "/a", 20)).rejects.toThrow(
    /^sbx exec failed: \[31mfirst\nsecond$/,
  );
});
