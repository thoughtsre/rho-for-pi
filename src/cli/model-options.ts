import type { Command } from "commander";
import { UserError } from "../core/errors.ts";
import {
  fetchModels,
  findServer,
  parseServerUrl,
  type ServerAccess,
  type ServerModel,
  UnreachableError,
} from "../core/model-server.ts";
import {
  type NewModel,
  type NewModels,
  type Provider,
  sameUrl,
} from "../core/models.ts";
import {
  assertModelId,
  suggestName,
  suggestOutput,
} from "../core/new-models.ts";
import { assertGroupName } from "../core/resources.ts";
import { parseTokens } from "./model-questions.ts";
import type { Ui } from "./ui.ts";

/** The options of `rho model add`, which replace its questions. */
export interface AddModelOptions {
  provider?: string;
  url?: string;
  name?: string;
  contextWindow?: string;
  maxTokens?: string;
  images?: boolean;
  thinking?: true;
  start?: true;
  jsonInput?: true;
}

export function addModelOptions(command: Command): Command {
  return command
    .option("--provider <name>", "the provider in the file that has the models")
    .option("--url <url>", "the server that has the models, if it is new")
    .option("--name <name>", "a name for the new server's provider")
    .option(
      "--context-window <tokens>",
      "needed if the server doesn't report it, or can't be reached",
    )
    .option("--max-tokens <tokens>", "the most that a model can output at once")
    .option("--images", "the models accept images")
    .option("--no-images", "the models don't accept images")
    .option("--thinking", "the models support thinking")
    .option("--start", "make Pi start with this model, new or in the file")
    .option(
      "--json-input",
      "read a provider and models with all their settings from stdin, and don't ask the server",
    );
}

/** Do what `askModels` does, with options for answers. */
export async function modelsFromOptions(
  providers: Provider[],
  ids: string[],
  options: AddModelOptions,
  ui: Pick<Ui, "busy" | "notify">,
  access: ServerAccess,
): Promise<NewModels> {
  assertIds(ids, options);
  const target = findTarget(providers, options);
  const known = ids.filter((id) => target.existing?.models.includes(id));
  if (target.existing && known.length > 0) {
    return startOnly(target.existing, known, ids, options);
  }
  const settings = parseSettings(options);
  const server = await askServer(target, providers, ui, access).catch(
    (error) => {
      if (!(error instanceof UnreachableError)) throw error;
      if (settings.contextWindow === undefined) {
        throw new UserError(
          `${error.message} To add models without checking the server, give their --context-window.`,
        );
      }
      ui.notify(
        `${error.message} So rho didn't check the server, its models or their settings.`,
      );
      return { ...target, offered: undefined };
    },
  );
  // With another path, the URL can turn out to be a provider in the file.
  const { baseUrl, existing, offered } = server;
  const again = ids.filter((id) => existing?.models.includes(id));
  if (existing && again.length > 0) {
    return startOnly(existing, again, ids, options);
  }
  const provider = existing?.name ?? newName(baseUrl, providers, options.name);
  if (existing && options.name && options.name !== provider) {
    throw new UserError(
      `${baseUrl} is in the file already, as provider "${provider}". Leave out --name.`,
    );
  }
  const models = ids.map((id) => toModel(id, offered, baseUrl, settings));
  const [id = ""] = ids;
  const start = options.start && { provider, id };
  return { provider, baseUrl, models, start };
}

function assertIds(ids: string[], options: AddModelOptions): void {
  if (ids.length === 0) {
    throw new UserError(
      'Say which models to add, by ID. "rho model list" shows what the servers in the file offer.',
    );
  }
  ids.forEach(assertModelId);
  const repeated = ids.find((id, i) => ids.indexOf(id) !== i);
  if (repeated) throw new UserError(`${repeated} is listed twice.`);
  if (options.start && ids.length > 1) {
    throw new UserError(
      "Pi starts with one model, so use --start with only one ID.",
    );
  }
}

interface Target {
  baseUrl: string;
  /** The provider in the file with this URL. */
  existing: Provider | undefined;
}

