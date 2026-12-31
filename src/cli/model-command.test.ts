import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { UserError } from "../core/errors.ts";
import { init } from "../core/init.ts";
import { OPENAI_MODELS } from "../core/openai-models.ts";
import { saveProject } from "../core/project.ts";
import {
  fakeSandboxes,
  startServer,
  tempHome,
  write,
} from "../core/test-helpers.ts";
import { type Answer, ENTER, fakeUi } from "./fake-prompts.ts";
import { type Actions, createProgram } from "./program.ts";

let home: string;
let file: string;
let server: Awaited<ReturnType<typeof startServer>>;
let offered: object[];
let onRequest: () => void;
/** Whether the server refuses, as one that needs an API key does. */
let locked: boolean;
let fake: ReturnType<typeof fakeSandboxes>;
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
  locked = false;
  fake = fakeSandboxes();
  server = await startServer((request, response) => {
    onRequest();
    if (locked) response.writeHead(401).end();
    else if (request.url !== "/v1/models") response.writeHead(404).end();
    else response.end(JSON.stringify({ data: offered }));
  });
  url = `http://localhost:${server.port}/v1`;
  baseUrl = `http://host.docker.internal:${server.port}/v1`;
});
afterEach(() => {
  server.close();
  rmSync(home, { recursive: true });
});

/** Runs a command. Without any answers, there is no terminal. */
async function rho(command: string, answers?: Answer[], input?: string) {
  const { ui, asked, said, printed, notified, busy, left } = fakeUi(
    answers,
    input,
  );
  const program = createProgram("1.2.3", [], {} as Actions, {
    cwd: home,
    home,
    sandboxes: fake.sandboxes,
    ui,
  });
  const args = ["model", ...command.split(" ")];
  const error = await program.parseAsync(args, { from: "user" }).then(
    () => undefined,
    (error: Error) => error.message,
  );
  const messages = asked.map(({ message }) => message);
  const out = printed.join("\n");
  const warned = notified.join("\n");
  return {
    ...{ out, asked, messages, said: said.join("\n"), warned },
    ...{ error, busy, left },
  };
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

/** What every model with thinking on gets. */
const thinkingLevelMap = {
  off: "off",
  minimal: "minimal",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
};

test("sets up the first model", async () => {
  rmSync(file);
  const { asked, messages, said, out, error, left } = await rho("add", [
    "a new provider",
    url,
    ENTER,
    ["big"],
    true,
    "Save",
  ]);
  expect(error).toBeUndefined();
  expect(left).toEqual([]);
  expect(said).toBe(`Using ${baseUrl}`);
  expect(messages).toEqual([
    "Where is the model?",
    "Server URL",
    "Name for this provider",
    "Which models do you want to add?",
    "Does big support thinking?",
    "Save these settings, or choose a model to change?",
  ]);
  expect(asked[0]?.choices).toEqual([
    "a new provider",
    "OpenAI's API    needs an API key",
  ]);
  expect(asked[2]?.initial).toBe("local");
  expect(asked[3]?.choices).toEqual([
    "big      context 1,048,576  images",
    "small    context 8,192",
    "unknown",
  ]);
  expect(asked[4]?.initial).toBe(false);
  expect(asked[5]?.initial).toBe("Save");
  expect(asked[5]?.choices).toEqual([
    "Save",
    "big  context 1,048,576  output 32,000  images  thinking",
  ]);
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
            thinkingLevelMap,
          },
        ],
      },
    },
  });
});

test("explains every bad answer", async () => {
  const { asked, messages, said, error, left } = await rho("add", [
    "a new provider",
    "",
    "localhost",
    "http://localhost:1/v1",
    `${url}/nothing`,
    url,
    "Bad Name",
    "local",
    "mine",
    ["small", "unknown"],
    ["unknown"],
    "256k",
    "0",
    "1,000",
    "small",
    "Save",
  ]);
  expect(error).toBeUndefined();
  expect(left).toEqual([]);
  expect(said).toContain("starting with http:// or https://");
  expect(said).toContain("Can't reach http://localhost:1/v1/models");
  expect(said).toContain("There is nothing at");
  expect(said).toContain("can't be a provider name");
  expect(said).toContain('"local" is in the file already');
  expect(said.match(/Type a whole number/g)).toHaveLength(2);
  // Only the chosen models are listed.
  expect(messages[4]).toContain("Which of them support thinking?");
  expect(asked[4]?.choices).toEqual(["small", "unknown"]);
  expect(messages[5]).toBe("Context window of unknown, in tokens");
  expect(asked[6]?.choices).toEqual([
    "m (local)",
    "small (mine)",
    "unknown (mine)",
  ]);
  expect(Object.keys(saved().providers)).toEqual(["mine", "local"]);
  expect(saved().providers.mine.models).toEqual([
    { id: "small", contextWindow: 8192, maxTokens: 2048, input: ["text"] },
    {
      id: "unknown",
      contextWindow: 1000,
      maxTokens: 250,
      input: ["text"],
      reasoning: true,
      thinkingLevelMap,
    },
  ]);
});

