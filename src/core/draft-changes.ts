import { type FileTree, sameTree } from "./files.ts";
import { isObject, type JsonObject } from "./json.ts";
import { isPackage, type Resource } from "./library.ts";
import { removeKeyCommand } from "./model-keys.ts";
import { modelName, parseModelConfig, parseProviders } from "./models.ts";
import type { Profile } from "./profile.ts";
import type { ServiceKey } from "./service-keys.ts";

/** Settings that rho has read, and the files that they came from. */
export interface Settings {
  files: FileTree;
  library: Resource[];
  profiles: Profile[];
  /** The parsed models.json. */
  models: unknown;
}

export interface Change {
  action: "added" | "changed" | "removed";
  /** What changed, such as `profile research`. Not safe to print as it is. */
  name: string;
  /** The file or folder in the settings that has it. The same warning. */
  path: string;
  /** More about the change. Not safe to print as it is. */
  details: string[];
  /** Why the user should look at this first, if there is a reason. */
  risk?: "server" | "code";
}

/** Where a use-case keeps what its folders can't show. */
export const USE_CASE_FILE =
  /^library\/use-cases\/([a-z][a-z0-9-]*)\/use-case\.json$/;

/** Where the user's models are. */
export const MODELS = "models.json";

/** Types that run code in the sandboxes of the projects that get them. */
const CODE_TYPES = ["extension", "workflow", "script", "mcp", "package"];

/**
 * Everything that changed, with what the user should look at first in front.
 * `keys` are the ones that the user has, to say where each one works.
 */
export function findChanges(
  before: Settings,
  after: Settings,
  keys: ServiceKey[] = [],
): Change[] {
  const addresses = addressChanges(before.models, after.models);
  const resources = resourceChanges(before, after);
  const models = modelChanges(before, after);
  const modelKeys = keyChanges(before.models, after.models);
  const changes = [
    ...addresses,
    ...modelKeys,
    ...resources,
    ...profileChanges(before, after, keys),
    ...models,
  ];
  // Say so if a file changed in a way that nothing above covers.
  const files = new Set([...before.files.keys(), ...after.files.keys()]);
  for (const path of files) {
    const [, useCase] = USE_CASE_FILE.exec(path) ?? [];
    if (path !== MODELS && !useCase) continue;
    const covered = useCase
      ? resources.some(({ name }) => name.includes(` ${useCase}/`))
      : addresses.length + models.length > 0;
    const [a, b] = [before.files.get(path), after.files.get(path)];
    if (covered || (a && b && a.data.equals(b.data))) continue;
    changes.push({
      action: a ? (b ? "changed" : "removed") : "added",
      name: path,
      path,
      details: ["only the full diff shows how"],
    });
  }
  const rank = ({ risk }: Change) =>
    risk === "server" ? 0 : risk === "code" ? 1 : 2;
  return changes.sort((a, b) => rank(a) - rank(b));
}

/** Compare two maps, and describe each entry that isn't the same. */
function compare<T>(
  before: Map<string, T>,
  after: Map<string, T>,
  same: (a: T, b: T) => boolean,
  describe: (
    key: string,
    before: T | undefined,
    after: T | undefined,
  ) => Omit<Change, "action">,
): Change[] {
  const changes: Change[] = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const [a, b] = [before.get(key), after.get(key)];
    if (a !== undefined && b !== undefined && same(a, b)) continue;
    const action =
      a === undefined ? "added" : b === undefined ? "removed" : "changed";
    changes.push({ action, ...describe(key, a, b) });
  }
  return changes;
}

const sameJson = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Every address in models.json, because Pi sends the user's code there. */
function addressChanges(before: unknown, after: unknown): Change[] {
  return compare(
    findAddresses(before),
    findAddresses(after),
    (a, b) => a === b,
    (name, a, b) => ({
      name: `server address of ${name}`,
      path: MODELS,
      details: [a && b && `was ${showUrl(a)}`, b && `now ${showUrl(b)}`].filter(
        (line) => line !== undefined,
      ),
      ...(b !== undefined && { risk: "server" }),
    }),
  );
}

/**
 * Providers that no longer have the placeholder that they had for an API key.
 * rho blocks a server that needs a key only because of its placeholder.
 */
function keyChanges(before: unknown, after: unknown): Change[] {
  const old = parseProviders(before).filter(
    ({ placeholder }) => placeholder !== undefined,
  );
  const now = parseProviders(after);
  return old.flatMap((provider): Change[] => {
    const { name, host, placeholder } = provider;
    const next = now.find((item) => item.name === name);
    if (next?.placeholder === placeholder) return [];
    const isBlocked = now.some((item) => item.needsKey && item.host === host);
    const details = [
      `was ${placeholder}`,
      next?.placeholder && `now ${next.placeholder}`,
      !isBlocked &&
        `rho would no longer block ${host}, so every project could use the key that sbx has for it. To delete the key: ${removeKeyCommand(provider)}`,
    ].filter((line) => typeof line === "string");
    return [
      {
        action: next?.placeholder ? "changed" : "removed",
        name: `API key of ${name}`,
        path: MODELS,
        details,
        risk: "server",
      },
    ];
  });
}

