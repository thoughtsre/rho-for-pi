import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { fakeSandboxes, startServer, tempHome } from "../core/test-helpers.ts";
import { type Answer, ENTER, fakeUi } from "./fake-prompts.ts";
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

/** Runs a command. Without any answers, there is no terminal. */
async function rho(command: string, answers?: Answer[], input?: string) {
  const fake = fakeUi(answers, input);
  const { ui, asked, said, printed, notified, busy, left } = fake;
  const program = createProgram("1.2.3", [], {} as Actions, {
    cwd: home,
    home,
    sandboxes: fakeSandboxes().sandboxes,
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
    "Server URL",
    "Name for this provider",
    "Which models do you want to add?",
    "Does big support thinking?",
    "Save these settings, or choose a model to change?",
  ]);
  expect(asked[1]?.initial).toBe("local");
  expect(asked[2]?.choices).toEqual([
    "big      context 1,048,576  images",
    "small    context 8,192",
    "unknown",
  ]);
  expect(asked[3]?.initial).toBe(false);
  expect(asked[4]?.initial).toBe("Save");
  expect(asked[4]?.choices).toEqual([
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
    "a new server",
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
  await rho("add", [typed, ENTER, ["big"], false, "Save"]);
  expect(saved().providers.local.baseUrl).toBe(baseUrl);
});

test("changes a model's settings before saving", async () => {
  rmSync(file);
  const { asked, said, left } = await rho("add", [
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
  expect(asked[6]).toEqual({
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
  await rho("add", [url, ENTER, ["big"], false, "Save"]);
  const second = await rho("add", [
    "local",
    ["small"],
    false,
    "small (local)",
    "Save",
  ]);
  expect(second.asked[0]?.choices).toEqual([
    `local         localhost:${server.port}`,
    "a new server",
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
  const fourth = await rho("add", ["a new server", `${url}/`, ENTER]);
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
  const { asked } = await rho("add", ["a new server", url]);
  expect(asked[2]?.initial).toBe("local-2");
});

test("keeps an edit made while the questions were open", async () => {
  // rho has read the file by the time it asks the server.
  onRequest = () => save({ local: provider("models.example", "m", "by-hand") });
  const { asked, error } = await rho("add", [
    "a new server",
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
    "a new server",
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
  const { said, error } = await rho("add", ["a new server", url]);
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
