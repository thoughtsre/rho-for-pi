import {
  chmodSync,
  lstatSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  addModels,
  needsList,
  parseModelConfig,
  parseModelList,
  parseProviders,
  readModelConfig,
  readProviders,
  removeModel,
  selectModels,
} from "./models.ts";
import { tempHome } from "./test-helpers.ts";

function config(...urls: string[]) {
  const providers = Object.fromEntries(
    urls.map((baseUrl, i) => [
      `p${i}`,
      { baseUrl, models: [{ id: `org/m${i}` }] },
    ]),
  );
  return selectModels({ providers });
}

test("uses the first model and every server", () => {
  const found = config("https://a.example/v1", "http://b.example:8000/v1");
  expect(found).toMatchObject({
    defaultModel: "p0/org/m0",
    models: ["p0/org/m0", "p1/org/m1"],
    hosts: ["a.example:443", "b.example:8000"],
  });
});

test("names localhost in the rule for a server on this machine", () => {
  expect(config("http://host.docker.internal:1234/v1").hosts).toEqual([
    "localhost:1234",
  ]);
});

test.each([
  ["a localhost address", "http://localhost:1234/v1", "host.docker.internal"],
  ["an invalid address", "not a url", "invalid baseUrl"],
  ["another protocol", "file:///etc/passwd", "http or https"],
])("rejects %s", (_name, url, message) => {
  expect(() => config(url)).toThrow(message);
});

test("rejects a file without a model", () => {
  expect(() => parseModelConfig({})).toThrow("no provider lists a model");
  expect(() => parseModelConfig(null)).toThrow("no provider lists a model");
});

/** A server with a key, two without, and another provider for the first. */
const mixed = {
  $schema: "x",
  providers: {
    paid: {
      baseUrl: "https://paid.example/v1",
      apiKey: "sbx-paid",
      models: [{ id: "p1" }, { id: "p2" }],
    },
    local: {
      baseUrl: "https://local.example/v1",
      apiKey: "not-needed",
      compat: { x: 1 },
      models: [{ id: "a/b", cost: 0 }, { id: "l2" }],
    },
    // The same host with another path and no placeholder.
    sneaky: {
      baseUrl: "https://PAID.example:443/v2",
      apiKey: "not-needed",
      models: [{ id: "s" }],
    },
    other: { baseUrl: "http://other.example/v1", models: [{ id: "o" }] },
  },
};

test("without a list, allows every model whose server needs no key", () => {
  const { $schema, providers } = mixed;
  expect(selectModels(mixed)).toEqual({
    defaultModel: "local/a/b",
    models: ["local/a/b", "local/l2", "other/o"],
    hosts: ["local.example:443", "other.example:80"],
    blocked: ["paid.example:443"],
    missing: [],
    data: {
      $schema,
      providers: { local: providers.local, other: providers.other },
    },
  });
  expect(parseModelConfig(mixed).defaultModel).toBe("local/a/b");
});

test("without a list or a key, leaves the file as it is", () => {
  const data = {
    providers: { ...mixed.providers, paid: undefined, sneaky: undefined },
  };
  const plain = JSON.parse(JSON.stringify(data));
  plain.providers.settings = { baseUrl: "https://s.example", headers: {} };
  expect(selectModels(plain).data).toEqual(plain);
  expect(selectModels(plain).hosts).toContain("s.example:443");
});

test("with a list, allows only its models, in its order", () => {
  const list = ["paid/p2", "gone/x", "local/a/b"];
  const { providers } = mixed;
  expect(selectModels(mixed, list)).toEqual({
    defaultModel: "paid/p2",
    models: ["paid/p2", "local/a/b"],
    hosts: ["paid.example:443", "local.example:443"],
    blocked: [],
    missing: ["gone/x"],
    data: {
      $schema: "x",
      providers: {
        paid: { ...providers.paid, models: [{ id: "p2" }] },
        local: { ...providers.local, models: [{ id: "a/b", cost: 0 }] },
      },
    },
  });
  expect(selectModels(mixed, ["other/o"]).blocked).toEqual([
    "paid.example:443",
  ]);
});

