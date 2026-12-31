import type { JsonObject } from "../../../../src/core/json.ts";
import type { ProfileChanges } from "../../../../src/core/profile.ts";
import type { Scope } from "../../../../src/core/resources.ts";
import type { ListedProfile, ListedResource } from "../rho/client.ts";
import { packageParts } from "../rho/text.ts";

/** Something that a profile can pick, or still picks. */
export interface Item {
  /** What rho calls it in a profile's options. */
  id: string;
  /** Undefined if it isn't in the library any more. */
  resource?: ListedResource;
}

/** A profile while the user changes it. */
export interface Draft {
  picked: Set<string>;
  /** Where picked files go. Without one, a file goes where the library says. */
  scopes: Map<string, Scope>;
  settings: JsonObject;
  /** With the one that Pi starts with first. Undefined for all that need no key. */
  models: string[] | undefined;
  /** The variables of API keys for services. */
  keys: string[];
  /** Plain variables. */
  env: Record<string, string>;
  /** The names of remote MCP servers. */
  mcpServers: string[];
}

const packageName = (source: string) => packageParts(source).name;

/** The library, then what the profile picks that the library lacks. */
export function itemsOf(
  resources: ListedResource[],
  profile: ListedProfile | undefined,
): Item[] {
  const known = new Set(
    resources.map((item) =>
      "source" in item ? packageName(item.source) : item.id,
    ),
  );
  const picks = [
    ...(profile?.resources.map(({ resource }) => resource) ?? []),
    ...(profile?.packages.map(packageName) ?? []),
  ];
  return [
    ...resources.map((resource) => ({ id: resource.id, resource })),
    ...picks.filter((id) => !known.has(id)).map((id) => ({ id })),
  ];
}

export function draftOf(
  items: Item[],
  profile: ListedProfile | undefined,
): Draft {
  const files = new Map(
    profile?.resources.map(({ resource, scope }) => [resource, scope]),
  );
  const packages = new Set(profile?.packages.map(packageName));
  const isPicked = ({ id, resource }: Item) =>
    resource && "source" in resource
      ? packages.has(packageName(resource.source))
      : files.has(id) || packages.has(id);
  return {
    picked: new Set(items.filter(isPicked).map(({ id }) => id)),
    scopes: files,
    settings: profile?.settings ?? {},
    models: profile?.models,
    keys: profile?.keys ?? [],
    env: profile?.env ?? {},
    mcpServers: profile?.mcpServers ?? [],
  };
}

/** What to ask rho to change. Undefined if nothing is different. */
export function changesOf(
  items: Item[],
  before: Draft,
  after: Draft,
  isNew: boolean,
): ProfileChanges | undefined {
  const add = items.filter(
    ({ id }) => after.picked.has(id) && !before.picked.has(id),
  );
  const remove = items.filter(
    ({ id }) => before.picked.has(id) && !after.picked.has(id),
  );
  const moved = items.filter(({ id, resource }) => {
    if (!resource || !("scope" in resource) || !after.picked.has(id))
      return false;
    // A new pick starts where the library says.
    const from = before.picked.has(id) ? before.scopes.get(id) : resource.scope;
    return (after.scopes.get(id) ?? resource.scope) !== from;
  });
  const goesTo = (scope: Scope) =>
    moved
      .filter(({ id }) => after.scopes.get(id) === scope)
      .map(({ id }) => id);
  const set = Object.fromEntries(
    Object.entries(after.settings).filter(
      ([key, value]) =>
        JSON.stringify(value) !== JSON.stringify(before.settings[key]),
    ),
  );
  const unset = Object.keys(before.settings).filter(
    (key) => !(key in after.settings),
  );
  const env = Object.fromEntries(
    Object.entries(after.env).filter(
      ([name, value]) => value !== before.env[name],
    ),
  );
  const unsetEnv = Object.keys(before.env).filter(
    (name) => !Object.hasOwn(after.env, name),
  );
  const differs = (field: "models" | "keys" | "mcpServers") =>
    JSON.stringify(after[field]) !== JSON.stringify(before[field]);
  const others = differs("models");
  const count =
    Number(others) +
    Number(differs("keys")) +
    Number(differs("mcpServers")) +
    Object.keys(env).length +
    unsetEnv.length +
    add.length +
    remove.length +
    moved.length +
    Object.keys(set).length +
    unset.length;
  if (count === 0 && !isNew) return undefined;
  return {
    add: add.map(({ id }) => id),
    remove: remove.map(({ id }) => id),
    repoLevel: goesTo("repo"),
    userLevel: goesTo("user"),
    set,
    unset,
    ...(others &&
      (after.models ? { models: after.models } : { defaultModels: true })),
    ...(differs("keys") && { keys: after.keys }),
    ...(differs("mcpServers") && { mcpServers: after.mcpServers }),
    ...(Object.keys(env).length > 0 && { env }),
    ...(unsetEnv.length > 0 && { unsetEnv }),
  };
}