/** By provider, and by where it is in the provider if it isn't at the top. */
function findAddresses(models: unknown): Map<string, string> {
  const found = new Map<string, string>();
  const visit = (value: unknown, path: string[]) => {
    if (Array.isArray(value)) {
      for (const [i, item] of value.entries()) {
        const id = isObject(item) && typeof item.id === "string" && item.id;
        visit(item, [...path, id || String(i)]);
      }
      return;
    }
    if (!isObject(value)) return;
    for (const [key, item] of Object.entries(value)) {
      if (/url$/i.test(key) && typeof item === "string") {
        const place = key === "baseUrl" ? path : [...path, key];
        found.set(place.join(" / "), item);
      } else visit(item, [...path, key]);
    }
  };
  if (!isObject(models)) return found;
  const { providers, ...rest } = models;
  visit(providers, []);
  visit(rest, ["models.json"]);
  return found;
}

/** The host as a browser would read it, so that a lookalike shows. */
function showUrl(text: string): string {
  const host = URL.canParse(text) ? new URL(text).host : "not a valid URL";
  return `${text} (${host})`;
}

function resourceChanges(before: Settings, after: Settings): Change[] {
  const byId = ({ library }: Settings) =>
    new Map(library.map((item) => [item.id, item]));
  const files = ({ files }: Settings, { id }: Resource) => {
    const prefix = `library/use-cases/${id}`;
    return new Map(
      [...files].filter(
        ([path]) => path === prefix || path.startsWith(`${prefix}/`),
      ),
    );
  };
  const same = (a: Resource, b: Resource) => {
    if (isPackage(a) || isPackage(b)) {
      return isPackage(a) && isPackage(b) && a.source === b.source;
    }
    return a.scope === b.scope && sameTree(files(before, a), files(after, b));
  };
  return compare(byId(before), byId(after), same, (id, a, b) => {
    const details: string[] = [];
    const type = (b ?? a)?.type ?? "";
    if (b && isPackage(b)) {
      details.push(a && isPackage(a) ? `${a.source} → ${b.source}` : b.source);
    }
    if (b && type === "mcp") {
      details.push(...serverCommand(after.files.get(resourcePath(b))?.data));
    }
    if (a && b && !isPackage(a) && !isPackage(b) && a.scope !== b.scope) {
      details.push(`profiles now make it ${b.scope}-level at first`);
    }
    return {
      name: `${type} ${id}`,
      path: resourcePath((b ?? a) as Resource),
      details,
      ...(b && CODE_TYPES.includes(type) && { risk: "code" }),
    };
  });
}

/** What a local MCP server runs in the sandbox. */
function serverCommand(data: Buffer | undefined): string[] {
  const server = data && JSON.parse(data.toString("utf8"));
  if (!isObject(server)) return [];
  const { command, args } = server;
  const line = [command, ...(Array.isArray(args) ? args : [])];
  return [`runs ${line.map((part) => JSON.stringify(part)).join(" ")}`];
}

/** A package has no files of its own, only a line in its use-case. */
function resourcePath(item: Resource): string {
  const { id, useCase } = item;
  return isPackage(item)
    ? `library/use-cases/${useCase}/use-case.json`
    : `library/use-cases/${id}`;
}

function profileChanges(
  before: Settings,
  after: Settings,
  keys: ServiceKey[],
): Change[] {
  const byName = ({ profiles }: Settings) =>
    new Map(profiles.map((item) => [item.name, item]));
  const empty = { resources: [], packages: [], settings: {} };
  const keyed = new Map(
    parseProviders(after.models)
      .filter(({ needsKey }) => needsKey)
      .flatMap(({ name, host, models }) =>
        models.map((id) => [modelName({ provider: name, id }), host] as const),
      ),
  );
  const changes = compare(
    byName(before),
    byName(after),
    sameJson,
    (name, a, b): Omit<Change, "action"> => {
      const paid = (b?.models ?? []).flatMap((model) => {
        const host = a?.models?.includes(model) ? undefined : keyed.get(model);
        return host === undefined
          ? []
          : [`sends prompts and code to ${host}, with your API key`];
      });
      const access = [...new Set(paid)];
      for (const key of addedTo(a?.keys, b?.keys)) {
        const hosts = keys.find((item) => item.name === key)?.hosts ?? [];
        access.push(`may use your key ${key} at ${hosts.join(", ")}`);
      }
      for (const server of addedTo(a?.mcpServers, b?.mcpServers)) {
        access.push(
          `may use the MCP server ${server}, with your login or key for it`,
        );
      }
      return {
        name: `profile ${name}`,
        path: `library/profiles/${name}.json`,
        details: b
          ? [...access, ...profileDetails({ name, ...empty, ...a }, b)]
          : [],
        ...(access.length > 0 && { risk: "server" }),
      };
    },
  );
  // A profile can pick a package that isn't in the library.
  const known = new Set(
    [
      ...before.profiles.flatMap(({ packages }) => packages),
      ...[...before.library, ...after.library].filter(isPackage),
    ].map(({ source }) => source),
  );
  for (const { name: profile, packages } of after.profiles) {
    for (const { source } of packages) {
      if (known.has(source)) continue;
      const details = [`only in profile ${profile}, not in the library`];
      const name = `package ${source}`;
      const path = `library/profiles/${profile}.json`;
      changes.push({ action: "added", name, path, details, risk: "code" });
    }
  }
  return changes;
}

