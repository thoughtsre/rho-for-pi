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
  parseModelConfig,
  readModelConfig,
  readProviders,
  removeModel,
} from "./models.ts";
import { tempHome } from "./test-helpers.ts";

function config(...urls: string[]) {
  const providers = Object.fromEntries(
    urls.map((baseUrl, i) => [
      `p${i}`,
      { baseUrl, models: [{ id: `org/m${i}` }] },
    ]),
  );
  return parseModelConfig(JSON.stringify({ providers }));
}

test("uses the first model and every server", () => {
  expect(config("https://a.example/v1", "http://b.example:8000/v1")).toEqual({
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
  expect(() => parseModelConfig("{}")).toThrow("no provider lists a model");
  expect(() => parseModelConfig("null")).toThrow("no provider lists a model");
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
