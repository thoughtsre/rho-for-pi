import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { UserError } from "./errors.ts";
import { init } from "./init.ts";
import { type LaunchEvent, launch, prepareLaunch } from "./launch.ts";
import { listProjects } from "./project.ts";
import { fakeSandboxes, git, tempHome, write } from "./test-helpers.ts";

let home: string;
let work: string;
let fake: ReturnType<typeof fakeSandboxes>;
let messages: string[];

beforeEach(() => {
  home = tempHome();
  work = join(home, "work");
  mkdirSync(work);
  fake = fakeSandboxes();
  messages = [];
});
afterEach(() => rmSync(home, { recursive: true }));

function options(cwd: string) {
  const notify = (message: string) => messages.push(message);
  return { cwd, home, sandboxes: fake.sandboxes, notify };
}
const runInit = (cwd = work) =>
  init({ ...options(cwd), confirm: async () => false });
const runLaunch = (cwd = work, piArgs: string[] = []) =>
  launch({ ...options(cwd), piArgs });
const runLaunchById = (projectId: string) =>
  launch({ ...options(home), piArgs: [], projectId });

test("creates the sandbox once, and copies files in at every launch", async () => {
  const project = await runInit();
  expect(fake.calls).toEqual([`create ${work}`]);

  fake.calls.length = 0;
  expect(await runLaunch(work, ["--continue"])).toBe(7);
  expect(fake.calls).toEqual([
    expect.stringMatching(
      /^replace \/home\/agent\/.pi\/agent\/models.json with .*rho-launch-/,
    ),
    ...["skills", "extensions", "prompts", "agents", "workflows"].map(
      (name) =>
        `replace /home/agent/.pi/agent/${name} with ${project.dir}/${name}`,
    ),
    'merge {"settings":{},"packages":[],"files":[],"mcpServers":{}}',
    "allow models.example:443",
    "pi --model local/m --continue",
  ]);
});

test("passes on packages and settings, and copies scripts one by one", async () => {
  const { id, dir } = await runInit();
  writeFileSync(
    join(dir, "project.json"),
    JSON.stringify({
      schemaVersion: 1,
      id,
      folder: work,
      packages: ["npm:ms@2.1.3"],
      settings: { hideThinkingBlock: true },
    }),
  );
  writeFileSync(join(dir, "bin", "test-slot"), "");
  await runLaunch();
  const bin = "/home/agent/.pi/agent/bin";
  expect(fake.calls).toContain(
    `replace ${bin}/test-slot with ${dir}/bin/test-slot`,
  );
  expect(fake.calls.some((call) => call.includes(`${bin} `))).toBe(false);
  expect(fake.calls).toContain(
    'merge {"settings":{"hideThinkingBlock":true},"packages":["npm:ms@2.1.3"],"files":["bin/test-slot"],"mcpServers":{}}',
  );
});

test("launching without a project creates nothing", async () => {
  await expect(runLaunch()).rejects.toThrow("rho init");
  expect(fake.calls).toEqual([]);
  expect(readdirSync(join(home, ".config", "rho"))).toEqual(["models.json"]);
});

test("mounts the project folder when launched from a plain subfolder", async () => {
  await runInit();
  fake.existing.length = 0;
  fake.calls.length = 0;
  mkdirSync(join(work, "notes"));
  await runLaunch(join(work, "notes"));
  expect(fake.calls[0]).toBe(`create ${work}`);
});

test("gives a worktree its own sandbox, with only itself mounted", async () => {
  git(work, "init", "-q");
  git(work, "commit", "-q", "--allow-empty", "-m", "x");
  const tree = join(home, "tree");
  git(work, "worktree", "add", "-q", tree);
  await runInit();
  await runLaunch(tree);
  expect(fake.existing.map(({ mounts }) => mounts)).toEqual([[work], [tree]]);
  expect(fake.existing[0]?.name).not.toBe(fake.existing[1]?.name);
  expect(messages.at(-1)).toContain("Git won't work");
});

test("refuses a second project for the same repo or folder", async () => {
  await runInit();
  await expect(runInit()).rejects.toThrow("already has a project");

  const repo = join(home, "repo");
  mkdirSync(repo);
  git(repo, "init", "-q");
  git(repo, "commit", "-q", "--allow-empty", "-m", "x");
  git(repo, "worktree", "add", "-q", join(home, "tree"));
  await runInit(repo);
  await expect(runInit(join(home, "tree"))).rejects.toThrow(
    "already has a project",
  );
});

