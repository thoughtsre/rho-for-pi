import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type Check, type DoctorOptions, doctor } from "./doctor.ts";
import { UserError } from "./errors.ts";
import type { Machine } from "./machine.ts";
import { sandboxName } from "./names.ts";
import { fakeSandboxes, startServer, tempHome, write } from "./test-helpers.ts";

const MODELS = ".config/rho/models.json";

let home: string;
let work: string;
let fake: ReturnType<typeof fakeSandboxes>;
let machine: Machine;
let server: Awaited<ReturnType<typeof startServer>>;
let offered: string[];

beforeEach(async () => {
  home = tempHome();
  work = join(home, "work");
  mkdirSync(work);
  fake = fakeSandboxes();
  machine = {
    platform: "darwin",
    appleSilicon: true,
    node: "26.15.0",
    git: { version: "2.50.1" },
  };
  offered = ["m", "other"];
  server = await startServer((_request, response) =>
    response.end(JSON.stringify({ data: offered.map((id) => ({ id })) })),
  );
  writeModels({ local: provider() });
});
afterEach(() => {
  server.close();
  rmSync(home, { recursive: true });
});

function provider(port = server.port, credentials = "") {
  return {
    baseUrl: `http://${credentials}host.docker.internal:${port}/v1`,
    models: [{ id: "m" }],
  };
}
const writeModels = (providers: object) =>
  write(home, MODELS, JSON.stringify({ providers }));

function addProject() {
  const project = { schemaVersion: 1, id: "app", folder: work };
  write(home, ".config/rho/projects/app/project.json", JSON.stringify(project));
}
function addSandbox(mounts = [work]) {
  addProject();
  fake.existing.push({
    name: sandboxName("app", work),
    mounts,
    running: false,
  });
}

const run = (options: Partial<DoctorOptions> = {}) =>
  doctor({
    cwd: work,
    home,
    machine,
    nodeRange: ">=26.15.0",
    sandboxes: fake.sandboxes,
    ...options,
  });
/** Each check as `status name`, with the server's port left out. */
const summary = (checks: Check[]) =>
  checks.map(({ name, status }) =>
    `${status} ${name}`.replaceAll(/:\d+\)/g, ")"),
  );
const find = (checks: Check[], name: string) =>
  checks.find((check) => check.name.includes(name));

test("passes when everything works", async () => {
  addSandbox();
  const checks = await run();
  expect(summary(checks)).toEqual([
    "pass Platform",
    "pass Node.js",
    "pass Git",
    "pass sbx",
    "pass Models",
    "pass local (localhost) from this Mac",
    "pass local (localhost) from the sandbox",
  ]);
  expect(find(checks, "sbx")?.message).toBe("1.0.0 works, and is signed in");
  expect(fake.calls).toEqual([
    `request http://host.docker.internal:${server.port}/v1/models`,
  ]);
});

test("groups the checks, and names the provider of each server", async () => {
  addSandbox();
  const checks = await run();
  expect(checks.map(({ group, provider }) => provider ?? group)).toEqual([
    ...["machine", "machine", "machine", "machine", "models"],
    ...["local", "local"],
  ]);
  expect(checks.at(-1)?.group).toBe("sandbox");
});

test("checks a project by its ID, and can leave a stopped sandbox", async () => {
  addSandbox();
  const inHome = { cwd: home, projectId: "app" };
  expect((await run(inHome)).at(-1)?.status).toBe("pass");
  fake.calls.length = 0;
  const checks = await run({ ...inHome, noStart: true });
  expect(checks.at(-1)).toMatchObject({ name: "Sandbox", status: "skip" });
  expect(fake.calls).toEqual([]);
  expect((await run({ cwd: home })).at(-1)?.message).toContain("rho project");
});

test("explains an unsupported machine, and still checks the rest", async () => {
  addSandbox();
  machine = { ...machine, appleSilicon: false, node: "26.3.0" };
  const checks = await run();
  expect(find(checks, "Platform")).toMatchObject({
    status: "fail",
    message: "rho needs a Mac with Apple silicon.",
  });
  expect(find(checks, "Node.js")).toMatchObject({
    status: "fail",
    message:
      "rho needs 26.15.0 or later, but this is 26.3.0. Install a newer one from https://nodejs.org, or with nvm.",
  });
  expect(find(checks, "from the sandbox")?.status).toBe("pass");

  machine = { ...machine, platform: "linux" };
  expect(find(await run(), "Platform")?.message).toContain("macOS");
});

test.each([
  ["26.14.9", "fail"],
  ["25.99.0", "fail"],
  ["26.15.1", "pass"],
  ["27.0.0", "pass"],
])("compares Node %s by number", async (node, status) => {
  machine = { ...machine, node };
  expect(find(await run(), "Node.js")?.status).toBe(status);
});

test("skips only the sandbox if Git fails", async () => {
  addSandbox();
  machine = { ...machine, git: { error: "xcrun: error:\n  invalid path" } };
  const checks = await run();
  expect(find(checks, "Git")).toMatchObject({
    status: "fail",
    message: 'xcrun: error: invalid path. Try "xcode-select --install".',
  });
  expect(find(checks, "from this Mac")?.status).toBe("pass");
  expect(checks.at(-1)).toEqual({
    name: "Sandbox",
    group: "sandbox",
    status: "skip",
    message: "Not checked, because Git failed.",
  });
  expect(fake.calls).toEqual([]);
});

