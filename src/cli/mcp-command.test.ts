import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { UserError } from "../core/errors.ts";
import type { RegisteredServer } from "../core/sandbox.ts";
import { fakeSandboxes, tempHome } from "../core/test-helpers.ts";
import { type Answer, fakeUi } from "./fake-prompts.ts";
import { type Actions, createProgram } from "./program.ts";

let home: string;
let fake: ReturnType<typeof fakeSandboxes>;

beforeEach(() => {
  home = tempHome();
  fake = fakeSandboxes();
  fake.mcp.registered = [
    { name: "notion", status: "ready", onHost: false },
    { name: "linear", status: "needs-login", onHost: false },
    { name: "search", status: "needs-key", onHost: false },
    { name: "files", status: "ready", onHost: true },
  ];
  fake.mcp.hosts = { notion: "mcp.notion.example" };
});
afterEach(() => rmSync(home, { recursive: true }));

/** Runs a command. Without any answers, there is no terminal. */
async function rho(command: string, answers?: Answer[]) {
  const { ui, printed, notified } = fakeUi(answers);
  const { sandboxes } = fake;
  const context = { cwd: home, home, sandboxes, ui };
  await createProgram("1", [], {} as Actions, context).parseAsync(
    command.split(" "),
    { from: "user" },
  );
  return { out: printed.join("\n"), notified: notified.join("\n") };
}
const profile = () => {
  const file = join(home, ".config/rho/library/profiles/web.json");
  return JSON.parse(readFileSync(file, "utf8"));
};

test("lists the servers, and the profiles that use them", async () => {
  await rho("profile create web --mcp-servers notion linear");
  expect((await rho("mcp list")).out.split("\n")).toEqual([
    "notion  mcp.notion.example",
    "  ready",
    "  profiles: web",
    "linear",
    "  needs you to sign in: rho mcp login linear",
    "  profiles: web",
    "search",
    '  needs a key. "sbx mcp ls" shows how to store it.',
    "  profiles: none",
    "files",
    "  runs on this Mac, so projects can't use it",
    "  profiles: none",
  ]);
  expect(JSON.parse((await rho("mcp list --json")).out)[0]).toEqual({
    ...{ name: "notion", status: "ready", onHost: false },
    ...{ host: "mcp.notion.example", profiles: ["web"] },
  });
  const [, , , files] = JSON.parse((await rho("mcp list --json")).out);
  expect(files.host).toBeNull();
  fake.mcp.registered = [];
  expect((await rho("mcp list")).out).toContain("rho mcp add");
  expect((await rho("mcp list --json")).out).toBe("[]");
});

test("chooses a profile's servers with options", async () => {
  const { out, notified } = await rho(
    "profile create web --mcp-servers notion",
  );
  expect(out).toContain("Remote MCP servers: notion");
  expect(notified).toContain("can use the MCP server notion");
  const edit = "profile edit web --mcp-servers";
  await expect(rho(`${edit} nope`)).rejects.toMatchObject({
    code: "unknown-server",
  });
  await expect(rho(`${edit} files`)).rejects.toMatchObject({
    code: "host-server",
  });
  expect(profile().mcpServers).toEqual(["notion"]);
  await rho("profile edit web --no-mcp-servers");
  expect(profile()).not.toHaveProperty("mcpServers");
});

test("chooses them from a list, without those on this Mac", async () => {
  await rho("profile create web --mcp-servers notion linear");
  await expect(rho("profile edit web", [["files"]])).rejects.toThrow();
  fake.mcp.registered = fake.mcp.registered.slice(1);
  const { notified } = await rho("profile edit web", [["linear", "search"]]);
  expect(notified).toContain("Dropped notion");
  expect(profile().mcpServers).toEqual(["linear", "search"]);
});

test("keeps the servers if sbx can't list them", async () => {
  await rho("profile create web --mcp-servers notion");
  await rho("key add SEARCH_API_KEY --host api.search.example");
  fake.sandboxes.registeredServers = async () => {
    throw new UserError("sbx isn't installed.");
  };
  const { notified } = await rho("profile edit web", [["SEARCH_API_KEY"]]);
  expect(notified).toContain("sbx isn't installed");
  expect(profile()).toMatchObject({
    keys: ["SEARCH_API_KEY"],
    mcpServers: ["notion"],
  });
});

const reference = "\u0024{key}";
const ADD = "mcp add docs --url https://docs.example/mcp";

/** Has `sbx mcp add` register a server like this one. */
function onAdd(server: Partial<RegisteredServer>, host = "docs.example") {
  fake.mcp.run = (args) => {
    if (args[0] === "secret") {
      const [, , name = ""] = args;
      // sbx also records where the key is for.
      fake.keys.push(
        { name, hosts: [] },
        { name: `${name}:endpoint`, hosts: [] },
      );
    }
    if (args[1] === "add") {
      const added = { name: "docs", status: "ready", onHost: false } as const;
      fake.mcp.registered = [...fake.mcp.registered, { ...added, ...server }];
      fake.mcp.hosts.docs = host;
    }
    return true;
  };
}