test("adds /v1 to the URL if that is where the models are", async () => {
  rmSync(file);
  const typed = url.replace("/v1", "/");
  await rho("add", ["a new provider", typed, ENTER, ["big"], false, "Save"]);
  expect(saved().providers.local.baseUrl).toBe(baseUrl);
});

test("changes a model's settings before saving", async () => {
  rmSync(file);
  const { asked, said, left } = await rho("add", [
    "a new provider",
    url,
    ENTER,
    ["big"],
    false,
    // The first change: its context window, output, images and thinking.
    "big",
    "4096",
    "5000",
    ENTER,
    false,
    true,
    // The second keeps what the first one set.
    "big",
    ENTER,
    "2000",
    ENTER,
    ENTER,
    "big",
    "8192",
    ENTER,
    ENTER,
    ENTER,
    "Save",
  ]);
  expect(left).toEqual([]);
  expect(asked[7]).toEqual({
    message: "Maximum output tokens",
    initial: "1,024",
  });
  expect(said).toContain("more than the context window of 4,096");
  expect(saved().providers.local.models).toEqual([
    {
      id: "big",
      contextWindow: 8192,
      maxTokens: 2000,
      input: ["text"],
      reasoning: true,
      thinkingLevelMap,
    },
  ]);
});

test("a second run adds to the same provider, and can change the start", async () => {
  rmSync(file);
  await rho("add", ["a new provider", url, ENTER, ["big"], false, "Save"]);
  const second = await rho("add", [
    "local",
    ["small"],
    false,
    "small (local)",
    "Save",
  ]);
  expect(second.asked[0]?.choices).toEqual([
    `local           localhost:${server.port}`,
    "a new provider",
    "OpenAI's API    needs an API key",
  ]);
  expect(second.busy).toEqual(["Asking local for its models"]);
  expect(second.messages).not.toContain("Server URL");
  expect(second.messages).not.toContain("Name for this provider");
  // Only what isn't in the file is offered.
  expect(second.asked[1]?.choices).toEqual([
    "small    context 8,192",
    "unknown",
  ]);
  expect(second.asked[3]).toMatchObject({
    choices: ["big (local)", "small (local)"],
    initial: "big (local)",
  });
  expect(second.out).toContain("Pi starts with small (local)");
  expect(ids("local")).toEqual(["small", "big"]);

  // Picking nothing still offers to change the starting model.
  const third = await rho("add", ["local", [], "big (local)"]);
  expect(third).toMatchObject({ error: undefined, left: [] });
  expect(ids("local")).toEqual(["big", "small"]);

  offered.pop();
  const before = text();
  // Typing the URL again finds the same provider.
  const fourth = await rho("add", ["a new provider", `${url}/`, ENTER]);
  expect(fourth.messages).not.toContain("Name for this provider");
  expect(fourth.said).toContain("in the file already");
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
  const { said, error, left } = await rho("add", [
    "down",
    "up",
    ["big"],
    false,
    ENTER,
    "Save",
  ]);
  expect({ error, left }).toEqual({ error: undefined, left: [] });
  expect(said).toContain(`Can't reach http://localhost:${down.port}`);
  expect(ids("up")).toEqual(["small", "big"]);
  expect(ids("down")).toEqual(["small"]);
});

test("suggests another name when the host's name is taken", async () => {
  const { asked } = await rho("add", ["a new provider", url]);
  expect(asked[2]?.initial).toBe("local-2");
});

test("keeps an edit made while the questions were open", async () => {
  // rho has read the file by the time it asks the server.
  onRequest = () => save({ local: provider("models.example", "m", "by-hand") });
  const { asked, error } = await rho("add", [
    "a new provider",
    url,
    "mine",
    ["big"],
    false,
    ENTER,
    "Save",
  ]);
  expect(error).toBeUndefined();
  expect(JSON.stringify(asked)).not.toContain("by-hand");
  expect(ids("local")).toEqual(["m", "by-hand"]);
  expect(ids("mine")).toEqual(["big"]);
});