test("mentions Git only outside a repo", async () => {
  await runInit();
  expect(messages.join()).toContain("isn't in Git");
  const repo = join(home, "repo");
  mkdirSync(repo);
  git(repo, "init", "-q");
  messages.length = 0;
  await runInit(repo);
  expect(messages.join()).not.toContain("isn't in Git");
});

test("refuses to make an unsafe folder a project", async () => {
  await expect(runInit(home)).rejects.toThrow("won't open");
  expect(readdirSync(join(home, ".config", "rho"))).toEqual(["models.json"]);
});

test("refuses to launch if project.json names an unsafe folder", async () => {
  const { id } = await runInit();
  writeFileSync(
    join(home, ".config", "rho", "projects", id, "project.json"),
    JSON.stringify({ schemaVersion: 1, id, folder: home }),
  );
  fake.calls.length = 0;
  await expect(runLaunch()).rejects.toThrow("won't open");
  expect(fake.calls).toEqual([]);
});

test("keeps the project if its sandbox can't be created", async () => {
  const { create } = fake.sandboxes;
  fake.sandboxes.create = async () => {
    throw new UserError("sbx create failed: not signed in");
  };
  await expect(runInit()).rejects.toThrow("not signed in");
  fake.sandboxes.create = create;
  expect(await runLaunch()).toBe(7);
  expect(fake.calls[0]).toBe(`create ${work}`);
});

test("refuses a sandbox that has anything else mounted", async () => {
  await runInit();
  fake.existing[0]?.mounts.push("/other");
  fake.calls.length = 0;
  await expect(runLaunch()).rejects.toThrow('/other. Run "rho sandbox reset');
  expect(fake.calls).toEqual([]);
});

test("checks models.json and extensions before creating a sandbox", async () => {
  const extensionsDir = join((await runInit()).dir, "extensions");
  fake.existing.length = 0;
  fake.calls.length = 0;
  mkdirSync(join(extensionsDir, "x"));
  const manifest = join(extensionsDir, "x", "package.json");
  writeFileSync(manifest, '{"dependencies":{"ms":"1"}}');
  await expect(runLaunch()).rejects.toThrow("npm packages");
  rmSync(join(home, ".config", "rho", "models.json"));
  await expect(runLaunch()).rejects.toThrow("No model is set up");
  expect(fake.calls).toEqual([]);
});

test("launches a project by ID from any folder", async () => {
  const { id } = await runInit();
  expect(await runLaunchById(id)).toBe(7);
  expect(fake.existing.map(({ mounts }) => mounts)).toEqual([[work]]);
});

test("launching by ID mounts only the project, not a repo around it", async () => {
  const notes = join(work, "notes");
  mkdirSync(notes);
  const { id } = await runInit(notes);
  git(work, "init", "-q");
  await runLaunchById(id);
  expect(fake.existing.map(({ mounts }) => mounts)).toEqual([[notes]]);
});

test("explains an ID that can't be launched", async () => {
  await expect(runLaunchById("nope")).rejects.toThrow("rho project list");

  const { id } = await runInit();
  rmSync(work, { recursive: true });
  fake.calls.length = 0;
  await expect(runLaunchById(id)).rejects.toThrow("no longer exists");
  expect(fake.calls).toEqual([]);
});

test("refuses to launch a bare repo by ID", async () => {
  const bare = join(home, "bare");
  const tree = join(home, "tree");
  git(work, "init", "-q");
  git(work, "commit", "-q", "--allow-empty", "-m", "x");
  git(home, "clone", "-q", "--bare", work, bare);
  git(bare, "worktree", "add", "-q", tree);
  const { id } = await runInit(tree);
  await expect(runLaunchById(id)).rejects.toThrow("bare repo");
});

async function prepare(cwd = work) {
  const events: LaunchEvent[] = [];
  const report = (event: LaunchEvent) => events.push(event);
  const error = await prepareLaunch({ ...options(cwd), report }).then(
    () => undefined,
    (error: UserError) => error,
  );
  const steps = events.map((event) =>
    "step" in event ? `${event.type} ${event.step}` : event.type,
  );
  return { events, steps, error };
}

