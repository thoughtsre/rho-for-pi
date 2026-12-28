import { chmodSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { parseDiagnosis, parseList, sbx } from "./sbx.ts";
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

const report = (...checks: unknown[]) => JSON.stringify({ checks });
const version = { id: "binary-version", status: "pass", message: "v0.57.0" };
const signedIn = { id: "authentication", status: "pass", message: "yes" };
const warning = { id: "disk", name: "Disk", status: "warn", message: "low" };
const signedOut = {
  id: "authentication",
  name: "Authentication",
  status: "fail",
  message: "not\n\u001b[31msigned in",
  detail: "/Users/me/secret",
  hint: "Run sbx login",
};

test("reads a report without problems", () => {
  const skipped = { id: "zfs", name: "ZFS", status: "skip" };
  expect(parseDiagnosis(report(version, signedIn, skipped))).toEqual({
    version: "0.57.0",
    signedIn: true,
    problems: [],
  });
});

test("reads problems without their details or escape codes", () => {
  const unknown = { id: "new", status: "exploded" };
  expect(parseDiagnosis(report(signedOut, warning, unknown))).toEqual({
    version: undefined,
    signedIn: false,
    problems: [
      {
        status: "fail",
        name: "Authentication",
        message: "not [31msigned in",
        hint: "Run sbx login",
      },
      { status: "warn", name: "Disk", message: "low", hint: "" },
      { status: "fail", name: "new", message: "", hint: "" },
    ],
  });
});

test("doesn't claim a sign-in that the report leaves out", () => {
  expect(parseDiagnosis(report(version))).toMatchObject({ signedIn: false });
});

test.each(["", "oops", "[]", "{}", '{"checks":{}}', report(), report(null)])(
  "refuses the report %j",
  (text) => {
    expect(parseDiagnosis(text)).toBeUndefined();
  },
);

test("reads a report even if sbx exits with an error", async () => {
  fakeSbx(`[ $1 = ls ] && exit\necho '${report(warning)}'; exit 1`);
  expect((await sbx.diagnose()).problems).toHaveLength(1);
});

test("lets sbx start its daemon before the report", async () => {
  const daemon = { id: "daemon", name: "Daemon", status: "fail" };
  const started = join(folder, "started");
  fakeSbx(`[ $1 = ls ] && { touch '${started}'; exit; }
[ -e '${started}' ] && echo '${report(version)}' || echo '${report(daemon)}'`);
  expect((await sbx.diagnose()).problems).toEqual([]);
});

test("reports why sbx can't list sandboxes", async () => {
  fakeSbx(`[ $1 = ls ] && { printf 'not signed in\\n  try: sbx login\\n' >&2; exit 1; }
echo '${report(version)}'`);
  expect((await sbx.diagnose()).problems).toEqual([
    {
      status: "fail",
      name: "Listing sandboxes",
      message: "not signed in try: sbx login",
      hint: "",
    },
  ]);
});

test("explains a report that it can't read", async () => {
  fakeSbx("echo oops");
  await expect(sbx.diagnose()).rejects.toThrow("can't read");
  fakeSbx("echo /Users/me/secret; echo broken >&2; exit 1");
  await expect(sbx.diagnose()).rejects.toThrow(/^sbx diagnose failed: broken$/);
  fakeSbx("echo /Users/me/secret; exit 1");
  await expect(sbx.diagnose()).rejects.toThrow(/^sbx diagnose failed: exit 1$/);
});

test("explains that sbx isn't installed", async () => {
  vi.stubEnv("PATH", folder);
  await expect(sbx.diagnose()).rejects.toThrow("sbx isn't installed");
});

test("reads whether an address is allowed", async () => {
  fakeSbx(`echo '{"allowed": true}'`);
  expect(await sbx.allowsNetwork("a", "host:1")).toBe(true);
  // sbx exits with an error when the answer is no.
  fakeSbx(`echo '{"allowed": false}'; exit 1`);
  expect(await sbx.allowsNetwork("a", "host:1")).toBe(false);
  fakeSbx("echo 'sandbox not found' >&2; exit 1");
  await expect(sbx.allowsNetwork("a", "host:1")).rejects.toThrow("not found");
  fakeSbx(`echo '{"allowed": "yes"}'`);
  await expect(sbx.allowsNetwork("a", "host:1")).rejects.toThrow("can't read");
});

test("accepts only an HTTP status from the sandbox", async () => {
  fakeSbx("echo Starting >&2; printf 204");
  expect(await sbx.httpStatus("a", "http://x")).toBe(204);
  fakeSbx("printf 000; exit 7");
  expect(await sbx.httpStatus("a", "http://x")).toBeUndefined();
  fakeSbx("echo 200 and more");
  await expect(sbx.httpStatus("a", "http://x")).rejects.toThrow("HTTP status");
  fakeSbx("echo 'curl not found' >&2; exit 127");
  await expect(sbx.httpStatus("a", "http://x")).rejects.toThrow("not found");
  fakeSbx("exec yes");
  await expect(sbx.httpStatus("a", "http://x")).rejects.toThrow("too much");
});