test("saves nothing if cancelled at any question, or without a terminal", async () => {
  const before = text();
  const answers: Answer[] = [
    "a new provider",
    url,
    "mine",
    ["big", "unknown"],
    ["big"],
    "4096",
    "big (mine)",
    "big",
    ENTER,
    ENTER,
    ENTER,
    ENTER,
  ];
  for (let i = 0; i <= answers.length; i++) {
    const { error, left } = await rho("add", answers.slice(0, i));
    expect(left).toEqual([]);
    expect(error).toContain("nothing was added");
    expect(text()).toBe(before);
  }
  expect((await rho("add")).error).toContain("needs a terminal");
  expect((await rho("add", [...answers, "Save"])).error).toBeUndefined();
  expect(ids("mine")).toEqual(["big", "unknown"]);
});

test("options save the same file as the questions do", async () => {
  rmSync(file);
  await rho("add", [
    "a new provider",
    url,
    "mine",
    ["big", "small"],
    ["big", "small"],
    ENTER,
    "Save",
  ]);
  const asked = text();
  rmSync(file);
  const { out, error, busy, warned } = await rho(
    `add big small --url ${url} --name mine --thinking`,
  );
  expect({ error, warned }).toEqual({ error: undefined, warned: "" });
  expect(out).toContain(
    "Added big (mine)\nAdded small (mine)\nPi starts with big (mine)",
  );
  expect(busy).toEqual(["Asking the server for its models"]);
  expect(text()).toBe(asked);
});

test("options replace what the server reports", async () => {
  save({ local: { baseUrl, models: [{ id: "old", custom: 1 }] } });
  const sizes = "--context-window 4,096 --max-tokens 100";
  await rho(`add big --provider local ${sizes} --no-images`);
  await rho(`add unknown --provider local ${sizes} --images --start`);
  expect(saved().providers.local.models).toEqual([
    {
      id: "unknown",
      contextWindow: 4096,
      maxTokens: 100,
      input: ["text", "image"],
    },
    { id: "old", custom: 1 },
    { id: "big", contextWindow: 4096, maxTokens: 100, input: ["text"] },
  ]);
});

test("options find the provider and the URL that work", async () => {
  // Without a name, rho uses the one that it would suggest.
  await rho(`add big --url ${url.replace("/v1", "/")}`);
  expect(saved().providers["local-2"].baseUrl).toBe(baseUrl);
  await rho(`add small --url ${url.replace("/v1", "")}`);
  expect(ids("local-2")).toEqual(["big", "small"]);
  const other = await rho(
    `add unknown --url ${url} --name x --context-window 9`,
  );
  expect(other.error).toContain('as provider "local-2"');
});

test("--start moves a model that is in the file, without its server", async () => {
  save({ a: provider("a.invalid", "m1"), b: provider("b.invalid", "m2") });
  const { out, error, busy } = await rho("add m2 --provider b --start");
  expect({ error, busy }).toEqual({ error: undefined, busy: [] });
  expect(out).toContain("Pi starts with m2 (b)");
  expect(Object.keys(saved().providers)).toEqual(["b", "a"]);
  expect((await rho("add m2 --provider b --start")).out).toBe(
    "Nothing changed.",
  );
});

test("adds from a server that is down only with a context window", async () => {
  server.close();
  const before = text();
  const refused = await rho(`add new --url ${url}`);
  expect(refused.error).toContain("Can't reach");
  expect(refused.error).toContain("--context-window");
  expect(text()).toBe(before);

  const { warned, error } = await rho(
    `add new --url ${url} --context-window 8192`,
  );
  expect(error).toBeUndefined();
  expect(warned).toContain("didn't check the server");
  expect(saved().providers["local-2"]).toMatchObject({
    baseUrl,
    models: [
      { id: "new", contextWindow: 8192, maxTokens: 2048, input: ["text"] },
    ],
  });
});

test.each([
  ["add big", "--provider for one in the file (local, up)"],
  ["add --provider up", "Say which models"],
  ["add big --provider nope", "Use one of: local, up"],
  ["add big --provider up --url https://x.example", "not both"],
  ["add big --provider up --name x", "needs --url"],
  ["add nope --provider up", "It has: big, small, unknown"],
  ["add unknown --provider up", "doesn't report the context window"],
  ["add big big --provider up", "listed twice"],
  ["add big small --provider up --start", "only one ID"],
  ["add have --provider up", "already has have (up)"],
  ["add have big --provider up", "already has have (up)"],
  ["add have --provider up --start --thinking", "doesn't change its settings"],
  ["add big --provider up --context-window 1k", "whole number"],
  ["add big --provider up --max-tokens 0", "whole number"],
  ["add small --provider up --max-tokens 9000", "more than the context window"],
  ["add big --url ftp://x", "http:// or https://"],
  ["add big --url URL --name local", "with another URL"],
  ["add big --url URL --name Bad", "can't be a provider name"],
  ["add a\u001bb --provider up", "can't be a model ID"],
])("refuses options that don't fit: %s", async (command, message) => {
  const up = { baseUrl, models: [{ id: "have" }] };
  // With URL, the server must not be in the file.
  const isNew = command.includes("URL");
  save({
    local: provider("models.example", "m"),
    ...(!isNew && { up }),
  });
  const before = text();
  const { error } = await rho(command.replace("URL", url));
  expect(error).toContain(message);
  expect(text()).toBe(before);
});

