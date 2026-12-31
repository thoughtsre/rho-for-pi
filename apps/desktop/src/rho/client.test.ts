import { describe, expect, test } from "vitest";
import {
  createRho,
  type Operation,
  operations,
  type RhoError,
} from "./client.ts";
import type { Host, Output, RunOptions } from "./host.ts";

const OK: Output = { code: 0, stdout: "[]", stderr: "" };

/** A host that notes each command, and prints what the test says. */
function recorder(output: Partial<Output> = {}, lines: string[] = []) {
  const run: [args: string[], options?: RunOptions][] = [];
  const terminal: [args: string[], cwd?: string][] = [];
  const host = {
    run: async (args: string[], options?: RunOptions) => {
      run.push(options ? [args, options] : [args]);
      return { ...OK, ...output };
    },
    runLines: async (
      _id: string,
      args: string[],
      options: RunOptions,
      onLine: (line: string) => void,
    ) => {
      run.push([args, options]);
      for (const line of lines) onLine(line);
      return { ...OK, stdout: lines.join("\n"), ...output };
    },
    openTerminal: async (args: string[], cwd?: string) => {
      terminal.push(cwd ? [args, cwd] : [args]);
    },
  } as unknown as Host;
  return { rho: createRho(host), run, terminal };
}

const failure = (code: string, message: string) => ({
  code: 1,
  stdout: JSON.stringify({ error: { code, message } }),
});
const caught = (work: Promise<unknown>) =>
  work.then(
    () => undefined,
    (error: RhoError) => error,
  );

test("the app's allow-list has every command", async () => {
  const { rho, run, terminal } = recorder();
  const changes = {
    add: ["coding/skills/commit", "pi-subagents"],
    remove: ["coding/skills/review"],
    repoLevel: ["coding/skills/commit"],
    userLevel: ["coding/agents/planner.md"],
    set: { compaction: { enabled: false }, limit: -1 },
    unset: ["defaultThinkingLevel"],
  };
  const folder = "/Users/ada/code/my-app";
  const every: Operation[] = [
    operations.applyProfile({ folder }),
    operations.applyProfile({
      folder,
      profile: "coding",
      mode: "reset",
      keepExisting: true,
    }),
    operations.applyProfile({ folder, profile: "coding", mode: "update" }),
    operations.deleteProject("my-app-7f3c2a"),
    operations.resetSandbox("rho-my-app"),
    operations.deleteSandbox("rho-my-app"),
    operations.cleanUp(),
    operations.addResources(["/a/commit", "/a/review"], {}),
    operations.addResources(["npm:@scope/name@1.2.3"], {
      useCase: "coding",
      type: "skill",
    }),
    operations.addResources(["npm:firecrawl-mcp@3.2.1"], {
      useCase: "research",
      type: "mcp",
      name: "firecrawl",
      keys: ["FIRECRAWL_API_KEY"],
    }),
    operations.removeResource("coding/skills/commit"),
    operations.removeProfile("coding"),
    operations.removeModel({ provider: "local", id: "org/model:8b" }),
    operations.removeServer("openai-api"),
  ];
  for (const operation of every) {
    await rho.preview(operation);
    await rho.approve(operation, "0f0f");
  }
  await rho.projects();
  await rho.project("my-app-7f3c2a");
  await rho.moveProject("my-app-7f3c2a", folder);
  await rho.sandboxes();
  await rho.sessions(folder);
  await rho.sessions(folder, true);
  await rho.resources();
  await rho.profiles();
  const models = ["openai-api/gpt-6.3-astra", "local/org/model:8b"];
  await rho.saveProfile("create", "coding", { ...changes, models });
  await rho.saveProfile("create", "plain", {});
  await rho.saveProfile("edit", "coding", { models });
  await rho.saveProfile("edit", "coding", { defaultModels: true });
  await rho.saveProfile("edit", "coding", changes);
  const services = {
    keys: ["GITHUB_TOKEN", "FIRECRAWL_API_KEY"],
    env: { LOG_LEVEL: "debug", GREETING: "-hello there" },
    mcpServers: ["linear"],
  };
  await rho.saveProfile("create", "services", services);
  await rho.saveProfile("edit", "coding", {
    ...services,
    unsetEnv: ["OLD_NAME"],
  });
  await rho.saveProfile("edit", "coding", { keys: [], mcpServers: [] });
  await rho.models(true);
  await rho.models(false);
  await rho.probeServer("http://localhost:1234/v1");
  await rho.addModels({
    provider: "local",
    baseUrl: "http://localhost:1234/v1",
    models: [],
  });
  await rho.addOpenAi();
  await rho.startWith({ provider: "local", id: "org/model:8b" });
  await rho.keys();
  await rho.mcpServers();
  await rho.doctor({ start: false });
  await rho.doctor({ project: "my-app-7f3c2a", start: true });
  await rho.wizardStatus();
  await rho.wizardReview();
  await rho.saveWizard("0f0f");
  await rho.discardWizard();
  await rho.finishWizard();
  await rho.prepareLaunch("1", { project: "my-app-7f3c2a" }, () => {});
  await rho.prepareLaunch(
    "2",
    { project: "my-app-7f3c2a", worktree: folder },
    () => {},
  );
  await rho.openPi({ project: "my-app-7f3c2a" }, false);
  await rho.openPi({ project: "my-app-7f3c2a", worktree: folder }, true);
  await rho.openSession(folder, "a41f09c2-1111");
  await rho.openWizard();
  await rho.setKey("openai-api");
  await rho.removeKey("openai-api");
  await rho.addKey({ name: "GITHUB_TOKEN", hosts: ["api.github.com"] });
  await rho.addKey({
    name: "ACME_API_KEY",
    hosts: ["api.example.com", "*.example.org"],
    header: "X-Api-Key",
  });
  const url = "https://mcp.example.com/mcp?team=a&view=all";
  await rho.addMcpServer({ name: "linear", url });
  await rho.addMcpServer({ name: "acme", url, header: "Authorization" });
  await rho.signInToMcp("linear");
  await rho.removeMcpServer("linear");

  // The Rust tests check this file against the allow-list.
  const commands = {
    run: run.map(([args]) => args),
    terminal: terminal.map(([args]) => args),
  };
  await expect(`${JSON.stringify(commands, null, 2)}\n`).toMatchFileSnapshot(
    "commands.json",
  );
  // Nothing that needs a preview skips it, and only discarding says yes by itself.
  expect(commands.run.filter((args) => args.includes("--yes"))).toEqual([
    ["wizard", "discard", "--yes", "--json"],
  ]);
});

