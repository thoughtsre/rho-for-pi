import { lstat, readFile, realpath, stat } from "node:fs/promises";
import { errorCode, UserError } from "./errors.ts";
import {
  isObject,
  type JsonObject,
  readJson,
  replaceFile,
  writeJson,
} from "./json.ts";
import {
  isOpenAi,
  newPlaceholder,
  readPlaceholder,
  whyListed,
} from "./model-keys.ts";
import { OPENAI_MODELS } from "./openai-models.ts";

export interface ModelConfig {
  /**
   * The first model that needs no API key, as Pi's `provider/id`. Projects that
   * don't list models start with it. Undefined if every model needs a key.
   */
  defaultModel: string | undefined;
  /** Every model in the file, named the same way. */
  models: string[];
}

/** The models that one project may use. */
export interface ModelSelection {
  /** The one that Pi starts with, as Pi's `provider/id`. */
  defaultModel: string;
  /** All of them, named the same way. */
  models: string[];
  /** The `host:port` of their servers, as sbx network rules name them. */
  hosts: string[];
  /** The other servers that need an API key, named the same way. */
  blocked: string[];
  /** What the project lists, but models.json doesn't have. */
  missing: string[];
  /** The models.json for the project's sandbox, without any other model. */
  data: JsonObject;
}

/** Read what rho needs from a Pi models.json. */
export async function readModelConfig(file: string): Promise<ModelConfig> {
  return parseModelConfig(await readModels(file));
}

/** Read the models that a project may use, given the ones that it lists. */
export async function readSelection(
  file: string,
  list?: string[],
): Promise<ModelSelection> {
  return selectModels(await readModels(file), list);
}

/** Read a models.json that has at least one model. */
async function readModels(file: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
    throw new UserError(
      'No model is set up. Add one with "rho model add".',
      "no-model",
    );
  }
  try {
    const data: unknown = JSON.parse(text);
    parseModelConfig(data);
    return data;
  } catch (error) {
    throw new UserError(`${file}: ${(error as Error).message}`);
  }
}

export function parseModelConfig(data: unknown): ModelConfig {
  const providers = parseProviders(data);
  const models = modelRefs(providers).map(modelName);
  if (models.length === 0) {
    throw new Error('no provider lists a model. Add one with "rho model add".');
  }
  const start = startModel(providers);
  return { defaultModel: start && modelName(start), models };
}

/**
 * Choose the models that a project may use from a parsed models.json. Without a
 * list, these are all that need no API key.
 */
export function selectModels(data: unknown, list?: string[]): ModelSelection {
  const providers = parseProviders(data);
  const listed = new Set(list);
  const isAllowed = (provider: Provider, id: string) =>
    list
      ? listed.has(modelName({ provider: provider.name, id }))
      : !provider.needsKey;
  // Without a list, a provider that has only other settings for Pi stays.
  const used = providers.filter((provider) =>
    list
      ? provider.models.some((id) => isAllowed(provider, id))
      : !provider.needsKey,
  );
  const found = used.flatMap((provider) =>
    provider.models
      .filter((id) => isAllowed(provider, id))
      .map((id) => modelName({ provider: provider.name, id })),
  );
  const models = list ? list.filter((name) => found.includes(name)) : found;
  const [defaultModel] = models;
  if (defaultModel === undefined) {
    throw new UserError(
      list
        ? `models.json has none of the models that this project may use: ${list.join(", ")}. Add one with "rho model add", or change the list with "rho profile edit" and apply the profile again.`
        : `${whyListed(
            providers.filter(({ models }) => models.length > 0),
            true,
          )} List them with "rho profile create <name> --models <provider/id>", or with "rho profile edit" for a profile that you have. Then apply it with "rho init --profile <name> --update".`,
      "no-allowed-model",
    );
  }
  const hosts = [...new Set(used.map(({ host }) => host))];
  const keyHosts = providers.filter(({ needsKey }) => needsKey);
  const all = isObject(data) && isObject(data.providers) ? data.providers : {};
  const kept = used.map((provider): [string, unknown] => {
    const settings = all[provider.name] as JsonObject;
    if (!list) return [provider.name, settings];
    const models = entries(settings).filter(
      (entry) => typeof entry?.id === "string" && isAllowed(provider, entry.id),
    );
    return [provider.name, { ...settings, models }];
  });
  return {
    defaultModel,
    models,
    hosts,
    blocked: [...new Set(keyHosts.map(({ host }) => host))].filter(
      (host) => !hosts.includes(host),
    ),
    missing: (list ?? []).filter((name) => !found.includes(name)),
    data: { ...(data as JsonObject), providers: Object.fromEntries(kept) },
  };
}

