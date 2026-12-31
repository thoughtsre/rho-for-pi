import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { UserError } from "../core/errors.ts";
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
    "notion",
    "  ready",
    "  profiles: web",
    "linear",
    "  needs you to sign in: sbx mcp auth linear",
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
    profiles: ["web"],
  });
  fake.mcp.registered = [];
  expect((await rho("mcp list")).out).toContain("sbx mcp add");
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