test("prepares a launch step by step, and then runs only Pi", async () => {
  const project = await runInit();
  const [sandbox] = fake.existing;
  if (sandbox) sandbox.running = false;
  fake.calls.length = 0;
  const { events, steps } = await prepare();
  expect(steps).toEqual([
    ...["started folder", "plan", "done folder"],
    ...["started sandbox", "done sandbox"],
    ...["started copy", "done copy"],
    ...["started network", "done network", "ready"],
  ]);
  expect(events[1]).toEqual({
    ...{ type: "plan", project: project.id, folder: work },
    ...{ resources: 0, packages: 0, settings: 0 },
    ...{ hosts: ["models.example:443"], blocked: [], model: "local/m" },
  });
  expect(events).toContainEqual({
    ...{ type: "done", step: "sandbox", was: "stopped" },
  });
  expect(fake.calls[0]).toBe(`start ${sandbox?.name}`);
  expect(fake.calls.some((call) => call.startsWith("pi "))).toBe(false);

  fake.calls.length = 0;
  await launch({ ...options(work), piArgs: [], prepared: true });
  expect(fake.calls).toEqual(["pi --model local/m"]);
});

test("checks the mounts again before it runs a prepared sandbox", async () => {
  await runInit();
  await prepare();
  fake.calls.length = 0;
  fake.existing[0]?.mounts.push("/other");
  const run = () => launch({ ...options(work), piArgs: [], prepared: true });
  await expect(run()).rejects.toThrow("/other");
  fake.existing.length = 0;
  await expect(run()).rejects.toThrow("no sandbox any more");
  expect(fake.calls).toEqual([]);
});

test("stops at the step that fails", async () => {
  await runInit();
  fake.existing[0]?.mounts.push("/other");
  const { steps, error } = await prepare();
  expect(steps.at(-1)).toBe("started sandbox");
  expect(error?.code).toBe("wrong-mounts");
});

const PAID = "paid.example:443";

/** Adds a server with a key. Resolves to a project that lists `models`. */
async function withKeyServer(models?: string[]) {
  const providers = {
    paid: {
      baseUrl: "https://paid.example/v1",
      apiKey: "sbx-paid",
      models: [{ id: "p" }],
    },
    local: { baseUrl: "https://models.example/v1", models: [{ id: "m" }] },
  };
  write(home, ".config/rho/models.json", JSON.stringify({ providers }));
  const project = await runInit();
  const file = join(project.dir, "project.json");
  const data = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...data, models }));
  fake.calls.length = 0;
  messages.length = 0;
}

/** Keeps the models.json that the sandbox gets, before rho deletes it. */
function watchModels() {
  const copied: { from: string; providers: string[] }[] = [];
  const { replace } = fake.sandboxes;
  fake.sandboxes.replace = async (name, copies) => {
    const from = copies[0]?.from ?? "";
    const { providers } = JSON.parse(readFileSync(from, "utf8"));
    copied.push({ from, providers: Object.keys(providers) });
    await replace(name, copies);
  };
  return copied;
}
const network = () =>
  fake.calls.filter((call) => /^(allow|block|pi) /.test(call));

test("blocks a server that needs a key before Pi starts", async () => {
  await withKeyServer();
  const copied = watchModels();
  await runLaunch();
  expect(network()).toEqual([
    `block ${PAID}`,
    "allow models.example:443",
    "pi --model local/m",
  ]);
  expect(copied[0]?.providers).toEqual(["local"]);
  expect(() => readFileSync(copied[0]?.from ?? "")).toThrow("ENOENT");
});

test("allows only the models that the project lists", async () => {
  await withKeyServer(["paid/p", "gone/x"]);
  const copied = watchModels();
  await runLaunch();
  expect(network()).toEqual([`allow ${PAID}`, "pi --model paid/p"]);
  expect(copied[0]?.providers).toEqual(["paid"]);
  expect(messages.join()).toContain("aren't in models.json: gone/x");
});

test("never runs Pi if a block fails", async () => {
  await withKeyServer();
  fake.sandboxes.blockNetwork = async () => {
    throw new UserError("can still reach it");
  };
  await expect(runLaunch()).rejects.toThrow("can still reach it");
  const prepared = { ...options(work), piArgs: [], prepared: true };
  await expect(launch(prepared)).rejects.toThrow("can still reach it");
  expect(network()).toEqual([]);
});

test("stops before the sandbox if no listed model is left", async () => {
  await withKeyServer(["gone/x"]);
  await expect(runLaunch()).rejects.toThrow("gone/x");
  expect(fake.calls).toEqual([]);
});