test("explains a server without models", async () => {
  offered = [];
  const { said, error } = await rho("add", ["a new provider", url]);
  expect(said).toContain("offers no models");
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
    here: {
      baseUrl: otherUrl,
      models: [
        { id: "gone", contextWindow: 9, maxTokens: 3, reasoning: true },
        { id: "small", input: ["text", "image"] },
      ],
    },
    down: { baseUrl, models: [{ id: "m" }] },
  });
  const { out, busy } = await rho("list");
  const inJson = await rho("list --json");
  const json = JSON.parse(inJson.out);
  expect(busy).toHaveLength(1);
  expect(inJson.busy).toEqual([]);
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
      host: `localhost:${other.port}`,
      models: [
        {
          ...{ id: "gone", start: true, added: true, offered: false },
          ...{ contextWindow: 9, maxTokens: 3, images: false, thinking: true },
        },
        {
          ...{ id: "small", start: false, added: true, offered: true },
          ...{ images: true, thinking: false },
        },
        {
          ...{ id: "big", start: false, added: false, offered: true },
          ...{ contextWindow: 1_048_576, images: true },
        },
        {
          ...{ id: "unknown", start: false, added: false, offered: true },
          images: false,
        },
      ],
    },
    {
      provider: "down",
      baseUrl,
      host: `localhost:${server.port}`,
      error: expect.stringContaining("Can't reach"),
      models: [
        {
          ...{ id: "m", start: false, added: true, offered: null },
          ...{ images: false, thinking: false },
        },
      ],
    },
  ]);
});

test("lists models without asking their servers", async () => {
  save({ local: { baseUrl, models: [{ id: "small" }] } });
  let requests = 0;
  onRequest = () => requests++;
  const [found] = JSON.parse((await rho("list --json --no-check")).out);
  expect(found.models).toMatchObject([{ id: "small", offered: null }]);
  expect(found.error).toBeUndefined();
  expect(requests).toBe(0);
});

test("probes a server without saving it", async () => {
  const before = text();
  const { out } = await rho(`probe http://localhost:${server.port} --json`);
  expect(JSON.parse(out)).toEqual({
    baseUrl,
    provider: null,
    suggestedName: "local-2",
    models: [
      {
        ...{ id: "big", added: false, images: true },
        ...{ contextWindow: 1_048_576, maxTokens: 32_000 },
      },
      {
        ...{ id: "small", added: false, images: false },
        ...{ contextWindow: 8192, maxTokens: 2048 },
      },
      {
        ...{ id: "unknown", added: false, images: false },
        ...{ contextWindow: null, maxTokens: null },
      },
    ],
  });
  expect(text()).toBe(before);
  expect((await rho(`probe ${url}`)).out).toContain("  big      context");

  save({ mine: { baseUrl, models: [{ id: "small" }] } });
  const known = JSON.parse((await rho(`probe ${url} --json`)).out);
  expect(known).toMatchObject({ provider: "mine", suggestedName: "mine" });
  expect(known.models[1]).toMatchObject({ id: "small", added: true });

  server.close();
  expect((await rho(`probe ${url} --json`)).error).toContain("Can't reach");
});

const described = (change: object = {}, model: object = {}) =>
  JSON.stringify({
    provider: "new",
    baseUrl: "http://localhost:9/v1",
    models: [
      {
        ...{ id: "a/b", contextWindow: 100, maxTokens: 10 },
        ...{ images: true, thinking: true, ...model },
      },
    ],
    start: { provider: "new", id: "a/b" },
    ...change,
  });

test("adds models from JSON, with all their settings", async () => {
  const { out, error } = await rho("add --json-input", undefined, described());
  expect(error).toBeUndefined();
  expect(out).toContain("Pi starts with a/b (new)");
  expect(saved().providers.new).toMatchObject({
    baseUrl: "http://host.docker.internal:9/v1",
    models: [{ id: "a/b", contextWindow: 100, input: ["text", "image"] }],
  });
  const again = await rho("add --json-input", undefined, described());
  expect(again.error).toContain("already has a/b");
});