/** Check a list of models in a profile or project. Undefined if it has none. */
export function parseModelList(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0) {
    throw new UserError(
      "models must be a list with at least one model. Leave it out to allow every model that needs no API key.",
    );
  }
  for (const [i, name] of value.entries()) {
    if (typeof name !== "string" || !/^[^/\p{C}]+\/\P{C}+$/u.test(name)) {
      throw new UserError(
        `${JSON.stringify(name)} needs to name a provider and a model, such as "local/MODEL_ID"`,
      );
    }
    if (value.indexOf(name) !== i) {
      throw new UserError(`${name} is listed twice.`);
    }
  }
  return value;
}

export interface Provider {
  name: string;
  baseUrl: string;
  /** Its `host:port`, as sbx network rules name it. */
  host: string;
  /** The IDs of its models. */
  models: string[];
  /** What it has instead of its API key, which `sbx` replaces. */
  placeholder?: string | undefined;
  /**
   * Whether its server needs an API key. Another provider with the same `host`
   * can be the one that has the placeholder.
   */
  needsKey: boolean;
}

/** The providers in a parsed models.json, in the file's order. */
export function parseProviders(data: unknown): Provider[] {
  const providers = isObject(data) ? data.providers : undefined;
  const found = Object.entries(providers ?? {}).map(([name, provider]) => {
    if (typeof provider?.baseUrl !== "string") {
      throw new Error(`provider "${name}" has no baseUrl`);
    }
    const { baseUrl, models = [] } = provider;
    const host = networkHost(name, baseUrl);
    if (!Array.isArray(models)) {
      throw new Error(`provider "${name}" needs a list of models`);
    }
    const ids = models.map((model) => model?.id);
    return {
      name,
      baseUrl,
      host,
      models: ids.filter((id) => typeof id === "string"),
      placeholder: placeholderOf(name, provider.apiKey),
    };
  });
  const keyHosts = new Set(
    found
      .filter(({ placeholder }) => placeholder !== undefined)
      .map(({ host }) => host),
  );
  return found.map((provider) => ({
    ...provider,
    needsKey: keyHosts.has(provider.host),
  }));
}

function placeholderOf(name: string, apiKey: unknown): string | undefined {
  try {
    return readPlaceholder(apiKey);
  } catch (error) {
    throw new Error(`provider "${name}": ${(error as Error).message}`);
  }
}

/** The providers in models.json. There are none if the file doesn't exist. */
export async function readProviders(file: string): Promise<Provider[]> {
  return checkProviders(file, await readJson(file));
}

function checkProviders(file: string, data: unknown): Provider[] {
  try {
    return parseProviders(data);
  } catch (error) {
    throw new UserError(`${file}: ${(error as Error).message}`);
  }
}

/** What models.json says about one model. */
export interface ModelSettings {
  contextWindow?: number;
  maxTokens?: number;
  images: boolean;
  thinking: boolean;
}

/** The settings of every model in models.json, by its `provider/id`. */
export async function readModelSettings(
  file: string,
): Promise<Map<string, ModelSettings>> {
  const data = await readJson(file);
  checkProviders(file, data);
  const providers =
    isObject(data) && isObject(data.providers) ? data.providers : {};
  const found = new Map<string, ModelSettings>();
  for (const [name, provider] of Object.entries(providers)) {
    for (const model of entries(provider as JsonObject)) {
      if (typeof model?.id !== "string") continue;
      const { contextWindow, maxTokens, input, reasoning } = model;
      found.set(modelName({ provider: name, id: model.id }), {
        ...(typeof contextWindow === "number" && { contextWindow }),
        ...(typeof maxTokens === "number" && { maxTokens }),
        images: Array.isArray(input) && input.includes("image"),
        thinking: reasoning === true,
      });
    }
  }
  return found;
}