test("a prepared launch blocks the server again", async () => {
  await withKeyServer();
  await launch({ ...options(work), piArgs: [], prepared: true });
  expect(fake.calls).toEqual([`block ${PAID}`, "pi --model local/m"]);
});

test("the plan names the servers that stay blocked", async () => {
  await withKeyServer();
  const { events } = await prepare();
  expect(events).toContainEqual(
    expect.objectContaining({
      ...{ type: "plan", hosts: ["models.example:443"], blocked: [PAID] },
    }),
  );
});

test("a model that the project may not use falls back to its first", async () => {
  await withKeyServer();
  await launch({ ...options(work), piArgs: [], model: "paid/p" });
  expect(network().at(-1)).toBe("pi --model local/m");
  expect(messages.join()).toContain("can't use paid/p any more");
});

const listAll = () => listProjects(join(home, ".config/rho/projects"));

const PLACEHOLDER = `sbx-rho-${"0".repeat(32)}`;

/** Adds a key for these hosts. Resolves to a project that has `fields`. */
async function withServiceKey(hosts: string[], fields: object) {
  const key = { name: "SEARCH_API_KEY", placeholder: PLACEHOLDER, hosts };
  const keys = JSON.stringify({ schemaVersion: 1, keys: [key] });
  write(home, ".config/rho/keys.json", keys);
  const project = await runInit();
  const file = join(project.dir, "project.json");
  const data = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...data, ...fields }));
  fake.calls.length = 0;
}

test("gives a project's keys and variables to its session only", async () => {
  await withServiceKey(["a.example", "*.b.example"], {
    keys: ["SEARCH_API_KEY"],
    env: { LOG_LEVEL: "debug" },
  });
  await runLaunch();
  const pi = `LOG_LEVEL=debug SEARCH_API_KEY=${PLACEHOLDER} pi --model local/m`;
  expect(fake.calls.slice(-4)).toEqual([
    "allow a.example:443",
    "allow *.b.example:443",
    "allow models.example:443",
    pi,
  ]);

  fake.calls.length = 0;
  await launch({ ...options(work), piArgs: [], prepared: true });
  expect(fake.calls).toEqual([pi]);

  const { events } = await prepare();
  expect(events[1]).toMatchObject({
    keys: ["SEARCH_API_KEY"],
    env: ["LOG_LEVEL"],
  });
});

test("a project that doesn't list a key gets no sign of it", async () => {
  await withServiceKey(["a.example"], {});
  await runLaunch();
  expect(fake.calls.join("\n")).not.toMatch(/sbx-rho|SEARCH|a\.example/);
});

test("stops before the sandbox if rho doesn't have a listed key", async () => {
  await withServiceKey(["a.example"], { keys: ["GONE_KEY"] });
  const error = await runLaunch().catch((error: UserError) => error);
  expect(error).toMatchObject({ code: "unknown-key" });
  expect(fake.calls).toEqual([]);
});

test("a model server stays blocked, whatever hosts a key has", async () => {
  const keys = { keys: ["SEARCH_API_KEY"] };
  await withServiceKey(["paid.example", "*.x.example"], keys);
  const providers = {
    paid: {
      baseUrl: "https://paid.example/v1",
      apiKey: "sbx-paid",
      models: [{ id: "p" }],
    },
    local: { baseUrl: "https://models.example/v1", models: [{ id: "m" }] },
  };
  write(home, ".config/rho/models.json", JSON.stringify({ providers }));
  await runLaunch();
  expect(network().slice(0, 2)).toEqual([
    "allow *.x.example:443",
    `block ${PAID}`,
  ]);
});

const SERVER = {
  command: "npx",
  args: ["-y", "search-mcp@1.2.3"],
  env: { KEY: "\u0024{SEARCH_API_KEY}" },
};

test("merges local servers into Pi's setup, and never copies them", async () => {
  await withServiceKey(["a.example"], { keys: ["SEARCH_API_KEY"] });
  const { dir } = (await listAll())[0] ?? { dir: "" };
  write(dir, "mcp/search.json", JSON.stringify(SERVER));
  await runLaunch();
  const setup = { settings: {}, packages: [], files: [] };
  const merged = { ...setup, mcpServers: { search: SERVER } };
  expect(fake.calls).toContain(`merge ${JSON.stringify(merged)}`);
  expect(fake.calls.join()).not.toContain("/mcp");
  expect(messages.join()).not.toContain("won't start");
});