/** The names in a profile's list that weren't there before. */
export function addedTo(before: string[] = [], after: string[] = []): string[] {
  return after.filter((name) => !before.includes(name));
}

function profileDetails(before: Profile, after: Profile): string[] {
  const picks = ({ resources, packages }: Profile) =>
    new Map([
      ...resources.map(
        ({ resource, scope }) => [resource, `${scope}-level`] as const,
      ),
      ...packages.map(({ name, version }) => [name, version] as const),
    ]);
  const texts = (entries: object) =>
    new Map(
      Object.entries(entries).map(([key, v]) => [key, JSON.stringify(v)]),
    );
  const values = ({ settings }: Profile) => texts(settings);
  const variables = ({ env = {} }: Profile) => texts(env);
  const words = { added: "picks", removed: "no longer picks", changed: "has" };
  const models = after.models
    ? `may use only ${after.models.join(", ")}`
    : "may use every model that needs no API key";
  const same = (a: string, b: string) => a === b;
  const describe = (name: string, _a?: string, b?: string) => ({
    name,
    path: "",
    details: b === undefined ? [] : [b],
  });
  return [
    ...compare(picks(before), picks(after), same, describe).map(
      ({ action, name, details: [value] }) =>
        `${words[action]} ${name}${value ? ` (${value})` : ""}`,
    ),
    ...compare(values(before), values(after), same, describe).map(
      ({ name, details: [value] }) =>
        value ? `sets ${name} to ${value}` : `no longer sets ${name}`,
    ),
    ...compare(variables(before), variables(after), same, describe).map(
      ({ name, details: [value] }) =>
        value
          ? `sets the variable ${name} to ${value}`
          : `no longer sets the variable ${name}`,
    ),
    ...addedTo(after.keys, before.keys).map(
      (name) => `may no longer use the key ${name}`,
    ),
    ...addedTo(after.mcpServers, before.mcpServers).map(
      (name) => `may no longer use the MCP server ${name}`,
    ),
    ...(sameJson(before.models, after.models) ? [] : [models]),
  ];
}

function modelChanges(before: Settings, after: Settings): Change[] {
  const changes = compare(
    findModels(before.models),
    findModels(after.models),
    sameJson,
    (name) => ({ name: `model ${name}`, path: MODELS, details: [] }),
  );
  const start = ({ models }: Settings) =>
    parseModelConfig(models).defaultModel ?? "none";
  if (start(before) !== start(after)) {
    const details = [`${start(before)} → ${start(after)}`];
    const name = "the model that Pi starts with";
    changes.push({ action: "changed", name, path: MODELS, details });
  }
  const providers = compare(
    providerSettings(before.models),
    providerSettings(after.models),
    sameJson,
    (name) => ({
      name: `provider ${name}`,
      path: MODELS,
      details: [],
    }),
  );
  return [...changes, ...providers];
}

function providersOf(models: unknown): [string, JsonObject][] {
  const providers = isObject(models) ? models.providers : undefined;
  return Object.entries(isObject(providers) ? providers : {}).filter(
    (entry): entry is [string, JsonObject] => isObject(entry[1]),
  );
}

/** Each model by its `provider/id`, with all of its settings. */
function findModels(models: unknown): Map<string, unknown> {
  const found = new Map<string, unknown>();
  for (const [name, { models: list }] of providersOf(models)) {
    for (const model of Array.isArray(list) ? list : []) {
      if (isObject(model)) found.set(`${name}/${String(model.id)}`, model);
    }
  }
  return found;
}

/** What a provider has besides its models and address. */
function providerSettings(models: unknown): Map<string, unknown> {
  return new Map(
    providersOf(models).map(([name, provider]) => {
      const { models: _models, baseUrl: _baseUrl, ...rest } = provider;
      return [name, rest];
    }),
  );
}