/** One model, and the provider that has it. */
export interface ModelRef {
  provider: string;
  id: string;
}

/** What Pi, profiles and projects call a model. */
export function modelName({ provider, id }: ModelRef): string {
  return `${provider}/${id}`;
}

export function modelRefs(providers: Provider[]): ModelRef[] {
  return providers.flatMap(({ name, models }) =>
    models.map((id) => ({ provider: name, id })),
  );
}

/** What Pi starts with in a project that doesn't list its models. */
export function startModel(providers: Provider[]): ModelRef | undefined {
  return modelRefs(providers.filter(({ needsKey }) => !needsKey))[0];
}

/**
 * Whether there are models, and all of them need an API key. A project then has
 * a model only if its profile lists one.
 */
export function needsList(providers: Provider[]): boolean {
  return modelRefs(providers).length > 0 && !startModel(providers);
}

export interface NewModel {
  id: string;
  contextWindow: number;
  maxTokens: number;
  images: boolean;
  thinking: boolean;
}

/** A model whose settings rho knows, without asking its server. */
export interface KnownModel extends NewModel {
  /** What else its entry in models.json gets. */
  settings: JsonObject;
}

export interface NewModels {
  /** A provider in the file, or the name for a new one. */
  provider: string;
  baseUrl: string;
  /** Whether the provider has a placeholder for an API key. */
  needsKey?: boolean | undefined;
  models: NewModel[];
  /** The model that Pi starts with. Leave it out to keep the current one. */
  start?: ModelRef | undefined;
}

/**
 * Add models to models.json, and choose which one Pi starts with. Never changes
 * the settings of a model that is in the file already.
 */
export async function addModels(
  file: string,
  { provider: name, baseUrl, needsKey = false, models, start }: NewModels,
): Promise<void> {
  await changeProviders(file, (providers) => {
    if (models.length > 0) {
      const openAi = isOpenAi({ host: networkHost(name, baseUrl) });
      // Pi hides models without a key, so this always needs some text.
      const provider = providers.get(name) ?? {
        baseUrl,
        api: openAi ? "openai-responses" : "openai-completions",
        apiKey: needsKey ? newPlaceholder(name) : "not-needed",
      };
      if (!sameUrl(String(provider.baseUrl), baseUrl)) {
        throw new UserError(
          `${file} changed, and provider "${name}" now has another URL. Nothing was saved.`,
        );
      }
      if ((readPlaceholder(provider.apiKey) !== undefined) !== needsKey) {
        throw new UserError(
          `${file} changed, and provider "${name}" now has another apiKey. Nothing was saved.`,
        );
      }
      const current = entries(provider);
      const added = models
        .filter(({ id }) => !current.some((entry) => entry?.id === id))
        .map((model) => (openAi ? toOpenAiEntry(model) : toEntry(model)));
      providers.set(name, { ...provider, models: [...current, ...added] });
    }
    return start ? startWith(file, providers, start) : providers;
  });
}

/** Remove a model from models.json, and its provider if it has no other. */
export async function removeModel(
  file: string,
  { provider: name, id }: ModelRef,
): Promise<void> {
  await changeProviders(file, (providers) => {
    const provider = providers.get(name);
    const current = provider ? entries(provider) : [];
    const left = current.filter((entry) => entry?.id !== id);
    if (!provider || left.length === current.length) {
      throw new UserError(`${file} no longer has ${id} (${name}).`);
    }
    // A provider without models would still be allowed at each launch.
    if (left.some((entry) => typeof entry?.id === "string")) {
      providers.set(name, { ...provider, models: left });
    } else {
      providers.delete(name);
    }
    return providers;
  });
}

/** Remove a provider from models.json, with all its models. */
export async function removeProvider(
  file: string,
  name: string,
): Promise<void> {
  await changeProviders(file, (providers) => {
    if (providers.delete(name)) return providers;
    throw new UserError(`${file} no longer has provider "${name}".`);
  });
}