test.each([
  ["{", "valid JSON"],
  ["[]", "an object"],
  [described({ apiKey: "x" }), 'unknown field, "apiKey"'],
  [described({ provider: "No" }), "can't be a provider name"],
  [described({ provider: "local" }), "with another URL"],
  [described({ provider: "x", baseUrl: "file:///x" }), "full URL"],
  [described({ baseUrl: "https://u:p@x/v1" }), "credentials"],
  [described({ baseUrl: "https://models.example/v1" }), 'provider "local"'],
  [described({ models: [] }), "a list of models"],
  [described({ start: "a/b" }), "start needs"],
  [described({}, { id: "a\u001b[2J" }), "can't be a model ID"],
  [described({}, { baseUrl: "https://x" }), 'unknown field, "baseUrl"'],
  [described({}, { maxTokens: 101 }), "more maxTokens"],
  [described({}, { contextWindow: "100" }), "whole numbers"],
  [described({}, { thinking: "yes" }), "true or false"],
])("refuses bad JSON: %s", async (input, message) => {
  const before = text();
  const { error } = await rho("add --json-input", undefined, input);
  expect(error).toContain(message);
  expect(text()).toBe(before);
});

test("JSON input takes no other options", async () => {
  for (const other of ["x", "--start"]) {
    const { error } = await rho(`add ${other} --json-input`, undefined, "{}");
    expect(error).toContain("leave out");
  }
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
  await rho("remove m2", [false]);
  await rho("remove m2", []);
  expect(text()).toBe(before);
  expect((await rho("remove m2")).error).toContain("--yes");
  expect((await rho("remove nope -y")).error).toContain("rho model list");
  expect(text()).toBe(before);

  const { messages, out } = await rho("remove m2", [true]);
  expect(messages).toEqual(["Remove m2 (a)?"]);
  expect(out).toBe("Removed m2 (a)");
  await rho("remove a/m3 --yes");
  expect(ids("a")).toEqual(["org/m1"]);
});

test("removes a model from a list", async () => {
  save({
    a: provider("a.example", "m1", "m2"),
    b: provider("b.example", "m3"),
  });
  const { asked } = await rho("remove", ["m2 (a)", true]);
  expect(asked[0]?.choices).toEqual(["m1 (a)", "m2 (a)", "m3 (b)"]);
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
  const { asked } = await rho("remove same", ["same (b)", true]);
  expect(asked[0]?.choices).toEqual(["same (a)", "same (b)"]);
  expect(ids("a")).toEqual(["same", "m1"]);
  expect(ids("b")).toEqual(["m2"]);
});

test("says what else changes when a model goes", async () => {
  save({ a: provider("a.example", "m1"), b: provider("b.example", "m2") });
  const first = await rho("remove m1", [true]);
  expect(first.messages[0]).toContain(
    "the provider and its settings will go too",
  );
  expect(first.messages[0]).toContain("Pi will start with m2 (b) instead");
  expect(first.out).toContain("can still reach a.example:443");
  expect(first.out).toContain("rho sandbox reset");
  expect(Object.keys(saved().providers)).toEqual(["b"]);

  const last = await rho("remove m2", [true]);
  expect(last.messages[0]).toContain("No models will be left");
  expect(saved().providers).toEqual({});
});

test("says nothing about an address that another provider uses", async () => {
  save({ a: provider("a.example", "m1"), b: provider("a.example", "m2") });
  expect((await rho("remove m1 -y")).out).toBe("Removed m1 (a)");
});

/** Makes a folder a project with a sandbox. Resolves to the sandbox's name. */
async function addProject(name: string, models?: string[]) {
  const cwd = join(home, name);
  mkdirSync(cwd);
  const project = await init({
    ...{ cwd, home, sandboxes: fake.sandboxes },
    ...{ confirm: async () => false, notify: () => {} },
  });
  await saveProject({ ...project, models });
  return fake.existing.at(-1)?.name ?? "";
}
/** Records which sandboxes are blocked, and whether the file was saved then. */
function watchBlocks() {
  const blocks: string[] = [];
  const before = text();
  fake.sandboxes.blockNetwork = async (name, host) => {
    expect(text()).toBe(before);
    blocks.push(`${name} ${host}`);
  };
  return blocks;
}
const KEYED = "add new --name office --key --context-window 8192";

