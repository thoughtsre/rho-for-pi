import { UserError } from "../core/errors.ts";
import { assertCanHaveKey, OPENAI_URL } from "../core/model-keys.ts";
import {
  fetchModels,
  findServer,
  NeedsKeyError,
  parseServerUrl,
  type ServerModel,
} from "../core/model-server.ts";
import {
  type ModelRef,
  modelRefs,
  type NewModel,
  type NewModels,
  type Provider,
  sameUrl,
} from "../core/models.ts";
import {
  assertModelId,
  knownModels,
  suggestName,
  suggestOutput,
} from "../core/new-models.ts";
import { assertGroupName } from "../core/resources.ts";
import { answered } from "./add-questions.ts";
import { chooseModel, rows } from "./choose.ts";
import { type Prompts, problemOf } from "./prompts.ts";
import type { Ui } from "./ui.ts";

/**
 * Ask for a server, which of its models to add, and which model Pi starts with.
 * `providers` are the ones in models.json.
 */
export async function askModels(
  providers: Provider[],
  prompts: Prompts,
  busy: Ui["busy"],
): Promise<NewModels> {
  const server = await askServer(providers, prompts, busy);
  const { baseUrl, offered, existing, needsKey } = server;
  const provider =
    existing?.name ??
    (baseUrl === OPENAI_URL
      ? suggestName(baseUrl, namesOf(providers))
      : await askName(baseUrl, providers, prompts));
  const known = needsKey ? knownModels(baseUrl, existing) : undefined;
  if (known) return { provider, baseUrl, needsKey, models: known };
  if (!offered) {
    const id = await askId(existing, prompts);
    const models = await askSettings([{ id, images: false }], prompts);
    await review(models, prompts);
    return { provider, baseUrl, needsKey, models };
  }

  // Only a model without a key can be the one that Pi starts with.
  const current = modelRefs(providers.filter((item) => !item.needsKey));
  const available = offered.filter(({ id }) => !existing?.models.includes(id));
  if (available.length === 0) {
    prompts.say("Every model that the server offers is in the file already.");
    const start = await askStart(current, prompts);
    return { provider, baseUrl, needsKey, models: [], start };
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
  const added = models
    .filter(() => !needsKey && !existing?.needsKey)
    .map(({ id }): ModelRef => ({ provider, id }));
  const start = await askStart([...current, ...added], prompts);
  if (models.length > 0) await review(models, prompts);
  return { provider, baseUrl, needsKey, models, start };
}

interface Server {
  baseUrl: string;
  /** Undefined if the server gives no list without an API key. */
  offered: ServerModel[] | undefined;
  /** Whether its provider has a placeholder for a key, or gets one. */
  needsKey: boolean;
  /** The provider in the file with this URL. */
  existing: Provider | undefined;
}

/** What the user can choose besides a provider in the file. */
type NewServer = "new" | "openai";

/** Ask for a provider in the file or a new server, until one answers. */
async function askServer(
  providers: Provider[],
  prompts: Prompts,
  busy: Ui["busy"],
): Promise<Server> {
  const hasOpenAi = providers.some((item) => sameUrl(item.baseUrl, OPENAI_URL));
  const others: NewServer[] = hasOpenAi ? ["new"] : ["new", "openai"];
  while (true) {
    const chosen = answered(
      await prompts.select<Provider | NewServer>({
        message: "Where is the model?",
        choices: rows([...providers, ...others], (item) => {
          if (item === "new") return ["a new server", ""];
          if (item === "openai") return ["OpenAI's API", "needs an API key"];
          return [item.name, item.host];
        }),
      }),
    );
    if (chosen === "openai") {
      return {
        baseUrl: OPENAI_URL,
        offered: undefined,
        existing: undefined,
        needsKey: true,
      };
    }
    if (chosen === "new") {
      const found = await askNewServer(providers, prompts);
      if (found) return found;
      continue;
    }
    const existing = chosen;
    const { baseUrl } = existing;
    const needsKey = existing.placeholder !== undefined;
    if (needsKey && knownModels(baseUrl)) {
      return { baseUrl, offered: undefined, existing, needsKey };
    }
    try {
      const offered = await busy(`Asking ${existing.name} for its models`, () =>
        fetchModels(baseUrl),
      );
      return { baseUrl, offered, existing, needsKey };
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      if (needsKey && error instanceof NeedsKeyError) {
        return { baseUrl, offered: undefined, existing, needsKey };
      }
      prompts.say(error.message);
    }
  }
}

/**
 * Ask for a URL until a server with models answers there, or one that wants an
 * API key. Resolves to undefined if the user says that it needs no key.
 */
async function askNewServer(
  providers: Provider[],
  prompts: Prompts,
): Promise<Server | undefined> {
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
  if (found.offered || found.existing) return found;
  // A VPN or a proxy can refuse a request too.
  const question = `${found.baseUrl} refused, as a server does that needs an API key. Does it need one?`;
  return answered(await prompts.confirm(question, true)) ? found : undefined;
}

async function findNewServer(
  text: string,
  providers: Provider[],
): Promise<Server> {
  const find = (baseUrl: string) =>
    providers.find((item) => sameUrl(item.baseUrl, baseUrl));
  try {
    const { baseUrl, models } = await findServer(parseServerUrl(text));
    const existing = find(baseUrl);
    if (models.length === 0 && !existing) {
      throw new UserError(`The server at ${baseUrl} offers no models.`);
    }
    const needsKey = existing?.placeholder !== undefined;
    return { baseUrl, offered: models, existing, needsKey };
  } catch (error) {
    if (!(error instanceof NeedsKeyError)) throw error;
    const { baseUrl } = error;
    const existing = find(baseUrl);
    if (existing && existing.placeholder === undefined) throw error;
    assertCanHaveKey(baseUrl);
    return { baseUrl, offered: undefined, existing, needsKey: true };
  }
}

/** Ask for a model, because the server doesn't say which ones it has. */
async function askId(
  existing: Provider | undefined,
  prompts: Prompts,
): Promise<string> {
  return answered(
    await prompts.text({
      message: "ID of the model, as the server's documentation has it",
      validate: (id) =>
        existing?.models.includes(id)
          ? `The file already has ${id}.`
          : problemOf(() => assertModelId(id)),
    }),
  );
}

function namesOf(providers: Provider[]): string[] {
  return providers.map(({ name }) => name);
}

async function askName(
  baseUrl: string,
  providers: Provider[],
  prompts: Prompts,
): Promise<string> {
  const taken = namesOf(providers);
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