test("adds a server, and says what comes next", async () => {
  onAdd({});
  const { out, notified } = await rho(ADD, []);
  expect(fake.calls).toEqual(["mcp add docs --url https://docs.example/mcp"]);
  expect(out).toContain("Added docs, at docs.example");
  expect(out).toContain("--mcp-servers docs");
  expect(notified).toBe("");
});

test("warns about old sandboxes after the first server", async () => {
  fake.mcp.registered = [];
  onAdd({ status: "needs-login" });
  const { notified } = await rho(ADD, []);
  expect(notified).toContain("rho 0.1.2 or earlier");
  expect(notified).toContain("rho mcp login docs");
});

test.each([
  ["X-Api-Key", `X-Api-Key: ${reference}`],
  ["authorization", `authorization: Bearer ${reference}`],
])("lets sbx ask for the key in the header %s first", async (name, header) => {
  onAdd({});
  const { out } = await rho(`${ADD} --header ${name}`, []);
  expect(fake.calls).toEqual([
    "secret set mcp:docs:key",
    `mcp add docs --url https://docs.example/mcp --header ${header}`,
  ]);
  expect(out).toContain("rho never sees it");
  // It isn't a key that the user could manage with rho key.
  expect((await rho("key list")).out).not.toContain("mcp:docs");
});

test("adds nothing if the user cancels the key", async () => {
  fake.mcp.run = () => false;
  const { notified } = await rho(`${ADD} --header X-Key`, []);
  expect(fake.calls).toEqual(["secret set mcp:docs:key"]);
  expect(notified).toContain("docs wasn't added");
});

test("deletes the key again if sbx doesn't add the server", async () => {
  onAdd({});
  const { run } = fake.mcp;
  fake.mcp.run = (args) => args[1] !== "add" && run(args);
  const { out, notified } = await rho(`${ADD} --header X-Key`, []);
  expect(notified).toContain("sbx didn't add docs");
  expect(out).not.toContain("Added");
  expect(fake.keys).toEqual([]);
});

test.each([
  ["runs on this Mac", { onHost: true }, "docs.example", "on this Mac"],
  ["is somewhere else", {}, "other.example", "a server at other.example"],
])("removes a new server that %s", async (_, server, host, message) => {
  onAdd(server, host);
  await expect(rho(`${ADD} --header X-Key`, [])).rejects.toThrow(message);
  expect(fake.mcp.registered.map(({ name }) => name)).not.toContain("docs");
  expect(fake.keys).toEqual([]);
});

test.each([
  ["notion --url https://a.example", "has an MCP server notion already"],
  ["a/b --url https://a.example", "can't be the name of an MCP server"],
  ["a --url http://a.example", "start with https://"],
  ["a --url dhi.io/fetch", "start with https://"],
  ["a --url https://u:p@a.example", "user name or password"],
  ["a --url https://a.example/?api_key=x", "api_key looks like one"],
  ["a --url https://a.example --header X:Y", "name of a header"],
])("refuses to add %s", async (args, message) => {
  await expect(rho(`mcp add ${args}`, [])).rejects.toThrow(message);
  expect(fake.calls).toEqual([]);
});

test("signs in to a server", async () => {
  await rho("mcp login linear", []);
  expect(fake.calls).toEqual(["mcp auth linear"]);
  fake.mcp.run = () => false;
  const { notified } = await rho("mcp login linear", []);
  expect(notified).toContain("You aren't signed in");
  await expect(rho("mcp login files", [])).rejects.toMatchObject({
    code: "host-server",
  });
});

test("removes a server with its keys, and says what lists it", async () => {
  await rho("profile create web --mcp-servers notion");
  fake.keys.push(
    { name: "mcp:notion:key", hosts: [] },
    { name: "mcp:notion:key:endpoint", hosts: [] },
    { name: "mcp:notion2:key", hosts: [] },
  );
  fake.mcp.run = () => false;
  expect((await rho("mcp remove notion", [])).notified).toContain(
    "notion wasn't removed",
  );
  expect(fake.keys).toHaveLength(3);

  fake.mcp.run = () => true;
  const { out, notified } = await rho("mcp remove notion", []);
  expect(notified).toContain("profile web");
  expect(out).toContain("Removed notion and its key");
  expect(fake.keys.map(({ name }) => name)).toEqual(["mcp:notion2:key"]);
  await expect(rho("mcp remove nope", [])).rejects.toMatchObject({
    code: "unknown-server",
  });
});

test("prints what to run without a terminal", async () => {
  const { out } = await rho(`${ADD} --header X-Key`);
  expect(out).toContain("  sbx secret set mcp:docs:key\n  sbx mcp add docs");
  expect(out).toContain(`'X-Key: ${reference}'`);
  expect((await rho("mcp login notion")).out).toContain("sbx mcp auth notion");
  fake.keys.push({ name: "mcp:notion:key", hosts: [] });
  await expect(rho("mcp remove notion")).rejects.toThrow(
    "sbx mcp rm notion --force\n  sbx secret rm mcp:notion:key --force",
  );
  expect(fake.calls).toEqual([]);
});