test("stops if a project has no model left", () => {
  const { paid } = mixed.providers;
  const code = "no-allowed-model";
  expect(() => selectModels({ providers: { paid } })).toThrow(
    expect.objectContaining({
      code,
      message: expect.stringContaining("rho profile create"),
    }),
  );
  expect(() => selectModels(mixed, ["gone/x"])).toThrow(
    expect.objectContaining({ code, message: expect.stringContaining("gone") }),
  );
  expect(parseModelConfig({ providers: { paid } })).toEqual({
    defaultModel: undefined,
    models: ["paid/p1", "paid/p2"],
  });
});

test("a project needs a list only if every model needs a key", () => {
  const { paid } = mixed.providers;
  const needs = (providers: object) => needsList(parseProviders({ providers }));
  expect(needs({ paid })).toBe(true);
  expect(needs({ ...mixed.providers })).toBe(false);
  expect(needs({})).toBe(false);
});

test("refuses a placeholder that could be part of another command", () => {
  const paid = { ...mixed.providers.paid, apiKey: "sbx-x; rm -rf ~" };
  expect(() => parseModelConfig({ providers: { paid } })).toThrow(
    'provider "paid": an apiKey that starts with "sbx-"',
  );
});

test.each([
  ["no list", {}, "at least one"],
  ["an empty list", [], "at least one"],
  ["a name without a provider", ["m"], "a provider and a model"],
  ["a control character", ["a/b\u001b"], "a provider and a model"],
  ["one model twice", ["a/b", "a/b"], "listed twice"],
])("refuses %s as a list of models", (_name, value, message) => {
  expect(() => parseModelList(value)).toThrow(message);
});

let home: string;
let file: string;
beforeEach(() => {
  home = tempHome();
  file = join(home, "models.json");
});
afterEach(() => rmSync(home, { recursive: true }));

const save = (data: unknown) => writeFileSync(file, JSON.stringify(data));
const saved = () => JSON.parse(readFileSync(file, "utf8"));
const model = (id: string) => ({
  id,
  contextWindow: 1000,
  maxTokens: 250,
  images: false,
  thinking: false,
});

/** Has fields that rho doesn't know, at every level. */
const existing = {
  $schema: "https://example.com/schema.json",
  providers: {
    a: {
      name: "Server A",
      baseUrl: "https://a.example/v1/",
      compat: { x: true },
      models: [{ id: "a1", samplingParams: { top_k: 20 } }, { id: "a2" }],
    },
    b: { baseUrl: "https://b.example/v1", models: [{ id: "b1", cost: 0 }] },
  },
};

const thinkingLevelMap = {
  off: "off",
  minimal: "minimal",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
};

test("creates the file with a new provider", async () => {
  await addModels(file, {
    provider: "new",
    baseUrl: "https://new.example/v1",
    models: [{ ...model("m1"), images: true, thinking: true }, model("m2")],
    start: { provider: "new", id: "m2" },
  });
  const sizes = { contextWindow: 1000, maxTokens: 250 };
  expect(saved()).toEqual({
    providers: {
      new: {
        baseUrl: "https://new.example/v1",
        api: "openai-completions",
        apiKey: "not-needed",
        models: [
          { id: "m2", ...sizes, input: ["text"] },
          {
            id: "m1",
            ...sizes,
            input: ["text", "image"],
            reasoning: true,
            thinkingLevelMap,
          },
        ],
      },
    },
  });
  expect((await readModelConfig(file)).defaultModel).toBe("new/m2");
});

test("adds to a provider without changing what is there", async () => {
  save(existing);
  await addModels(file, {
    provider: "a",
    baseUrl: "https://a.example/v1",
    models: [model("a1"), model("a3")],
  });
  const { a, b } = existing.providers;
  const added = {
    id: "a3",
    contextWindow: 1000,
    maxTokens: 250,
    input: ["text"],
  };
  expect(saved()).toEqual({
    ...existing,
    providers: { a: { ...a, models: [...a.models, added] }, b },
  });
});

test("moves the starting model and its provider to the front", async () => {
  save(existing);
  const move = (provider: string, id: string) =>
    addModels(file, {
      provider: "a",
      baseUrl: "https://a.example/v1",
      models: [],
      start: { provider, id },
    });
  await move("b", "b1");
  expect((await readModelConfig(file)).models).toEqual([
    "b/b1",
    "a/a1",
    "a/a2",
  ]);
  await move("a", "a2");
  expect((await readModelConfig(file)).models).toEqual([
    "a/a2",
    "a/a1",
    "b/b1",
  ]);
  expect(saved().providers.a.compat).toEqual({ x: true });
  expect(saved().providers.a.models[1]).toEqual(existing.providers.a.models[0]);
});