describe("folders", () => {
  test("only a worktree runs in its own folder", async () => {
    const { rho, run, terminal } = recorder();
    await rho.prepareLaunch("1", { project: "a-1" }, () => {});
    await rho.prepareLaunch("2", { project: "a-1", worktree: "/w" }, () => {});
    await rho.openPi({ project: "a-1", worktree: "/w" }, true);
    expect(run).toEqual([
      [["launch", "a-1", "--prepare", "--json"], { cwd: undefined }],
      [["launch", "--prepare", "--json"], { cwd: "/w" }],
    ]);
    expect(terminal).toEqual([
      [["launch", "--prepared", "--", "--continue"], "/w"],
    ]);
  });

  test("listing sessions starts a sandbox only when asked", async () => {
    const { rho, run } = recorder();
    await rho.sessions("/w");
    await rho.sessions("/w", true);
    expect(run.map(([args]) => args.includes("--no-start"))).toEqual([
      true,
      false,
    ]);
  });
});

describe("errors", () => {
  test("have rho's message and code", async () => {
    const { rho } = recorder(
      failure("sandbox-stopped", "The sandbox is stopped."),
    );
    expect(await caught(rho.sessions("/w"))).toMatchObject({
      code: "sandbox-stopped",
      message: "The sandbox is stopped.",
    });
  });

  test("without JSON have the last line of stderr", async () => {
    const { rho } = recorder({
      code: 1,
      stdout: "",
      stderr: "warning: old\nerror: There is no model x.\n",
    });
    expect(
      await caught(rho.startWith({ provider: "a", id: "x" })),
    ).toMatchObject({ message: "There is no model x." });
  });

  test("in a launch come after its events", async () => {
    const lines = [
      '{"type":"started","step":"folder"}',
      JSON.stringify({ error: { code: "wrong-mounts", message: "No." } }),
    ];
    const { rho } = recorder({ code: 1 }, lines);
    const events: unknown[] = [];
    const error = await caught(
      rho.prepareLaunch("1", { project: "a-1" }, (event) => events.push(event)),
    );
    expect(error).toMatchObject({ code: "wrong-mounts" });
    expect(events).toEqual([{ type: "started", step: "folder" }]);
  });

  test("failed checks are a result", async () => {
    const { rho } = recorder({
      code: 1,
      stdout: '[{"name":"sbx","status":"fail"}]',
    });
    expect(await rho.doctor({ start: false })).toEqual([
      { name: "sbx", status: "fail" },
    ]);
  });
});
