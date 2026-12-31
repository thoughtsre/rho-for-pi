import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  neededVariables,
  readLocalServer,
  readLocalServers,
} from "./local-servers.ts";
import { tempHome, write } from "./test-helpers.ts";

let home: string;
beforeEach(() => {
  home = tempHome();
});
afterEach(() => rmSync(home, { recursive: true }));

const reference = (name: string) => `\u0024{${name}}`;

function read(data: unknown, name = "server.json") {
  write(home, `mcp/${name}`, JSON.stringify(data));
  return readLocalServer(join(home, "mcp", name));
}
const run = (command: string, ...args: string[]) => read({ command, args });

test("reads every server in a project, by name", async () => {
  expect(await readLocalServers(home)).toEqual({});
  const server = {
    command: "npx",
    args: ["-y", "@scope/search-mcp@1.2.3", "--verbose"],
    env: { API_KEY: reference("SEARCH_API_KEY"), HOME: reference("HOME") },
    timeout: 30,
  };
  await read(server, "search.json");
  await read({ command: "/usr/bin/other" }, "my_other.json");
  expect(await readLocalServers(home)).toEqual({
    search: server,
    my_other: { command: "/usr/bin/other" },
  });
  expect(neededVariables(server)).toEqual(["SEARCH_API_KEY"]);
});

test.each([
  [[], "is an object"],
  [{ url: "https://a.example/mcp" }, "sbx mcp add"],
  [{ mcpServers: { a: {} } }, "one server's own entry"],
  [{ command: " " }, "needs a command"],
  [{ command: "a", args: "b" }, "args must be"],
  [{ command: "a", env: { A: 1 } }, "the value of A"],
  [{ command: "a", env: { A: reference("B:-c") } }, "only replaces plain"],
])("refuses %j", async (data, message) => {
  await expect(read(data)).rejects.toThrow(message);
});

test("never repeats what could be a real key", async () => {
  const error = await read({
    command: "a",
    env: { SEARCH_API_KEY: "sk-real" },
  }).catch((error) => error.message);
  expect(error).toContain("rho key add");
  expect(error).not.toContain("sk-real");
});

test.each(["mcp-gateway.json", "MCP_Gateway.json"])(
  "refuses the name %s",
  async (name) => {
    await expect(read({ command: "a" }, name)).rejects.toThrow("own server");
  },
);

test("refuses a name that Pi wouldn't take", async () => {
  await expect(read({ command: "a" }, "a.b.json")).rejects.toThrow("letters");
});

test.each([
  ["npx", "-y", "search-mcp"],
  ["npx", "search-mcp@latest"],
  ["npx", "search-mcp@^1.2.3"],
  ["npx", "github:someone/search-mcp"],
  ["npx", "-y"],
  ["npx", "-p", "search-mcp", "search"],
  ["npx", "--package=search-mcp@1", "search"],
  ["/opt/bin/npx", "search-mcp"],
  ["bunx", "search-mcp"],
  ["uvx", "search-mcp"],
  ["uvx", "search-mcp@latest"],
  ["uvx", "--from", "search-mcp>=1.0", "search"],
  ["uvx", "--with", "other", "search-mcp==1.2.3"],
  ["uvx", "--from", "git+https://a.example/x", "search"],
])("refuses a package without an exact version: %s %s", async (...line) => {
  const [command, ...args] = line;
  await expect(run(command, ...args)).rejects.toThrow("exact version");
});

test.each([
  ["npx", "-y", "search-mcp@1.2.3", "other"],
  ["npx", "-p", "@a/b@1.2.3-rc.1", "search"],
  ["npx", "--package=search-mcp@1.2.3", "search"],
  ["bunx", "search-mcp@1.2.3"],
  ["uvx", "search-mcp==1.2.3"],
  ["uvx", "--from", "search-mcp[cli]==1.2.3", "search"],
  ["uvx", "--with=other==1.0", "search-mcp@1.2.3"],
  ["node", "server.js"],
])("accepts %s %s", async (...line) => {
  const [command, ...args] = line;
  await expect(run(command, ...args)).resolves.toMatchObject({ args });
});