test("saves nothing if the file no longer fits the answers", async () => {
  save(existing);
  const base = { provider: "a", baseUrl: "https://a.example/v1" };
  await expect(
    addModels(file, {
      ...base,
      baseUrl: "https://c.example",
      models: [model("x")],
    }),
  ).rejects.toThrow("another URL");
  await expect(
    addModels(file, {
      ...base,
      models: [model("x")],
      start: { provider: "b", id: "gone" },
    }),
  ).rejects.toThrow("no longer has gone");
  await expect(removeModel(file, { provider: "a", id: "b1" })).rejects.toThrow(
    "no longer has b1",
  );
  expect(saved()).toEqual(existing);
});

test("removes a model, and a provider with its last one", async () => {
  save(existing);
  await removeModel(file, { provider: "a", id: "a1" });
  const { a, b } = existing.providers;
  expect(saved()).toEqual({
    ...existing,
    providers: { a: { ...a, models: [{ id: "a2" }] }, b },
  });
  await removeModel(file, { provider: "a", id: "a2" });
  expect(saved()).toEqual({ ...existing, providers: { b } });
  await removeModel(file, { provider: "b", id: "b1" });
  expect(saved()).toEqual({ ...existing, providers: {} });
  await expect(readModelConfig(file)).rejects.toThrow("rho model add");
});

test("keeps a symlink and the file's permissions", async () => {
  const target = join(home, "dotfiles.json");
  save(existing);
  writeFileSync(target, readFileSync(file));
  chmodSync(target, 0o600);
  rmSync(file);
  symlinkSync(target, file);
  await removeModel(file, { provider: "a", id: "a1" });
  expect(lstatSync(file).isSymbolicLink()).toBe(true);
  expect(statSync(target).mode & 0o777).toBe(0o600);
  expect((await readProviders(target))[0]?.models).toEqual(["a2"]);
  expect(readdirSync(home).filter((name) => name.endsWith(".tmp"))).toEqual([]);

  rmSync(target);
  const { a } = existing.providers;
  await expect(
    addModels(file, {
      provider: "a",
      baseUrl: a.baseUrl,
      models: [model("x")],
    }),
  ).rejects.toThrow("link to a file that doesn't exist");
});

test.each([
  ["[]", "isn't in Pi's models.json format"],
  ['{"providers": []}', "isn't in Pi's models.json format"],
  ["{oops", "models.json: "],
  [
    '{"providers": {"a": {"baseUrl": "https://a.example", "models": {}}}}',
    "needs a list of models",
  ],
])("never overwrites a file it can't read: %s", async (text, message) => {
  writeFileSync(file, text);
  const added = addModels(file, {
    provider: "a",
    baseUrl: "https://a.example",
    models: [model("x")],
  });
  await expect(added).rejects.toThrow(message);
  expect(readFileSync(file, "utf8")).toBe(text);
});

test("suggests rho model add when there is no file", async () => {
  await expect(readModelConfig(file)).rejects.toThrow("rho model add");
  expect(await readProviders(file)).toEqual([]);
});

test("gives a provider with a key a placeholder", async () => {
  const thinking = { ...model("m"), thinking: true };
  await addModels(file, {
    provider: "office",
    baseUrl: "https://office.example/v1",
    needsKey: true,
    models: [thinking],
  });
  await addModels(file, {
    provider: "openai-api",
    baseUrl: "https://api.openai.com/v1",
    needsKey: true,
    models: [thinking],
  });
  const { office, "openai-api": openAi } = saved().providers;
  expect(office).toMatchObject({
    ...{ api: "openai-completions", apiKey: "sbx-office" },
    models: [{ reasoning: true, thinkingLevelMap }],
  });
  expect(openAi).toMatchObject({
    ...{ api: "openai-responses", apiKey: "sbx-openai-api" },
    models: [{ reasoning: true }],
  });
  expect(openAi.models[0]).not.toHaveProperty("thinkingLevelMap");

  // Someone took the placeholder out meanwhile, so nothing blocks the server.
  const more = { provider: "office", baseUrl: "https://office.example/v1" };
  await expect(
    addModels(file, { ...more, models: [model("m2")] }),
  ).rejects.toThrow("another apiKey");
});
