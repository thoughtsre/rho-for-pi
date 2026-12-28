import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, test } from "vitest";
import { fakeSandboxes, startServer, tempHome } from "../core/test-helpers.ts";
import { type Actions, createProgram } from "./program.ts";

let home: string;
let file: string;
let server: Awaited<ReturnType<typeof startServer>>;
let offered: object[];
let onRequest: () => void;
/** What the user types, and what rho saves. */
let url: string;
let baseUrl: string;

beforeEach(async () => {
  home = tempHome();
  file = join(home, ".config", "rho", "models.json");
  offered = [
    { id: "big", max_model_len: 1_048_576, model_type: "vlm" },
    { id: "small", max_model_len: 8192, model_type: "llm" },
    { id: "unknown" },
  ];
  onRequest = () => {};
  server = await startServer((request, response) => {
    onRequest();
    if (request.url !== "/v1/models") response.writeHead(404).end();
    else response.end(JSON.stringify({ data: offered }));
  });
  url = `http://localhost:${server.port}/v1`;
  baseUrl = `http://host.docker.internal:${server.port}/v1`;
});
afterEach(() => {
  server.close();
  rmSync(home, { recursive: true });
});

/** Types one answer at each prompt, then Ctrl+D. No answers: no terminal. */
async function rho(command: string, answers?: string[]) {
  const input = new PassThrough();
  const output = new PassThrough();
  const left = [...(answers ?? [])];
  const printed: string[] = [];
  let shown = "";
  output.on("data", (chunk) => {
    shown += chunk;
    if (!/(: |\] )$/.test(String(chunk))) return;
    // Like a person, answer only once the question is being waited on.
    setImmediate(() => {
      const next = left.shift();
      if (next === undefined) input.end();
      else input.write(`${next}\n`);
    });
  });
  const program = createProgram("1.2.3", [], {} as Actions, {
    libraryDir: join(home, ".config", "rho", "library"),
    cwd: home,
    home,
    sandboxes: fakeSandboxes().sandboxes,
    ui: {
      print: (line) => printed.push(line),
      notify: () => {},
      terminal: answers && { input, output },
    },
  });
  const args = ["model", ...command.split(" ")];
  const error = await program.parseAsync(args, { from: "user" }).then(
    () => undefined,
    (error: Error) => error.message,
  );
  return { out: printed.join("\n"), shown, error, left };
}

const text = () => readFileSync(file, "utf8");
const saved = () => JSON.parse(text());
const save = (providers: object) =>
  writeFileSync(file, JSON.stringify({ providers }));
const ids = (name: string) =>
  saved().providers[name].models.map(({ id }: { id: string }) => id);
const provider = (host: string, ...models: string[]) => ({
  baseUrl: `https://${host}/v1`,
  models: models.map((id) => ({ id })),
});

test("sets up the first model", async () => {
  rmSync(file);
  const { shown, out, error, left } = await rho("add", [url, "", "1", "1", ""]);
  expect(error).toBeUndefined();
  expect(left).toEqual([]);
  expect(shown).toContain(`Using ${baseUrl}\n`);
  expect(shown).toContain("Provider name [local]: ");
  expect(shown).toContain("  1  big      context 1,048,576  images\n");
  expect(shown).toContain("  2  small    context 8,192\n");
  expect(shown).toContain("  3  unknown\n");
  expect(shown).toContain(
    "  1  big  context 1,048,576  output 32,000  images  thinking\n",
  );
  expect(shown).not.toContain("start with");
  expect(out).toContain("Added big (local)\nPi starts with big (local)");
  expect(saved()).toEqual({
    providers: {
      local: {
        baseUrl,
        api: "openai-completions",
        apiKey: "not-needed",
        models: [
          {
            id: "big",
            contextWindow: 1_048_576,
            maxTokens: 32_000,
            input: ["text", "image"],
            reasoning: true,
          },
        ],
      },
    },
  });
});

test("asks again after every bad answer", async () => {
  const { shown, error, left } = await rho("add", [
    "",
    "3",
    "2",
    "",
    "localhost",
    "http://localhost:1/v1",
    `${url}/nothing`,
    url,
    "Bad Name",
    "local",
    "mine",
    "",
    "4",
    "3-1",
    "x",
    "2-3",
    "1",
    "3",
    "256k",
    "0",
    "1,000",
    "9",
    "2",
    "9",
    "",
  ]);
  expect(error).toBeUndefined();
  expect(left).toEqual([]);
  expect(shown).toContain("starting with http:// or https://");
  expect(shown).toContain("Can't reach http://localhost:1/v1/models");
  expect(shown).toContain("There is nothing at");
  expect(shown).toContain("can't be a provider name");
  expect(shown).toContain('"local" is in the file already');
  expect(shown).toContain(`"4" isn't one of the choices`);
  // It is on the list, but wasn't picked.
  expect(shown).toContain(`"1" isn't one of the choices`);
  expect(shown.match(/Type a whole number/g)).toHaveLength(2);
  expect(Object.keys(saved().providers)).toEqual(["mine", "local"]);
  expect(saved().providers.mine.models).toEqual([
    { id: "small", contextWindow: 8192, maxTokens: 2048, input: ["text"] },
    {
      id: "unknown",
      contextWindow: 1000,
      maxTokens: 250,
      input: ["text"],
      reasoning: true,
    },
  ]);
});