test("adds a model that needs a key, after blocking its server", async () => {
  const plain = await addProject("plain");
  await addProject("listed", ["office/new"]);
  fake.existing.push({ name: "rho-wizard", mounts: ["/d"], running: true });
  fake.existing.push({ name: "mine", mounts: ["/m"], running: true });
  const blocks = watchBlocks();
  locked = true;
  const { out, error } = await rho(`${KEYED} --url ${url} --thinking`);
  expect(error).toBeUndefined();
  const host = `localhost:${server.port}`;
  expect(blocks).toEqual([`${plain} ${host}`, `rho-wizard ${host}`]);
  expect(saved().providers.office).toMatchObject({
    ...{ baseUrl, apiKey: "sbx-office", api: "openai-completions" },
    models: [{ id: "new", contextWindow: 8192, reasoning: true }],
  });
  expect(out).toContain("Pi starts with m (local)");
  expect(out).toContain(
    "sbx secret set-custom --host localhost --placeholder sbx-office",
  );
  // The test server has no certificate.
  expect(out).toContain("secret.allowPlaintextHTTP");
  expect(out).toContain(
    "These models need an API key, and office gets your prompts and code.",
  );
  expect(out).toContain("rho profile create <name> --models office/new");
});

test("names the command for a profile that is there already", async () => {
  locked = true;
  write(
    home,
    ".config/rho/library/profiles/mine.json",
    JSON.stringify({ schemaVersion: 1, name: "mine" }),
  );
  const { out } = await rho(`${KEYED} --url ${url}`);
  expect(out).toContain("rho profile edit <name> --models office/new");
  expect(out).toContain("rho init --profile <name> --update");
});

test("finds /v1 for a server that refuses every address", async () => {
  locked = true;
  await rho(`${KEYED} --url ${url.replace("/v1", "")}`);
  expect(saved().providers.office.baseUrl).toBe(baseUrl);
});

test("saves nothing if a sandbox can't be blocked", async () => {
  await addProject("plain");
  fake.sandboxes.blockNetwork = async () => {
    throw new UserError("can still reach it");
  };
  locked = true;
  const before = text();
  expect((await rho(`${KEYED} --url ${url}`)).error).toBe("can still reach it");
  expect(text()).toBe(before);
});

test("a provider with a key passes it on to more models", async () => {
  locked = true;
  await rho(`${KEYED} --url ${url}`);
  const { error } = await rho(
    "add more --provider office --context-window 100",
  );
  expect(error).toBeUndefined();
  expect(ids("office")).toEqual(["new", "more"]);
  // A server can list its models without a key, and then rho uses the list.
  locked = false;
  await rho("add big --provider office --key");
  expect(saved().providers.office.models[2].contextWindow).toBe(1_048_576);
});

test("warns about another provider with the same address", async () => {
  save({ open: { baseUrl: `${baseUrl}/x`, models: [{ id: "o" }] } });
  locked = true;
  const { warned, out } = await rho(`${KEYED} --url ${url}`);
  expect(warned).toContain("open has the same address");
  expect(out).not.toContain("Pi starts with");
});

test.each([
  [`${KEYED} --url URL --start`, "--start is for projects"],
  ["add new --url URL --context-window 9", '"rho model add" with --key'],
  ["add new --url URL --key", "Give it with --context-window"],
  ["add new --key --context-window 9", "needs --url"],
  [`${KEYED} --url http://office.example/v1`, "https:// address"],
  ["add m2 --provider local --key", "in the file without an API key"],
  ["add p --provider paid --start", "in projects that list it"],
])("refuses a key that doesn't fit: %s", async (command, message) => {
  save({
    local: provider("models.example", "m"),
    paid: { ...provider("paid.example", "p"), apiKey: "sbx-paid" },
  });
  locked = true;
  const before = text();
  const { error } = await rho(command.replace("URL", url));
  expect(error).toContain(message);
  expect(text()).toBe(before);
});

test("the questions save the same file as --key", async () => {
  locked = true;
  await rho(`${KEYED} --url ${url} --thinking`);
  const withOptions = saved().providers;
  save({ local: provider("models.example", "m") });
  const { error, left, messages, asked } = await rho("add", [
    "a new provider",
    url,
    ENTER,
    "office",
    "new",
    true,
    "8192",
    "Save",
  ]);
  expect({ error, left }).toEqual({ error: undefined, left: [] });
  expect(messages[2]).toContain("Does it need one?");
  expect(messages.join()).not.toContain("start with");
  expect(asked[4]?.message).toContain("ID of the model");
  expect(saved().providers.office).toEqual(withOptions.office);

  // The next time, rho knows that it needs a key.
  const again = await rho("add", ["office", "new", "more", false, "9", "Save"]);
  expect(again.said).toContain("already has new");
  expect(ids("office")).toEqual(["new", "more"]);
});