function findTarget(
  providers: Provider[],
  { provider: name, url, name: newName }: AddModelOptions,
): Target {
  if (name !== undefined && url !== undefined) {
    throw new UserError("Use either --provider or --url, not both.");
  }
  if (newName !== undefined && url === undefined) {
    throw new UserError("--name is for a new server, so it needs --url.");
  }
  if (url !== undefined) {
    const baseUrl = parseServerUrl(url);
    const existing = providers.find((item) => sameUrl(item.baseUrl, baseUrl));
    return { baseUrl: existing?.baseUrl ?? baseUrl, existing };
  }
  const names = providers.map(({ name }) => name).join(", ");
  if (name === undefined) {
    throw new UserError(
      `Say where the models are: --url for a new server${names && `, or --provider for one in the file (${names})`}.`,
    );
  }
  const existing = providers.find((item) => item.name === name);
  if (!existing) {
    throw new UserError(
      `There is no provider "${name}" in the file. ${names ? `Use one of: ${names}. Or give` : "Give"} a new server's address with --url.`,
    );
  }
  return { baseUrl: existing.baseUrl, existing };
}

async function askServer(
  { baseUrl, existing }: Target,
  providers: Provider[],
  { busy }: Pick<Ui, "busy">,
  access: ServerAccess,
): Promise<Target & { offered: ServerModel[] }> {
  if (existing) {
    const offered = await busy(`Asking ${existing.name} for its models`, () =>
      fetchModels(baseUrl, access),
    );
    return { baseUrl, existing, offered };
  }
  const found = await busy("Asking the server for its models", () =>
    findServer(baseUrl, access),
  );
  const same = providers.find((item) => sameUrl(item.baseUrl, found.baseUrl));
  return {
    baseUrl: same?.baseUrl ?? found.baseUrl,
    existing: same,
    offered: found.models,
  };
}

/** Handle IDs that are in the file already. They can only become the start. */
function startOnly(
  { name: provider, baseUrl }: Provider,
  known: string[],
  ids: string[],
  options: AddModelOptions,
): NewModels {
  const [id = ""] = known;
  if (!options.start || ids.length > 1) {
    throw new UserError(
      `The file already has ${known.join(", ")} (${provider}). To make Pi start with one of its models, give only that ID, with --start.`,
    );
  }
  const { contextWindow, maxTokens, images, thinking } = options;
  if ([contextWindow, maxTokens, images, thinking].some((v) => v !== undefined))
    throw new UserError(
      `${id} (${provider}) is in the file already, and rho doesn't change its settings. Remove it and add it again, or edit the file.`,
    );
  return { provider, baseUrl, models: [], start: { provider, id } };
}

function newName(
  baseUrl: string,
  providers: Provider[],
  name: string | undefined,
): string {
  const taken = providers.map((item) => item.name);
  if (name === undefined) return suggestName(baseUrl, taken);
  assertGroupName("provider", name);
  if (taken.includes(name)) {
    throw new UserError(
      `"${name}" is in the file already, with another URL. Give another --name.`,
    );
  }
  return name;
}

interface Settings {
  contextWindow: number | undefined;
  maxTokens: number | undefined;
  images: boolean | undefined;
  thinking: boolean;
}

function parseSettings(options: AddModelOptions): Settings {
  return {
    contextWindow: tokens("--context-window", options.contextWindow),
    maxTokens: tokens("--max-tokens", options.maxTokens),
    images: options.images,
    thinking: options.thinking ?? false,
  };
}

function tokens(option: string, text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  const count = parseTokens(text);
  if (Number.isSafeInteger(count) && count > 0) return count;
  throw new UserError(`${option} needs a whole number, such as 131072.`);
}

/** `offered` is undefined if the server couldn't be reached. */
function toModel(
  id: string,
  offered: ServerModel[] | undefined,
  baseUrl: string,
  settings: Settings,
): NewModel {
  const found = offered?.find((model) => model.id === id);
  if (offered && !found) {
    const ids = offered.slice(0, 20).map((model) => model.id);
    const more = offered.length > ids.length ? ", and more" : "";
    throw new UserError(
      `The server at ${baseUrl} doesn't offer "${id}". It has: ${ids.join(", ") || "no models"}${more}.`,
    );
  }
  const contextWindow = settings.contextWindow ?? found?.contextWindow;
  if (contextWindow === undefined) {
    throw new UserError(
      `The server doesn't report the context window of ${id}. Give it with --context-window.`,
    );
  }
  const { maxTokens = suggestOutput(contextWindow) } = settings;
  if (maxTokens > contextWindow) {
    throw new UserError(
      `--max-tokens is more than the context window of ${id}, which is ${contextWindow}.`,
    );
  }
  return {
    id,
    contextWindow,
    maxTokens,
    images: settings.images ?? found?.images ?? false,
    thinking: settings.thinking,
  };
}