test("adds /v1 to the URL if that is where the models are", async () => {
  rmSync(file);
  await rho("add", [url.replace("/v1", "/"), "", "1", "", ""]);
  expect(saved().providers.local.baseUrl).toBe(baseUrl);
});

test("changes a model's settings before saving", async () => {
  rmSync(file);
  const { shown, left } = await rho("add", [
    url,
    "",
    "1",
    "",
    "1",
    "4096",
    "5000",
    "",
    "n",
    "y",
    "1",
    "",
    "2000",
    "",
    "",
    "1",
    "8192",
    "",
    "",
    "",
    "",
  ]);
  expect(left).toEqual([]);
  expect(shown).toContain("Maximum output tokens [1,024]: ");
  expect(shown).toContain("more than the context window of 4,096");
  expect(saved().providers.local.models).toEqual([
    {
      id: "big",
      contextWindow: 8192,
      maxTokens: 2000,
      input: ["text"],
      reasoning: true,
    },
  ]);
});

test("a second run adds to the same provider, and can change the start", async () => {
  rmSync(file);
  await rho("add", [url, "", "1", "", ""]);
  // Only what isn't in the file is numbered.
  const second = await rho("add", ["1", "1", "", "2", ""]);
  expect(second.shown).toContain(
    `  1  local         localhost:${server.port}\n  2  a new server\n`,
  );
  expect(second.shown).not.toContain("Server URL");
  expect(second.shown).not.toContain("Provider name");
  expect(second.shown).toContain("  1  small    context 8,192\n");
  expect(second.shown).toContain("  1  big  (local)\n  2  small  (local)\n");
  expect(second.out).toContain("Pi starts with small (local)");
  expect(ids("local")).toEqual(["small", "big"]);

  // Enter adds nothing, but still offers to change the starting model.
  const third = await rho("add", ["1", "", "2"]);
  expect(third).toMatchObject({ error: undefined, left: [] });
  expect(ids("local")).toEqual(["big", "small"]);

  offered.pop();
  const before = text();
  // Typing the URL again finds the same provider.
  const fourth = await rho("add", ["2", `${url}/`, ""]);
  expect(fourth.shown).not.toContain("Provider name");
  expect(fourth.shown).toContain("in the file already");
  expect(fourth.out).toBe("Nothing changed.");
  expect(text()).toBe(before);
});

test("asks again if a provider's server can't be reached", async () => {
  const down = await startServer(() => {});
  down.close();
  const at = (port: number) => ({
    baseUrl: `http://host.docker.internal:${port}/v1`,
    models: [{ id: "small" }],
  });
  save({ down: at(down.port), up: at(server.port) });
  const { shown, error, left } = await rho("add", ["1", "2", "1", "", "1", ""]);
  expect({ error, left }).toEqual({ error: undefined, left: [] });
  expect(shown).toContain(`Can't reach http://localhost:${down.port}`);
  expect(ids("up")).toEqual(["small", "big"]);
  expect(ids("down")).toEqual(["small"]);
});

test("suggests another name when the host's name is taken", async () => {
  const { shown } = await rho("add", ["2", url]);
  expect(shown).toContain("Provider name [local-2]: ");
});

test("keeps an edit made while the questions were open", async () => {
  // rho has read the file by the time it asks the server.
  onRequest = () => save({ local: provider("models.example", "m", "by-hand") });
  const { shown, error } = await rho("add", [
    "2",
    url,
    "mine",
    "1",
    "",
    "1",
    "",
  ]);
  expect(error).toBeUndefined();
  expect(shown).not.toContain("by-hand");
  expect(ids("local")).toEqual(["m", "by-hand"]);
  expect(ids("mine")).toEqual(["big"]);
});

test("saves nothing if cancelled at any question, or without a terminal", async () => {
  const before = text();
  const answers = [
    "2",
    url,
    "mine",
    "1,3",
    "1",
    "4096",
    "2",
    "1",
    "",
    "",
    "",
    "",
  ];
  for (let i = 0; i <= answers.length; i++) {
    const { error, left } = await rho("add", answers.slice(0, i));
    expect(left).toEqual([]);
    expect(error).toContain("nothing was added");
    expect(text()).toBe(before);
  }
  expect((await rho("add")).error).toContain("needs a terminal");
  expect((await rho("add", [...answers, ""])).error).toBeUndefined();
  expect(ids("mine")).toEqual(["big", "unknown"]);
});