test("asks where the model is again if a server needs no key", async () => {
  locked = true;
  const before = text();
  const { messages } = await rho("add", ["a new provider", url, false]);
  expect(messages.at(-1)).toBe("Where is the model?");
  expect(text()).toBe(before);
});

const OPENAI = "add --url https://api.openai.com/v1";

test("sets up OpenAI's API by asking only for the key", async () => {
  const plain = await addProject("plain");
  const blocks = watchBlocks();
  fake.calls.length = 0;
  const { messages, error, out } = await rho("add", ["OpenAI's API"]);
  expect(error).toBeUndefined();
  expect(messages).toEqual(["Where is the model?"]);
  expect(blocks).toEqual([`${plain} api.openai.com:443`]);
  expect(fake.calls).toEqual(["secret set openai"]);
  const { models, ...rest } = saved().providers["openai-api"];
  expect(rest).toEqual({
    baseUrl: "https://api.openai.com/v1",
    api: "openai-responses",
    apiKey: "sbx-openai-api",
  });
  expect(models).toHaveLength(OPENAI_MODELS.length);
  const [known] = OPENAI_MODELS.filter(({ thinking }) => thinking).slice(1);
  expect(models).toContainEqual({
    ...{ id: known?.id, contextWindow: known?.contextWindow },
    ...{ maxTokens: known?.maxTokens, input: ["text", "image"] },
    ...{ reasoning: true, ...known?.settings },
  });
  expect(out).toContain(`Added ${OPENAI_MODELS.length} models (openai-api)`);
  expect(out).toContain("\n  rho profile create <name>\n");
  expect(out).toContain("They can spend your money, and OpenAI gets");

  // The next time, only the key can be missing.
  fake.sandboxes.blockNetwork = async () => {};
  const { asked } = await rho("add", ["openai-api"]);
  expect(asked[0]?.choices).not.toContain("OpenAI's API    needs an API key");
  expect(fake.calls).toEqual(["secret set openai", "secret set openai"]);
  fake.keys.push({ name: "openai", hosts: [] });
  const again = await rho("add", ["openai-api"]);
  expect(again.out).toContain("Nothing changed.");
  expect(again.out).toContain("rho key set openai-api");
  expect(fake.calls).toHaveLength(2);
});

test("adds OpenAI's models without a terminal", async () => {
  const [first, second] = OPENAI_MODELS;
  const one = await rho(`${OPENAI} --key`.replace("add", `add ${first?.id}`));
  expect(one.error).toBeUndefined();
  expect(one.out).toContain("\n  sbx secret set openai\n");
  expect(fake.calls).toEqual([]);
  expect(ids("openai-api")).toEqual([first?.id]);

  // Everything else, without --key, because rho knows that OpenAI needs one.
  await rho(OPENAI);
  expect(ids("openai-api")).toHaveLength(OPENAI_MODELS.length);
  expect(ids("openai-api")[1]).toBe(second?.id);

  const unknown = await rho(OPENAI.replace("add", "add gpt-new"));
  expect(unknown.error).toContain("give its --context-window");
  await rho(`${OPENAI} --context-window 5000`.replace("add", "add gpt-new"));
  expect(saved().providers["openai-api"].models.at(-1)).toEqual({
    ...{ id: "gpt-new", contextWindow: 5000, maxTokens: 1250 },
    input: ["text"],
  });
  expect((await rho(`${OPENAI} --thinking`)).error).toContain("by ID");
});

test("keeps the models if no key is entered", async () => {
  fake.sandboxes.runInTerminal = async () => false;
  const { warned } = await rho("add", ["OpenAI's API"]);
  expect(warned).toContain("rho key set openai-api");
  expect(ids("openai-api")).toHaveLength(OPENAI_MODELS.length);
});

test("removes a provider with all its models", async () => {
  save({
    local: provider("models.example", "m"),
    office: { ...provider("office.example", "x", "y"), apiKey: "sbx-office" },
  });
  const plan = JSON.parse(
    (await rho("remove --provider office --preview")).out,
  );
  expect(plan).toMatchObject({
    ...{ kind: "removeProvider", provider: "office", models: ["x", "y"] },
    ...{ start: { provider: "local", id: "m" }, modelsLeft: 1, profiles: [] },
    unusedHost: "office.example:443",
    removeKeyCommand: "sbx secret rm --placeholder sbx-office",
  });
  const { messages } = await rho("remove --provider local", [true]);
  expect(messages[0]).toContain("Every model that is left needs an API key");
  expect(messages[0]).toContain("Remove local, with m?");
  expect(Object.keys(saved().providers)).toEqual(["office"]);
  const wrong = await rho("remove --provider nope -y");
  expect(wrong.error).toContain('no provider "nope"');
  expect((await rho("remove x --provider office -y")).error).toContain("both");
});

