import { UserError } from "../core/errors.ts";
import {
  fetchModels,
  findServer,
  HOST_MACHINE,
  parseServerUrl,
  type ServerModel,
} from "../core/model-server.ts";
import {
  type ModelRef,
  type NewModel,
  type NewModels,
  type Provider,
  sameUrl,
} from "../core/models.ts";
import { assertGroupName } from "../core/resources.ts";
import { answered } from "./add-questions.ts";
import { chooseModel, rows } from "./choose.ts";
import { type Prompts, problemOf } from "./prompts.ts";
import type { Ui } from "./ui.ts";

const MAX_OUTPUT = 32_000;

/**
 * Ask for a server, which of its models to add, and which model Pi starts with.
 * `providers` are the ones in models.json.
 */
export async function askModels(
  providers: Provider[],
  prompts: Prompts,
  busy: Ui["busy"],
): Promise<NewModels> {
  const { baseUrl, offered, existing } = await askServer(
    providers,
    prompts,
    busy,
  );
  const provider =
    existing?.name ?? (await askName(baseUrl, providers, prompts));
  const current = providers.flatMap(({ name, models }) =>
    models.map((id): ModelRef => ({ provider: name, id })),
  );

  const available = offered.filter(({ id }) => !existing?.models.includes(id));
  if (available.length === 0) {
    prompts.say("Every model that the server offers is in the file already.");
    const start = await askStart(current, prompts);
    return { provider, baseUrl, models: [], start };
  }
  // With several models in the file, the user may only want to change the start.
  const optional = current.length > 1;
  const chosen = answered(
    await prompts.selectMany({
      message: `Which models do you want to add?${optional ? " Press Enter for none." : ""}`,
      choices: rows(available, describeOffer),
      optional,
    }),
  );
  const models = chosen.length > 0 ? await askSettings(chosen, prompts) : [];
  const added = models.map(({ id }): ModelRef => ({ provider, id }));
  const start = await askStart([...current, ...added], prompts);
  if (models.length > 0) await review(models, prompts);
  return { provider, baseUrl, models, start };
}

interface Server {
  baseUrl: string;
  offered: ServerModel[];
  /** The provider in the file with this URL. */
  existing: Provider | undefined;
}

/** Ask for a provider in the file or a new server, until one answers. */
async function askServer(
  providers: Provider[],
  prompts: Prompts,
  busy: Ui["busy"],
): Promise<Server> {
  while (providers.length > 0) {
    // Null stands for a new server.
    const existing = answered(
      await prompts.select({
        message: "Where is the model?",
        choices: rows([...providers, null], (provider) =>
          provider ? [provider.name, provider.host] : ["a new server", ""],
        ),
      }),
    );
    if (!existing) break;
    const { baseUrl } = existing;
    try {
      const offered = await busy(`Asking ${existing.name} for its models`, () =>
        fetchModels(baseUrl),
      );
      return { baseUrl, offered, existing };
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      prompts.say(error.message);
    }
  }
  return askNewServer(providers, prompts);
}

/** Ask for a URL until a server with models answers there. */
async function askNewServer(
  providers: Provider[],
  prompts: Prompts,
): Promise<Server> {
  let server: Server | undefined;
  const text = answered(
    await prompts.text({
      message: "Server URL",
      example: "https://host/v1",
      validate: (text) =>
        problemOf(async () => {
          server = await findNewServer(text, providers);
        }),
    }),
  );
  // Set by now, because the question ends only with a URL that works.
  const found = answered(server);
  if (found.baseUrl !== text) prompts.say(`Using ${found.baseUrl}`);
  return found;
}

async function findNewServer(
  text: string,
  providers: Provider[],
): Promise<Server> {
  const { baseUrl, models } = await findServer(parseServerUrl(text));
  const existing = providers.find((item) => sameUrl(item.baseUrl, baseUrl));
  if (models.length === 0 && !existing) {
    throw new UserError(`The server at ${baseUrl} offers no models.`);
  }
  return { baseUrl, offered: models, existing };
}

async function askName(
  baseUrl: string,
  providers: Provider[],
  prompts: Prompts,
): Promise<string> {
  const taken = providers.map(({ name }) => name);
  return answered(
    await prompts.text({
      message: "Name for this provider",
      initial: suggestName(baseUrl, taken),
      validate: (name) =>
        taken.includes(name)
          ? `"${name}" is in the file already, with another URL.`
          : problemOf(() => assertGroupName("provider", name)),
    }),
  );
}