test("explains a server without models", async () => {
  offered = [];
  const { shown, error } = await rho("add", ["2", url]);
  expect(shown).toContain("offers no models");
  expect(error).toContain("nothing was added");
});

test("lists models and compares them with each server", async () => {
  server.close();
  const down = await rho("list");
  expect(down.out).toContain("local  https://models.example/v1\n  Can't reach");
  expect(down.out).toContain("  m  starts with Pi");

  const other = await startServer((_request, response) =>
    response.end(JSON.stringify({ data: offered })),
  );
  const otherUrl = `http://host.docker.internal:${other.port}/v1`;
  save({
    here: { baseUrl: otherUrl, models: [{ id: "gone" }, { id: "small" }] },
    down: { baseUrl, models: [{ id: "m" }] },
  });
  const { out } = await rho("list");
  const json = JSON.parse((await rho("list --json")).out);
  other.close();
  expect(out.split("\n")).toEqual([
    `here  ${otherUrl}`,
    "  gone   starts with Pi, no longer offered",
    "  small",
    "",
    '  Not added yet (use "rho model add"):',
    "  big",
    "  unknown",
    `down  ${baseUrl}`,
    expect.stringContaining(`  Can't reach ${url}/models`),
    "  m",
  ]);
  expect(json).toEqual([
    {
      provider: "here",
      baseUrl: otherUrl,
      models: [
        { id: "gone", start: true, added: true, offered: false },
        { id: "small", start: false, added: true, offered: true },
        { id: "big", start: false, added: false, offered: true },
        { id: "unknown", start: false, added: false, offered: true },
      ],
    },
    {
      provider: "down",
      baseUrl,
      error: expect.stringContaining("Can't reach"),
      models: [{ id: "m", start: false, added: true, offered: null }],
    },
  ]);
});

test("suggests how to start when there is no file", async () => {
  rmSync(file);
  expect((await rho("list")).out).toContain("rho model add");
  expect((await rho("list --json")).out).toBe("[]");
  expect((await rho("remove x")).error).toContain("no models to remove");
});

test("removes a model by ID or provider/id, after asking", async () => {
  save({ a: provider("a.example", "org/m1", "m2", "m3") });
  const before = text();
  await rho("remove m2", ["n"]);
  await rho("remove m2", []);
  expect(text()).toBe(before);
  expect((await rho("remove m2")).error).toContain("--yes");
  expect((await rho("remove nope -y")).error).toContain("rho model list");
  expect(text()).toBe(before);

  const { shown, out } = await rho("remove m2", ["y"]);
  expect(shown).toBe("Remove m2 (a)? [y/N] ");
  expect(out).toBe("Removed m2 (a)");
  await rho("remove a/m3 --yes");
  expect(ids("a")).toEqual(["org/m1"]);
});

test("removes a model from a list", async () => {
  save({
    a: provider("a.example", "m1", "m2"),
    b: provider("b.example", "m3"),
  });
  const { shown } = await rho("remove", ["9", "2", "y"]);
  expect(shown).toContain("  1  m1  (a)\n  2  m2  (a)\n  3  m3  (b)\n");
  expect(ids("a")).toEqual(["m1"]);
  expect((await rho("remove", [])).error).toContain("No model was chosen");
  expect((await rho("remove -y")).error).toContain("needs a terminal");
});

test("asks which one when providers share an ID", async () => {
  save({
    a: provider("a.example", "same", "m1"),
    b: provider("b.example", "same", "m2"),
  });
  expect((await rho("remove same -y")).error).toContain("a/same, b/same");
  const { shown } = await rho("remove same", ["2", "y"]);
  expect(shown).toContain("  1  same  (a)\n  2  same  (b)\nModel (1-2): ");
  expect(ids("a")).toEqual(["same", "m1"]);
  expect(ids("b")).toEqual(["m2"]);
});

test("says what else changes when a model goes", async () => {
  save({ a: provider("a.example", "m1"), b: provider("b.example", "m2") });
  const first = await rho("remove m1", ["y"]);
  expect(first.shown).toContain("the provider and its settings will go too");
  expect(first.shown).toContain("Pi will start with m2 (b) instead");
  expect(first.out).toContain("can still reach a.example:443");
  expect(first.out).toContain("rho sandbox reset");
  expect(Object.keys(saved().providers)).toEqual(["b"]);

  const last = await rho("remove m2", ["y"]);
  expect(last.shown).toContain("No models will be left");
  expect(saved().providers).toEqual({});
});

test("says nothing about an address that another provider uses", async () => {
  save({ a: provider("a.example", "m1"), b: provider("a.example", "m2") });
  expect((await rho("remove m1 -y")).out).toBe("Removed m1 (a)");
});
