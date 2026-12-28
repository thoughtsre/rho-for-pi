import { lstat, readFile, realpath, stat } from "node:fs/promises";
import { errorCode, UserError } from "./errors.ts";
import {
  isObject,
  type JsonObject,
  readJson,
  replaceFile,
  writeJson,
} from "./json.ts";

export interface ModelConfig {
  /** The first model in the file, as Pi's `provider/id`. */
  defaultModel: string;
  /** Every model in the file, named the same way. */
  models: string[];
  /** The `host:port` of each model server, as sbx network rules name them. */
  hosts: string[];
}

/** Read what rho needs from a Pi models.json. */
export async function readModelConfig(file: string): Promise<ModelConfig> {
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
    return parseModelConfig(text);
  } catch (error) {
    throw new UserError(`${file}: ${(error as Error).message}`);
  }
}

export function parseModelConfig(text: string): ModelConfig {
  const providers = parseProviders(JSON.parse(text));
  const models = providers.flatMap(({ name, models }) =>
    models.map((id) => `${name}/${id}`),
  );
  const defaultModel = models[0];
  if (!defaultModel) {
    throw new Error('no provider lists a model. Add one with "rho model add".');
  }
  const hosts = new Set(providers.map(({ host }) => host));
  return { defaultModel, models, hosts: [...hosts] };
}

export interface Provider {
  name: string;
  baseUrl: string;
  /** Its `host:port`, as sbx network rules name it. */
  host: string;
  /** The IDs of its models. */
  models: string[];
}

/** The providers in a parsed models.json, in the file's order. */
export function parseProviders(data: unknown): Provider[] {
  const providers = isObject(data) ? data.providers : undefined;
  return Object.entries(providers ?? {}).map(([name, provider]) => {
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
    };
  });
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
      found.set(`${name}/${model.id}`, {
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

export interface NewModel {
  id: string;
  contextWindow: number;
  maxTokens: number;
  images: boolean;
  thinking: boolean;
}

export interface NewModels {
  /** A provider in the file, or the name for a new one. */
  provider: string;
  baseUrl: string;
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
  { provider: name, baseUrl, models, start }: NewModels,
): Promise<void> {
  await changeProviders(file, (providers) => {
    if (models.length > 0) {
      // Pi hides models without a key, so this needs a placeholder.
      const provider = providers.get(name) ?? {
        baseUrl,
        api: "openai-completions",
        apiKey: "not-needed",
      };
      if (!sameUrl(String(provider.baseUrl), baseUrl)) {
        throw new UserError(
          `${file} changed, and provider "${name}" now has another URL. Nothing was saved.`,
        );
      }
      const current = entries(provider);
      const added = models
        .filter(({ id }) => !current.some((entry) => entry?.id === id))
        .map(toEntry);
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

/** Whether two valid URLs are the same, ignoring a slash at the end. */
export function sameUrl(a: string, b: string): boolean {
  const normal = (url: string) => new URL(url).href.replace(/\/+$/, "");
  return normal(a) === normal(b);
}

function networkHost(provider: string, baseUrl: string): string {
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
