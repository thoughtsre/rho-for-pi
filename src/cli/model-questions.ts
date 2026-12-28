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
import {
  ask,
  listModels,
  number,
  pick,
  pickRange,
  splitWords,
  type Terminal,
} from "./choose.ts";
import { table } from "./ui.ts";

const MAX_OUTPUT = 32_000;

/**
 * Ask for a server, which of its models to add, and which model Pi starts with.
 * `providers` are the ones in models.json.
 */
export async function askModels(
  providers: Provider[],
  terminal: Terminal,
): Promise<NewModels> {
  const { output } = terminal;
  const { baseUrl, offered, existing } = await askServer(providers, terminal);
  const provider =
    existing?.name ?? (await askName(baseUrl, providers, terminal));
  const current = providers.flatMap(({ name, models }) =>
    models.map((id): ModelRef => ({ provider: name, id })),
  );

  const available = offered.filter(({ id }) => !existing?.models.includes(id));
  if (available.length === 0) {
    output.write(
      "Every model that the server offers is in the file already.\n",
    );
    const start = await askStart(current, terminal);
    return { provider, baseUrl, models: [], start };
  }
  output.write(lines(available.map(describeOffer)));
  // With several models in the file, the user may only want to change the start.
  const optional = current.length > 1;
  const chosen = await askSeveral(
    `Models to add, such as 1-3 5${optional ? ", or Enter for none" : ""}: `,
    available,
    available,
    optional,
    terminal,
  );
  const models =
    chosen.length > 0 ? await askSettings(available, chosen, terminal) : [];
  const added = models.map(({ id }): ModelRef => ({ provider, id }));
  const start = await askStart([...current, ...added], terminal);
  if (models.length > 0) await review(models, terminal);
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
  terminal: Terminal,
): Promise<Server> {
  const { output } = terminal;
  while (providers.length > 0) {
    output.write("Where is the model?\n");
    const rows = providers.map(({ name, host }) => [name, host]);
    output.write(lines([...rows, ["a new server", ""]]));
    // Null stands for a new server.
    const choices = [...providers, null];
    const existing = answered(
      await ask(terminal, `Server (1-${choices.length}): `, (text) =>
        pick(choices, text),
      ),
    );
    if (!existing) break;
    const { baseUrl } = existing;
    try {
      return { baseUrl, offered: await fetchModels(baseUrl), existing };
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      output.write(`${error.message}\n`);
    }
  }
  return askNewServer(providers, terminal);
}

/** Ask for a URL until a server with models answers there. */
async function askNewServer(
  providers: Provider[],
  terminal: Terminal,
): Promise<Server> {
  while (true) {
    const text = answered(
      await ask(
        terminal,
        "Server URL, such as https://host/v1: ",
        (line) => line || undefined,
      ),
    );
    try {
      const { baseUrl, models } = await findServer(parseServerUrl(text));
      const existing = providers.find((item) => sameUrl(item.baseUrl, baseUrl));
      if (models.length === 0 && !existing) {
        throw new UserError(`The server at ${baseUrl} offers no models.`);
      }
      if (baseUrl !== text) terminal.output.write(`Using ${baseUrl}\n`);
      return { baseUrl, offered: models, existing };
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      terminal.output.write(`${error.message}\n`);
    }
  }
}

async function askName(
  baseUrl: string,
  providers: Provider[],
  terminal: Terminal,
): Promise<string> {
  const taken = providers.map(({ name }) => name);
  const suggestion = suggestName(baseUrl, taken);
  return answered(
    await ask(terminal, `Provider name [${suggestion}]: `, (text) => {
      const name = text || suggestion;
      try {
        assertGroupName("provider", name);
        if (!taken.includes(name)) return name;
        terminal.output.write(
          `"${name}" is in the file already, with another URL.\n`,
        );
      } catch (error) {
        terminal.output.write(`${(error as Error).message}\n`);
      }
      return undefined;
    }),
  );
}

