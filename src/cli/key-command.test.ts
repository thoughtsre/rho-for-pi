import { rmSync } from "node:fs";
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
    "Other keys in sbx, which no model in the file uses:",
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