test("shows each problem that sbx reports", async () => {
  addSandbox();
  fake.diagnosis.signedIn = false;
  fake.diagnosis.problems = [
    { status: "warn", name: "Disk", message: "low", hint: "" },
  ];
  const warned = await run();
  expect(find(warned, "sbx")?.message).toBe("1.0.0 works");
  expect(find(warned, "Disk")).toMatchObject({ status: "warn" });
  expect(find(warned, "from the sandbox")?.status).toBe("pass");

  fake.calls.length = 0;
  fake.diagnosis.problems.push({
    status: "fail",
    name: "Authentication",
    message: "Not signed in.",
    hint: "Run sbx login",
  });
  const failed = await run();
  expect(summary(failed)).toEqual([
    "pass Platform",
    "pass Node.js",
    "pass Git",
    "warn sbx: Disk",
    "fail sbx: Authentication",
    "pass Models",
    "pass local (localhost) from this Mac",
    "skip Sandbox",
  ]);
  expect(find(failed, "Authentication")?.message).toBe(
    "Not signed in. Run sbx login",
  );
  expect(fake.calls).toEqual([]);
});

test("fails if sbx can't be checked", async () => {
  fake.sandboxes.diagnose = async () => {
    throw new UserError("sbx isn't installed.");
  };
  const checks = await run();
  expect(find(checks, "sbx")).toMatchObject({
    status: "fail",
    message: "sbx isn't installed.",
  });
  expect(checks.at(-1)?.message).toBe("Not checked, because sbx failed.");
});

test("doesn't report a bug in rho as a failed check", async () => {
  fake.sandboxes.diagnose = async () => {
    throw new TypeError("oops");
  };
  await expect(run()).rejects.toThrow("oops");
});

test.each([
  ["missing", undefined, "rho model add"],
  ["invalid", "{", "models.json"],
  ["empty", "{}", "no provider lists a model"],
])("skips the servers if models.json is %s", async (_, text, message) => {
  addSandbox();
  if (text === undefined) rmSync(join(home, MODELS));
  else write(home, MODELS, text);
  const checks = await run();
  expect(find(checks, "Models")).toMatchObject({
    status: "fail",
    message: expect.stringContaining(message),
  });
  expect(summary(checks).slice(-2)).toEqual([
    "skip Model servers",
    "skip Sandbox",
  ]);
  expect(fake.calls).toEqual([]);
});

test("fails for a model that is gone, but still asks from the sandbox", async () => {
  addSandbox();
  offered = ["other"];
  const checks = await run();
  expect(find(checks, "from this Mac")).toMatchObject({
    status: "fail",
    message: expect.stringContaining("No longer offers m."),
  });
  expect(find(checks, "from the sandbox")?.status).toBe("pass");
});

test("checks each server that has models, and hides credentials", async () => {
  addSandbox();
  const down = await startServer(() => {});
  down.close();
  writeModels({
    down: provider(down.port, "me:secret@"),
    unused: { ...provider(down.port), models: [] },
    up: provider(server.port, "me:secret@"),
  });
  const checks = await run();
  expect(summary(checks).slice(-4)).toEqual([
    "fail down (localhost) from this Mac",
    "pass up (localhost) from this Mac",
    "skip down (localhost) from the sandbox",
    "pass up (localhost) from the sandbox",
  ]);
  expect(find(checks, "down")?.message).toMatch(
    /ECONNREFUSED\. Check that the server is running/,
  );
  expect(JSON.stringify([checks, fake.calls])).not.toContain("secret");
  expect(fake.calls).toHaveLength(1);
});

test("creates and starts nothing without a project or sandbox", async () => {
  expect((await run()).at(-1)).toMatchObject({
    name: "Sandbox",
    status: "skip",
    message: expect.stringContaining("isn't a rho project"),
  });
  addProject();
  expect((await run()).at(-1)).toMatchObject({
    name: "Sandbox",
    status: "skip",
    message: expect.stringContaining("rho launch"),
  });
  expect(fake.calls).toEqual([]);
});

test("fails for a project that rho can't read", async () => {
  write(home, ".config/rho/projects/app/project.json", "{}");
  expect((await run()).at(-1)).toMatchObject({
    name: "Sandbox",
    status: "fail",
    message: expect.stringContaining("schemaVersion"),
  });
});

test("fails for a sandbox that can see another folder", async () => {
  addSandbox([work, home]);
  expect((await run()).at(-1)).toMatchObject({
    name: "Sandbox",
    status: "fail",
    message: expect.stringContaining("should only have"),
  });
  expect(fake.calls).toEqual([]);
});

test("only warns if the address isn't allowed yet", async () => {
  addSandbox();
  fake.network.allowed = false;
  expect((await run()).at(-1)).toMatchObject({
    status: "warn",
    message: expect.stringContaining("rho launch"),
  });
  expect(fake.calls).toEqual([]);
});

test.each([
  [undefined, "got no answer. This Mac can"],
  [302, "got status 302. This Mac can"],
  [502, "got status 502. This Mac can"],
])("fails if the sandbox gets status %s", async (status, message) => {
  addSandbox();
  fake.network.status = status;
  expect((await run()).at(-1)).toMatchObject({
    status: "fail",
    message: expect.stringContaining(message),
  });
});

test("doesn't blame the network if the server answered", async () => {
  server.close();
  server = await startServer((_request, response) =>
    response.writeHead(401).end(),
  );
  writeModels({ local: provider() });
  const message = find(await run(), "from this Mac")?.message;
  expect(message).toContain("needs an API key");
  expect(message).not.toContain("Tailscale");
});
