import { chmodSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PI_VERSION } from "./openai-models.ts";
import {
  PI_IMAGE,
  parseDiagnosis,
  parseList,
  parseSandboxServers,
  parseServerHost,
  parseServers,
  sbx,
} from "./sbx.ts";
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

test("creates a sandbox without shared skills or MCP servers", async () => {
  const args = join(folder, "args");
  fakeSbx(`printf '%s\\n' "$@" > '${args}'`);
  await sbx.create("a", "/work space");
  expect(readFileSync(args, "utf8").trim().split("\n")).toEqual([
    "create",
    "--name",
    "a",
    "--skills=off",
    "--static-mcp",
    "none",
    PI_IMAGE,
    "/work space",
  ]);
});

test("reads the MCP servers in sbx, and assumes the worst", () => {
  const json = JSON.stringify([
    { name: "a", type: "remote", status: "ready", transport: "remote http" },
    { name: "b", type: "remote", status: "needs-auth" },
    { name: "c", type: "remote", status: "needs-secret" },
    { name: "d", type: "local", status: "ready" },
    { name: "e", status: "new" },
  ]);
  expect(parseServers(json)).toEqual([
    { name: "a", status: "ready", onHost: false },
    { name: "b", status: "needs-login", onHost: false },
    { name: "c", status: "needs-key", onHost: false },
    { name: "d", status: "ready", onHost: true },
    { name: "e", status: "unknown", onHost: true },
  ]);
  expect(() => parseServers("{}")).toThrow("didn't list its MCP servers");
});

test("reads a server's host, without the rest of its address", async () => {
  const host = (details: unknown) => parseServerHost(JSON.stringify(details));
  expect(host({ url: "https://u:p@a.example:8443/mcp?x=1" })).toBe(
    "a.example:8443",
  );
  expect(host({ type: "local" })).toBeUndefined();
  expect(host({ url: "dhi.io/fetch" })).toBeUndefined();
  expect(parseServerHost("oops")).toBeUndefined();
  fakeSbx("echo 'error: mcp server not found' >&2; exit 1");
  expect(await sbx.serverHost("gone")).toBeUndefined();
});

test("deletes a server and its key without a question", async () => {
  const args = join(folder, "args");
  fakeSbx(`echo "$@" >> '${args}'`);
  await sbx.removeServer("notion");
  await sbx.removeKey("mcp:notion:key");
  expect(readFileSync(args, "utf8")).toBe(
    "mcp rm notion --force\nsecret rm mcp:notion:key --force\n",
  );
});

test.each([
  [{ mcp_mode: "static", mcp_servers: ["a"] }, false, ["a"]],
  [{ mcp_mode: "static", mcp_servers: null }, false, []],
  [{ mcp_mode: "dynamic" }, true, []],
  [{}, true, []],
])("reads the servers of a sandbox from %j", (details, open, attached) => {
  const json = JSON.stringify(details);
  expect(parseSandboxServers(json)).toEqual({ open, attached });
});

test("attaches and detaches a server", async () => {
  const args = join(folder, "args");
  fakeSbx(`echo "$@" >> '${args}'`);
  await sbx.attachServer("box", "notion");
  await sbx.detachServer("box", "notion");
  expect(readFileSync(args, "utf8")).toBe(
    "mcp load notion --sandbox box\nmcp unload notion --sandbox box\n",
  );
});

test("gives Pi its variables for one session", async () => {
  const args = join(folder, "args");
  fakeSbx(`printf '%s\\n' "$@" > '${args}'; exit 3`);
  expect(await sbx.runPi("a", ["-c"], { A: "x y", B: "" })).toBe(3);
  const lines = ["run", "--name", "a", "--env", "A=x y", "--env", "B="];
  expect(readFileSync(args, "utf8").trim().split("\n")).toEqual([
    ...lines,
    "--",
    "-c",
  ]);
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

/** An sbx that keeps one rule, and refuses the opposite of it as sbx does. */
function fakePolicy({ works = true } = {}) {
  const rule = join(folder, "rule");
  const calls = join(folder, "calls");
  write(folder, "calls");
  fakeSbx(`echo "$*" >> '${calls}'
case "$2" in
  check)
    [ "$(cat '${rule}' 2>/dev/null)" = deny ] && ${works} && { echo '{"allowed": false}'; exit 1; }
    echo '{"allowed": true}' ;;
  rm) [ -e '${rule}' ] || { echo 'not found' >&2; exit 1; }; rm '${rule}' ;;
  *)
    old=$(cat '${rule}' 2>/dev/null || echo "$2")
    [ "$old" = "$2" ] || { echo "conflicts with $old" >&2; exit 1; }
    echo "$2" > '${rule}' ;;
esac`);
  return () => readFileSync(calls, "utf8").trim().split("\n");
}

test("replaces a rule that says the opposite", async () => {
  const calls = fakePolicy();
  await sbx.allowNetwork("a", "host:1");
  await sbx.blockNetwork("a", "host:1");
  expect(await sbx.allowsNetwork("a", "host:1")).toBe(false);
  await sbx.blockNetwork("a", "host:1");
  await sbx.allowNetwork("a", "host:1");
  expect(await sbx.allowsNetwork("a", "host:1")).toBe(true);
  expect(calls().slice(0, 5)).toEqual([
    "policy allow network --sandbox a host:1",
    "policy deny network --sandbox a host:1",
    "policy rm network --force --sandbox a --resource host:1",
    "policy deny network --sandbox a host:1",
    "policy check network --json --sandbox a host:1",
  ]);
});

test("doesn't trust a block that has no effect", async () => {
  fakePolicy({ works: false });
  await expect(sbx.blockNetwork("a", "host:1")).rejects.toThrow(
    "can still reach host:1",
  );
});

test("reports the first error if there is no rule to replace", async () => {
  fakeSbx(`[ "$2" = rm ] && { echo 'not found' >&2; exit 1; }
echo 'no such sandbox' >&2; exit 1`);
  await expect(sbx.blockNetwork("a", "host:1")).rejects.toThrow(
    "sbx policy failed: no such sandbox",
  );
});

test("sends a placeholder for sbx to replace", async () => {
  fakeSbx(
    `case "$*" in *"Authorization: Bearer sbx-x"*) printf 200;; *) printf 401;; esac`,
  );
  expect(await sbx.httpStatus("a", "https://x", "sbx-x")).toBe(200);
  expect(await sbx.httpStatus("a", "https://x")).toBe(401);
});

test("reads which keys are stored, without their values", async () => {
  fakeSbx(`cat <<'JSON'
{"secrets": [
  {"scope": "global", "type": "service", "name": "openai", "secret": "(stored)"},
  {"scope": "global", "type": "registry", "name": "ghcr.io", "secret": "x"}],
 "custom_secrets": [
  {"targets": ["a.example"], "placeholder": "sbx-a", "secret": "sk-a**"}]}
JSON`);
  expect(await sbx.storedKeys()).toEqual([
    { name: "openai", hosts: [] },
    { name: "sbx-a", hosts: ["a.example"] },
  ]);
  fakeSbx("echo '{}'");
  expect(await sbx.storedKeys()).toEqual([]);
});

test("knows OpenAI's models from the Pi that it runs", () => {
  // If this fails, run scripts/update-openai-models.sh.
  expect(PI_IMAGE).toContain(`/pi:${PI_VERSION}@`);
});
