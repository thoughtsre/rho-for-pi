import { readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { fakeSandboxes, tempHome, write } from "../core/test-helpers.ts";
import { type Answer, fakeUi } from "./fake-prompts.ts";
import { type Actions, createProgram } from "./program.ts";

let home: string;
let fake: ReturnType<typeof fakeSandboxes>;

beforeEach(() => {
  home = tempHome();
  fake = fakeSandboxes();
  const server = (host: string, apiKey: string, ...ids: string[]) => ({
    ...{ baseUrl: `https://${host}/v1`, apiKey },
    models: ids.map((id) => ({ id })),
  });
  const providers = {
    local: server("local.example", "not-needed", "m"),
    "openai-api": server("api.openai.com", "sbx-openai-api", "a", "b"),
    office: server("office.example:8443", "sbx-office", "x"),
  };
  write(home, ".config/rho/models.json", JSON.stringify({ providers }));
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
  return { out: printed.join("\n"), notified };
}

test("lists the keys with their models", async () => {
  fake.keys.push(
    { name: "openai", hosts: [] },
    { name: "github", hosts: [] },
    // Left from a server that had this name before.
    { name: "sbx-office", hosts: ["old.example"] },
  );
  expect((await rho("key list")).out.split("\n")).toEqual([
    "openai-api  api.openai.com:443",
    "  stored in sbx",
    "  a",
    "  b",
    "office  office.example:8443",
    "  not stored yet. To store it: rho key set office",
    "  x",
    "",
    "Other keys in sbx, which rho doesn't use:",
    "  github",
    "  sbx-office  old.example",
  ]);
  const listed = JSON.parse((await rho("key list --json")).out);
  expect(listed).toHaveLength(4);
  expect(listed[0]).toEqual({
    ...{ name: "openai", provider: "openai-api", host: "api.openai.com:443" },
    ...{ stored: true, models: ["a", "b"] },
  });
  expect(listed[2]).toEqual({
    ...{ name: "github", provider: null, host: null, stored: true, models: [] },
  });
});

test("lets sbx ask for a key, after blocking the server", async () => {
  fake.existing.push({ name: "rho-wizard", mounts: ["/d"], running: true });
  await rho("key set openai-api", []);
  expect(fake.calls).toEqual(["block api.openai.com:443", "secret set openai"]);
  fake.calls.length = 0;
  await rho("key set", ["office"]);
  expect(fake.calls[1]).toBe(
    "secret set-custom --host office.example --placeholder sbx-office",
  );
  fake.sandboxes.blockNetwork = async () => {
    throw new Error("can still reach it");
  };
  fake.calls.length = 0;
  await expect(rho("key set office", [])).rejects.toThrow("can still reach");
  expect(fake.calls).toEqual([]);
});

test("deletes a key", async () => {
  await rho("key remove openai-api", []);
  await rho("key remove office", []);
  expect(fake.calls).toEqual([
    "secret rm openai",
    "secret rm --placeholder sbx-office",
  ]);
});

test("says what to do without a terminal", async () => {
  expect((await rho("key set openai-api")).out).toContain(
    "  sbx secret set openai",
  );
  await expect(rho("key set")).rejects.toThrow("openai-api, office");
  await expect(rho("key set local")).rejects.toThrow("Use one of: openai-api");
  await expect(rho("key remove office")).rejects.toThrow(
    "sbx secret rm --placeholder sbx-office --force",
  );
  expect(fake.calls).toEqual([]);
});

const keysFile = () => join(home, ".config/rho/keys.json");
const savedKeys = () => JSON.parse(readFileSync(keysFile(), "utf8")).keys;
const ADD = "key add SEARCH_API_KEY --host api.search.example";

test("adds a key for a service, and lets sbx ask for it", async () => {
  const { out } = await rho(`${ADD} *.Search.example --header X-Search`, []);
  const [key] = savedKeys();
  expect(key).toEqual({
    name: "SEARCH_API_KEY",
    placeholder: expect.stringMatching(/^sbx-rho-[0-9a-f]{32}$/),
    hosts: ["api.search.example", "*.search.example"],
    header: "X-Search",
  });
  expect(statSync(keysFile()).mode & 0o777).toBe(0o600);
  expect(fake.calls).toEqual([
    `secret set-custom --host api.search.example --host *.search.example --placeholder ${key.placeholder} --header X-Search`,
  ]);
  expect(out).toContain("--keys SEARCH_API_KEY");

  await rho("key add OTHER_TOKEN --host other.example", []);
  const [a, b] = savedKeys();
  expect(a.name).toBe("OTHER_TOKEN");
  expect(a.placeholder).not.toBe(b.placeholder);
});

test("prints the command for a key without a terminal", async () => {
  const { out } = await rho(`${ADD} *.search.example`);
  expect(out).toContain(
    "sbx secret set-custom --host api.search.example --host '*.search.example' --placeholder sbx-rho-",
  );
  expect(out).not.toContain("--env");
  expect(fake.calls).toEqual([]);
});

test.each([
  ["search_key --host a.example", "can't be the name of a key"],
  ["PATH --host a.example", "the sandbox needs it"],
  ["HTTPS_PROXY --host a.example", "the sandbox needs it"],
  ["A_KEY --host *", "too many hosts"],
  ["A_KEY --host **", "too many hosts"],
  ["A_KEY --host *.com", "too many hosts"],
  ["A_KEY --host https://a.example", "without https://"],
  ["A_KEY --host a.example:8443", "without https://"],
  ["A_KEY --host localhost", "can't be the host"],
  ["A_KEY --host a*.example.com", "can't be the host"],
  ["A_KEY --host a.example --header X:Y", "name of a header"],
  ["A_KEY --host api.openai.com", "api.openai.com is a model server"],
  ["A_KEY --host *.openai.com", "api.openai.com is a model server"],
  ["A_KEY --host office.example", "office.example is a model server"],
])("refuses the key %s", async (args, message) => {
  await expect(rho(`key add ${args}`, [])).rejects.toThrow(message);
  expect(() => savedKeys()).toThrow("ENOENT");
  expect(fake.calls).toEqual([]);
});

test("replaces a service's key, and keeps its placeholder", async () => {
  await rho(ADD);
  const [{ placeholder }] = savedKeys();
  await expect(rho(ADD)).rejects.toThrow("There is a key SEARCH_API_KEY");
  await rho("key set SEARCH_API_KEY", []);
  expect(fake.calls).toEqual([
    `secret set-custom --host api.search.example --placeholder ${placeholder}`,
  ]);
  expect(savedKeys()[0].placeholder).toBe(placeholder);
});

test("lists a service's key with the profiles that use it", async () => {
  await rho(ADD);
  await rho("profile create research --keys SEARCH_API_KEY");
  const [{ placeholder }] = savedKeys();
  expect((await rho("key list")).out).toContain(
    "Keys for other services:\nSEARCH_API_KEY  api.search.example\n  not stored yet. To store it: rho key set SEARCH_API_KEY\n  profiles: research",
  );
  fake.keys.push({ name: placeholder, hosts: ["api.search.example"] });
  const listed = JSON.parse((await rho("key list --json")).out);
  expect(listed.slice(2)).toEqual([
    {
      ...{ name: placeholder, provider: null, host: "api.search.example" },
      ...{ stored: true, models: [], variable: "SEARCH_API_KEY" },
      profiles: ["research"],
    },
  ]);
});

test("removes a service's key, and says what lists it", async () => {
  await rho(ADD);
  await rho("profile create research --keys SEARCH_API_KEY");
  const [{ placeholder }] = savedKeys();
  fake.keys.push({ name: placeholder, hosts: ["api.search.example"] });
  const command = "key remove SEARCH_API_KEY";
  await expect(rho(command)).rejects.toThrow(`${placeholder} --force`);

  fake.sandboxes.runInTerminal = async () => false;
  await rho(command, []);
  expect(savedKeys()).toHaveLength(1);

  fake.sandboxes.runInTerminal = async (args) => {
    fake.calls.push(args.join(" "));
    return true;
  };
  const { notified } = await rho(command, []);
  expect(notified.join()).toContain("profile research");
  expect(fake.calls).toEqual([`secret rm --placeholder ${placeholder}`]);
  expect(savedKeys()).toEqual([]);
});

test("forgets a key that sbx doesn't have", async () => {
  await rho(ADD);
  await rho("key remove SEARCH_API_KEY");
  expect(savedKeys()).toEqual([]);
  expect(fake.calls).toEqual([]);
});
