import { UserError } from "./errors.ts";
import { isObject } from "./json.ts";
import {
  fetchModels,
  findServer,
  HOST_MACHINE,
  parseServerUrl,
  type ServerAccess,
} from "./model-server.ts";
import {
  type ModelRef,
  type NewModel,
  type NewModels,
  type Provider,
  sameUrl,
} from "./models.ts";
import { assertGroupName } from "./resources.ts";
import { stripControl } from "./sessions.ts";

const MAX_OUTPUT = 32_000;

/** What a server offers, with suggestions for what it can't say. */
export interface ProbedServer {
  /** The URL that worked, as models.json needs it. */
  baseUrl: string;
  /** The provider in models.json with this URL. Null if it is new. */
  provider: string | null;
  /** A name for the provider if it is new. */
  suggestedName: string;
  models: {
    id: string;
    /** Whether it is in models.json already. */
    added: boolean;
    /** Null if the server doesn't report it. */
    contextWindow: number | null;
    /** A suggestion. Null without a context window. */
    maxTokens: number | null;
    images: boolean;
  }[];
}

/** Ask a server that needn't be in models.json for its models. */
export async function probeServer(
  text: string,
  providers: Provider[],
  access: ServerAccess = {},
): Promise<ProbedServer> {
  const find = (url: string) =>
    providers.find((item) => sameUrl(item.baseUrl, url));
  const typed = parseServerUrl(text);
  const known = find(typed);
  const found = known
    ? {
        baseUrl: known.baseUrl,
        models: await fetchModels(known.baseUrl, access),
      }
    : await findServer(typed, access);
  const existing = known ?? find(found.baseUrl);
  const names = providers.map(({ name }) => name);
  const { baseUrl } = existing ?? found;
  return {
    baseUrl,
    provider: existing?.name ?? null,
    suggestedName: existing?.name ?? suggestName(baseUrl, names),
    models: found.models.map(({ id, contextWindow, images }) => ({
      id,
      added: existing?.models.includes(id) ?? false,
      contextWindow: contextWindow ?? null,
      maxTokens: contextWindow ? suggestOutput(contextWindow) : null,
      images,
    })),
  };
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

export function suggestOutput(contextWindow: number): number {
  return Math.min(MAX_OUTPUT, Math.max(1, Math.floor(contextWindow / 4)));
}

/** Refuse an ID that could send escape codes to a terminal. */
export function assertModelId(id: string): void {
  if (!id || stripControl(id) !== id) {
    throw new UserError(`${JSON.stringify(id)} can't be a model ID.`);
  }
}

/**
 * Check models that another program describes as JSON. They have every setting,
 * so this doesn't ask the server.
 */
export function parseNewModels(text: string, providers: Provider[]): NewModels {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new UserError("The input isn't valid JSON.");
  }
  if (!isObject(data)) throw new UserError("The input needs to be an object.");
  const { provider, baseUrl: url, models, start, ...rest } = data;
  assertNoOthers(rest, "The input");
  if (typeof provider !== "string" || typeof url !== "string") {
    throw new UserError("The input needs a provider and a baseUrl.");
  }
  const existing = providers.find(({ name }) => name === provider);
  // A URL in the file can have what rho wouldn't accept in a new one.
  const baseUrl =
    existing && URL.canParse(url) && sameUrl(existing.baseUrl, url)
      ? existing.baseUrl
      : parseServerUrl(url);
  if (existing && existing.baseUrl !== baseUrl) {
    throw new UserError(
      `"${provider}" is in the file already, with another URL.`,
      "name-taken",
    );
  }
  if (!existing) {
    assertGroupName("provider", provider);
    const same = providers.find((item) => sameUrl(item.baseUrl, baseUrl));
    if (same) {
      throw new UserError(
        `${baseUrl} is in the file already, as provider "${same.name}".`,
      );
    }
  }
  if (!Array.isArray(models) || models.length === 0) {
    throw new UserError("The input needs a list of models.");
  }
  const added = models.map(parseNewModel);
  for (const [i, { id }] of added.entries()) {
    if (added.findIndex((item) => item.id === id) !== i) {
      throw new UserError(`${id} is listed twice.`);
    }
    if (existing?.models.includes(id)) {
      throw new UserError(`The file already has ${id} (${provider}).`);
    }
  }
  return {
    provider,
    baseUrl,
    models: added,
    start: start === undefined ? undefined : parseRef(start),
  };
}

function parseNewModel(data: unknown): NewModel {
  if (!isObject(data) || typeof data.id !== "string") {
    throw new UserError("Each model needs an ID.");
  }
  const { id, contextWindow, maxTokens, images, thinking, ...rest } = data;
  assertModelId(id);
  assertNoOthers(rest, id);
  if (!isCount(contextWindow) || !isCount(maxTokens)) {
    throw new UserError(
      `${id} needs a contextWindow and maxTokens, as whole numbers.`,
    );
  }
  if (maxTokens > contextWindow) {
    throw new UserError(`${id} has more maxTokens than its context window.`);
  }
  if (typeof images !== "boolean" || typeof thinking !== "boolean") {
    throw new UserError(`${id} needs images and thinking, as true or false.`);
  }
  return { id, contextWindow, maxTokens, images, thinking };
}

function parseRef(data: unknown): ModelRef {
  if (
    !isObject(data) ||
    typeof data.provider !== "string" ||
    typeof data.id !== "string"
  ) {
    throw new UserError("start needs a provider and an id.");
  }
  return { provider: data.provider, id: data.id };
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) > 0;
}

function assertNoOthers(rest: object, what: string): void {
  const [other] = Object.keys(rest);
  if (other !== undefined) {
    throw new UserError(`${what} has an unknown field, "${other}".`);
  }
}