/** The first part of the host, or `local` for this machine or an IP address. */
function suggestName(baseUrl: string, taken: string[]): string {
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

/**
 * Ask for items by their numbers in a list, of which only `choices` count.
 * Enter means none, if that is allowed.
 */
async function askSeveral<T>(
  prompt: string,
  list: T[],
  choices: T[],
  optional: boolean,
  terminal: Terminal,
): Promise<T[]> {
  return answered(
    await ask(terminal, prompt, (text) => {
      const words = splitWords(text);
      if (words.length === 0) return optional ? [] : undefined;
      const picked = new Set<T>();
      for (const word of words) {
        const named = pickRange(list, word) ?? [];
        const found = named.filter((item) => choices.includes(item));
        if (found.length === 0) {
          terminal.output.write(`"${word}" isn't one of the choices.\n`);
          return undefined;
        }
        for (const item of found) picked.add(item);
      }
      return choices.filter((item) => picked.has(item));
    }),
  );
}

/** Ask for what the server can't say, and suggest the rest. */
async function askSettings(
  available: ServerModel[],
  chosen: ServerModel[],
  terminal: Terminal,
): Promise<NewModel[]> {
  const thinking = await askSeveral(
    "Which support thinking? Such as 1-3 5, or Enter for none: ",
    available,
    chosen,
    true,
    terminal,
  );
  const models: NewModel[] = [];
  for (const model of chosen) {
    const contextWindow =
      model.contextWindow ??
      (await askTokens(`Context window of ${model.id}, in tokens`, terminal));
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

/** Ask which model Pi starts with, unless there is no choice. */
async function askStart(
  models: ModelRef[],
  terminal: Terminal,
): Promise<ModelRef | undefined> {
  if (models.length < 2) return undefined;
  terminal.output.write("Which model should Pi start with?\n");
  listModels(models, terminal);
  return answered(
    await ask(terminal, `Model (1-${models.length}) [1]: `, (text) =>
      pick(models, text || "1"),
    ),
  );
}

/** Show the settings, and let the user change them until they press Enter. */
async function review(models: NewModel[], terminal: Terminal): Promise<void> {
  while (true) {
    terminal.output.write(lines(models.map(describeSettings)));
    const model = answered(
      await ask(
        terminal,
        "Press Enter to save, or type a number to change a model: ",
        (text) => (text ? pick(models, text) : null),
      ),
    );
    if (!model) return;
    await changeSettings(model, terminal);
  }
}

async function changeSettings(
  model: NewModel,
  terminal: Terminal,
): Promise<void> {
  const { contextWindow: before, maxTokens } = model;
  model.contextWindow = await askTokens("Context window", terminal, before);
  // Keep a value that the user chose, if it still fits.
  const keep =
    maxTokens !== suggestOutput(before) && maxTokens <= model.contextWindow;
  model.maxTokens = await askTokens(
    "Maximum output tokens",
    terminal,
    keep ? maxTokens : suggestOutput(model.contextWindow),
    model.contextWindow,
  );
  model.images = await askYesNo("Images?", model.images, terminal);
  model.thinking = await askYesNo("Thinking?", model.thinking, terminal);
}

async function askTokens(
  what: string,
  terminal: Terminal,
  current?: number,
  max = Number.MAX_SAFE_INTEGER,
): Promise<number> {
  const suggestion = current ? ` [${count(current)}]` : "";
  return answered(
    await ask(terminal, `${what}${suggestion}: `, (text) => {
      if (!text && current) return current;
      const digits = text.replace(/[,_\s]/g, "");
      const tokens = /^\d+$/.test(digits) ? Number(digits) : 0;
      if (tokens > 0 && tokens <= max) return tokens;
      terminal.output.write(
        tokens > max && max < Number.MAX_SAFE_INTEGER
          ? `That is more than the context window of ${count(max)}.\n`
          : "Type a whole number, such as 131072.\n",
      );
      return undefined;
    }),
  );
}

async function askYesNo(
  question: string,
  current: boolean,
  terminal: Terminal,
): Promise<boolean> {
  const prompt = `${question} [${current ? "Y/n" : "y/N"}] `;
  return answered(
    await ask(terminal, prompt, (text) => {
      if (!text) return current;
      if (/^y(es)?$/i.test(text)) return true;
      return /^no?$/i.test(text) ? false : undefined;
    }),
  );
}

function suggestOutput(contextWindow: number): number {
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

/** A numbered list with columns. */
function lines(rows: string[][]): string {
  return table(rows)
    .map((row, i) => `${number(i)}  ${row}\n`)
    .join("");
}

function count(tokens: number): string {
  return tokens.toLocaleString("en-US");
}