/** The first part of the host, or `local` for this machine or an IP address. */
export function suggestName(baseUrl: string, taken: string[]): string {
  const { hostname } = new URL(baseUrl);
  const isAddress = /^[\d.]+$|^\[/.test(hostname);
  const label = hostname.split(".")[0] ?? "";
  const name =
    hostname !== HOST_MACHINE && !isAddress && /^[a-z][a-z0-9-]*$/.test(label)
      ? label
      : "local";
  let unique = name;
  for (let i = 2; taken.includes(unique); i++) unique = `${name}-${i}`;
  return unique;
}

/** Ask for what the server can't say, and suggest the rest. */
async function askSettings(
  chosen: ServerModel[],
  prompts: Prompts,
): Promise<NewModel[]> {
  const thinking = await askThinking(chosen, prompts);
  const models: NewModel[] = [];
  for (const model of chosen) {
    const contextWindow =
      model.contextWindow ??
      (await askTokens(`Context window of ${model.id}, in tokens`, prompts));
    models.push({
      id: model.id,
      contextWindow,
      maxTokens: suggestOutput(contextWindow),
      images: model.images,
      thinking: thinking.includes(model),
    });
  }
  return models;
}

/** Ask which of the chosen models support thinking. */
async function askThinking(
  chosen: ServerModel[],
  prompts: Prompts,
): Promise<ServerModel[]> {
  const [first, ...rest] = chosen;
  if (first && rest.length === 0) {
    const question = `Does ${first.id} support thinking?`;
    return answered(await prompts.confirm(question)) ? [first] : [];
  }
  return answered(
    await prompts.selectMany({
      message: "Which of them support thinking? Press Enter for none.",
      choices: rows(chosen, ({ id }) => [id]),
      optional: true,
    }),
  );
}

/** Ask which model Pi starts with, unless there is no choice. */
async function askStart(
  models: ModelRef[],
  prompts: Prompts,
): Promise<ModelRef | undefined> {
  if (models.length < 2) return undefined;
  // The first is the one that Pi starts with now.
  return answered(
    await chooseModel("Which model should Pi start with?", models, prompts),
  );
}

/** Show the settings, and let the user change them until they choose Save. */
async function review(models: NewModel[], prompts: Prompts): Promise<void> {
  while (true) {
    const model = answered(
      await prompts.select({
        message: "Save these settings, or choose a model to change?",
        choices: [
          { value: null, label: "Save" },
          ...rows(models, describeSettings),
        ],
      }),
    );
    if (!model) return;
    await changeSettings(model, prompts);
  }
}

async function changeSettings(
  model: NewModel,
  prompts: Prompts,
): Promise<void> {
  const { contextWindow: before, maxTokens } = model;
  model.contextWindow = await askTokens(
    "Context window, in tokens",
    prompts,
    before,
  );
  // Keep a value that the user chose, if it still fits.
  const keep =
    maxTokens !== suggestOutput(before) && maxTokens <= model.contextWindow;
  model.maxTokens = await askTokens(
    "Maximum output tokens",
    prompts,
    keep ? maxTokens : suggestOutput(model.contextWindow),
    model.contextWindow,
  );
  model.images = answered(
    await prompts.confirm(`Does ${model.id} accept images?`, model.images),
  );
  model.thinking = answered(
    await prompts.confirm(`Does ${model.id} support thinking?`, model.thinking),
  );
}

async function askTokens(
  message: string,
  prompts: Prompts,
  current?: number,
  max = Number.MAX_SAFE_INTEGER,
): Promise<number> {
  const text = await prompts.text({
    message,
    example: "131072",
    initial: current === undefined ? undefined : count(current),
    validate(text) {
      const tokens = parseTokens(text);
      if (tokens > 0 && tokens <= max) return undefined;
      return tokens > max && max < Number.MAX_SAFE_INTEGER
        ? `That is more than the context window of ${count(max)}.`
        : "Type a whole number, such as 131072.";
    },
  });
  return parseTokens(answered(text));
}

/** Returns 0 if it isn't a whole number. */
export function parseTokens(text: string): number {
  const digits = text.replace(/[,_\s]/g, "");
  return /^\d+$/.test(digits) ? Number(digits) : 0;
}

export function suggestOutput(contextWindow: number): number {
  return Math.min(MAX_OUTPUT, Math.max(1, Math.floor(contextWindow / 4)));
}

function describeOffer({ id, contextWindow, images }: ServerModel): string[] {
  const context = contextWindow ? `context ${count(contextWindow)}` : "";
  return [id, context, images ? "images" : ""];
}

function describeSettings(model: NewModel): string[] {
  return [
    model.id,
    `context ${count(model.contextWindow)}`,
    `output ${count(model.maxTokens)}`,
    model.images ? "images" : "",
    model.thinking ? "thinking" : "",
  ];
}

function count(tokens: number): string {
  return tokens.toLocaleString("en-US");
}