test("says which local server lacks a variable", async () => {
  await withServiceKey(["a.example"], {});
  const { dir } = (await listAll())[0] ?? { dir: "" };
  write(dir, "mcp/search.json", JSON.stringify(SERVER));
  expect(await runLaunch()).toBe(7);
  expect(messages.join()).toContain(
    "search won't start, because this project has no key or variable SEARCH_API_KEY",
  );

  write(dir, "mcp/search.json", '{"url":"https://a.example/mcp"}');
  fake.calls.length = 0;
  await expect(runLaunch()).rejects.toThrow("rho mcp add");
  expect(fake.calls).toEqual([]);
});

const remote = (name: string, change: object = {}) => ({
  ...{ name, status: "ready" as const, onHost: false },
  ...change,
});
const mcpCalls = () => fake.calls.filter((call) => /^(at|de)tach /.test(call));

test("attaches a project's servers, and detaches all others", async () => {
  await withServiceKey(["a.example"], { mcpServers: ["notion", "linear"] });
  const names = ["notion", "linear", "other"];
  fake.mcp.registered = names.map((name) => remote(name));
  fake.mcp.attached = new Set(["other", "gone", "linear"]);
  await runLaunch();
  const expected = [
    "detach other",
    "detach gone",
    "attach notion",
    "attach linear",
  ];
  expect(mcpCalls()).toEqual(expected);
  expect(fake.calls.at(-1)).toMatch(/^pi /);

  // The second half of the app's launch doesn't rely on the first.
  fake.calls.length = 0;
  fake.mcp.attached = new Set(["other", "gone", "linear"]);
  await launch({ ...options(work), piArgs: [], prepared: true });
  expect(mcpCalls()).toEqual(expected);
  const { events } = await prepare();
  expect(events[1]).toMatchObject({ mcpServers: ["notion", "linear"] });
});

test("a project without a list loses every server", async () => {
  await withServiceKey(["a.example"], {});
  fake.mcp.registered = [remote("notion")];
  fake.mcp.attached = new Set(["notion"]);
  await runLaunch();
  expect(mcpCalls()).toEqual(["detach notion"]);
});

test("doesn't start Pi if a server is still attached", async () => {
  await withServiceKey(["a.example"], {});
  fake.mcp.attached = new Set(["notion"]);
  fake.sandboxes.detachServer = async () => {};
  for (const prepared of [false, true]) {
    await expect(
      launch({ ...options(work), piArgs: [], prepared }),
    ).rejects.toThrow("But sbx says that it has: notion");
  }
  expect(fake.calls.join()).not.toContain("pi --model");
});

test.each([
  ["unknown-server", []],
  ["host-server", [remote("notion", { onHost: true })]],
])("stops before the sandbox with %s", async (code, registered) => {
  await withServiceKey(["a.example"], { mcpServers: ["notion"] });
  fake.mcp.registered = registered;
  const error = await runLaunch().catch((error: UserError) => error);
  expect(error).toMatchObject({ code });
  expect(fake.calls).toEqual([]);
});

test("refuses an open sandbox while any server is registered", async () => {
  await withServiceKey(["a.example"], {});
  fake.mcp.open = true;
  await runLaunch();
  expect(fake.calls.at(-1)).toMatch(/^pi /);

  fake.calls.length = 0;
  fake.mcp.registered = [remote("notion")];
  for (const prepared of [false, true]) {
    const error = await launch({
      ...options(work),
      ...{ piArgs: [], prepared },
    }).catch((error: UserError) => error);
    expect(error).toMatchObject({ code: "open-sandbox" });
    expect(String(error)).toContain("rho sandbox reset");
  }
  expect(fake.calls).toEqual([]);
});

test("says what a server still needs, and starts Pi anyway", async () => {
  await withServiceKey(["a.example"], { mcpServers: ["notion", "linear"] });
  fake.mcp.registered = [
    remote("notion", { status: "needs-login" }),
    remote("linear", { status: "needs-key" }),
    remote("other", { status: "needs-login" }),
  ];
  await runLaunch();
  const said = messages.join("\n");
  expect(said).toContain('sign in, with "rho mcp login notion"');
  expect(said).toContain("linear needs a key");
  expect(said).not.toContain("server other");
});