test("says which profiles list a removed model", async () => {
  save({
    local: provider("models.example", "m"),
    office: { ...provider("office.example", "x", "y"), apiKey: "sbx-office" },
  });
  const profile = (name: string, models: string[]) =>
    write(
      home,
      `.config/rho/library/profiles/${name}.json`,
      JSON.stringify({ schemaVersion: 1, name, models }),
    );
  profile("coding", ["office/x", "office/y", "local/m"]);
  profile("paid", ["office/x"]);
  profile("plain", ["local/m"]);
  const preview = async (command: string) =>
    JSON.parse((await rho(`${command} --preview`)).out).profiles;
  const local = { provider: "local", id: "m" };
  expect(await preview("remove --provider office")).toEqual([
    { name: "coding", lists: 2, start: local },
    { name: "paid", lists: 1, start: null },
  ]);
  expect(await preview("remove office/x")).toEqual([
    { name: "coding", lists: 1, start: { provider: "office", id: "y" } },
    { name: "paid", lists: 1, start: null },
  ]);
  const { messages } = await rho("remove --provider office", [false]);
  expect(messages[0]).toContain(
    'Profile "coding" lists 2 of these 2 models. Projects with its list will start with m (local).',
  );
  expect(messages[0]).toContain("will have no model left");
  expect((await rho("remove office/x", [false])).messages[0]).toContain(
    'Profile "paid" lists it.',
  );
});

test("adds a server with a key from JSON", async () => {
  const plain = await addProject("plain");
  const blocks = watchBlocks();
  const change = { needsKey: true, start: undefined };
  const { error } = await rho("add --json-input", undefined, described(change));
  expect(error).toBeUndefined();
  expect(blocks).toEqual([`${plain} localhost:9`]);
  expect(saved().providers.new.apiKey).toBe("sbx-new");
  const wrong = await rho(
    "add --json-input",
    undefined,
    described({ needsKey: "yes" }),
  );
  expect(wrong.error).toContain("true or false");
  const start = await rho(
    "add --json-input",
    undefined,
    described({ needsKey: true, provider: "new2", baseUrl: "https://x/v1" }),
  );
  expect(start.error).toBeDefined();

  // Another model for the same provider. It keeps its key, without saying so.
  const sizes = { contextWindow: 1000, maxTokens: 100 };
  const blocksAgain = watchBlocks();
  const more = await rho(
    "add --json-input",
    undefined,
    described({
      models: [{ id: "later", ...sizes, images: false, thinking: false }],
      start: undefined,
    }),
  );
  expect(more.error).toBeUndefined();
  expect(blocksAgain).toEqual([`${plain} localhost:9`]);
  expect(saved().providers.new.apiKey).toBe("sbx-new");
  expect(ids("new")).toContain("later");
});

test("lists which providers need a key, without calling that an error", async () => {
  locked = true;
  save({ office: { baseUrl, apiKey: "sbx-office", models: [{ id: "x" }] } });
  const { out } = await rho("list");
  const command =
    "sbx secret set-custom --host localhost --placeholder sbx-office";
  expect(out.split("\n")).toEqual([
    `office  ${baseUrl}`,
    "  needs an API key, so a profile has to list its models",
    "  sbx has no key yet. To store it: rho key set office",
    "  x",
  ]);
  const [found] = JSON.parse((await rho("list --json")).out);
  expect(found).toMatchObject({
    ...{ needsKey: true, keyCommand: command, keyStored: false },
    keyNote: expect.stringContaining("secret.allowPlaintextHTTP"),
  });
  expect(found).not.toHaveProperty("error");
  expect(found.models[0]).toMatchObject({ start: false, offered: null });
});

test("says how to delete a key that nothing needs", async () => {
  save({
    office: {
      ...provider("office.example", "x", "y"),
      apiKey: "sbx-office",
    },
  });
  const first = await rho("remove x -y");
  expect(first.out).not.toContain("secret rm");
  const command = "sbx secret rm --placeholder sbx-office";
  const plan = JSON.parse((await rho("remove y --preview")).out);
  expect(plan.removeKeyCommand).toBe(command);
  expect((await rho("remove y -y")).out).toContain(command);
});

test("says so if only models with a key are left", async () => {
  save({
    local: provider("models.example", "m"),
    office: { ...provider("office.example", "x"), apiKey: "sbx-office" },
  });
  const { messages } = await rho("remove m", [false]);
  expect(messages[0]).toContain("Every model that is left needs an API key");
});