/** Replace all of models.json, and keep the old one next to it as a `.bak`. */
export async function replaceModels(file: string, data: Buffer): Promise<void> {
  const { path, mode = 0o600 } = await realFile(file);
  await replaceFile(`${file}.bak`, await readFile(path), mode);
  await replaceFile(path, data, mode);
}

type Providers = Map<string, JsonObject>;

/** Change the providers in the file as it is now, and keep everything else. */
async function changeProviders(
  file: string,
  change: (providers: Providers) => Providers,
): Promise<void> {
  const data = (await readJson(file)) ?? {};
  checkProviders(file, data);
  if (!isObject(data) || !isObject(data.providers ?? {})) {
    throw new UserError(`${file} isn't in Pi's models.json format.`);
  }
  const providers = new Map(
    Object.entries((data.providers ?? {}) as Record<string, JsonObject>),
  );
  const changed = Object.fromEntries(change(providers));
  const { path, mode } = await realFile(file);
  await writeJson(path, { ...data, providers: changed }, mode);
}

/** Follows a symlink, so that saving replaces the file and not the link. */
async function realFile(
  file: string,
): Promise<{ path: string; mode?: number }> {
  if (!(await lstat(file).catch(() => undefined))) return { path: file };
  try {
    const path = await realpath(file);
    return { path, mode: (await stat(path)).mode & 0o777 };
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
    throw new UserError(`${file} is a link to a file that doesn't exist.`);
  }
}

/** rho uses the first model in the file, so move this one to the front. */
function startWith(
  file: string,
  providers: Providers,
  { provider: name, id }: ModelRef,
): Providers {
  const provider = providers.get(name);
  const models = provider ? entries(provider) : [];
  const first = models.find((entry) => entry?.id === id);
  if (!provider || !first) {
    throw new UserError(
      `${file} changed, and no longer has ${id} (${name}). Nothing was saved.`,
    );
  }
  const rest = models.filter((entry) => entry !== first);
  const moved = { ...provider, models: [first, ...rest] };
  providers.delete(name);
  return new Map([[name, moved], ...providers]);
}

/** The models of a provider that `parseProviders` accepted. */
function entries(provider: JsonObject): (JsonObject | null)[] {
  return (provider.models ?? []) as (JsonObject | null)[];
}

/**
 * Pi offers only the levels up to `high` unless the model has a map, and sends
 * the server whatever name the map gives for a level.
 */
const THINKING_LEVELS = Object.fromEntries(
  ["off", "minimal", "low", "medium", "high", "xhigh"].map((level) => [
    level,
    level,
  ]),
);

function toEntry(model: NewModel): JsonObject {
  const { id, contextWindow, maxTokens, images, thinking } = model;
  return {
    id,
    contextWindow,
    maxTokens,
    input: images ? ["text", "image"] : ["text"],
    ...(thinking && { reasoning: true, thinkingLevelMap: THINKING_LEVELS }),
  };
}

function toOpenAiEntry(model: NewModel): JsonObject {
  // OpenAI has no level called "off", so only use a map that Pi has for it.
  const { thinkingLevelMap: _, ...entry } = toEntry(model);
  const known = OPENAI_MODELS.find(({ id }) => id === model.id);
  return { ...entry, ...known?.settings };
}

/** Whether two valid URLs are the same, ignoring a slash at the end. */
export function sameUrl(a: string, b: string): boolean {
  const normal = (url: string) => new URL(url).href.replace(/\/+$/, "");
  return normal(a) === normal(b);
}

/** The `host:port` of a provider's URL, as sbx network rules name it. */
export function networkHost(provider: string, baseUrl: string): string {
  if (!URL.canParse(baseUrl)) {
    throw new Error(`provider "${provider}" has an invalid baseUrl`);
  }
  const url = new URL(baseUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`provider "${provider}" needs an http or https baseUrl`);
  }
  if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error(
      `provider "${provider}" uses ${url.hostname}, which is the sandbox itself. Use host.docker.internal to reach this machine.`,
    );
  }
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  // sbx translates host.docker.internal to localhost before checking its rules.
  const host =
    url.hostname === "host.docker.internal" ? "localhost" : url.hostname;
  return `${host}:${port}`;
}
