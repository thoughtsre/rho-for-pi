import { rm } from "node:fs/promises";
import { join } from "node:path";
import { UserError } from "./errors.ts";
import { entryKind, listFolder } from "./files.ts";
import { withHistory } from "./history.ts";
import { isObject, type JsonObject, readJson, writeJson } from "./json.ts";
import {
  type FileResource,
  isFileResource,
  isPackage,
  type Resource,
} from "./library.ts";
import { parseModelList } from "./models.ts";
import {
  assertGroupName,
  isResourceName,
  isUserOnly,
  PACKAGE_FOLDER,
  type PackageSource,
  parsePackages,
  RESOURCE_TYPES,
  type Scope,
  USER_ONLY,
} from "./resources.ts";
import {
  parseServices,
  SERVICE_FIELDS,
  type Services,
  servicesOf,
} from "./services.ts";
import { parseSettings } from "./settings.ts";

export interface Profile extends Services {
  name: string;
  /** The files it picks. */
  resources: { resource: string; scope: Scope }[];
  packages: PackageSource[];
  /**
   * The only models that its projects may use, as `provider/id`. Pi starts with
   * the first. Without it, they get every model that needs no API key.
   */
  models?: string[] | undefined;
  settings: JsonObject;
}

export function profileFile(libraryDir: string, name: string): string {
  return join(libraryDir, "profiles", `${name}.json`);
}

/** Every profile, in order of name. */
export async function listProfiles(libraryDir: string): Promise<Profile[]> {
  const files = await listFolder(join(libraryDir, "profiles"));
  const names = files
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.slice(0, -".json".length));
  return Promise.all(names.map((name) => readProfile(libraryDir, name)));
}

export async function assertProfileExists(
  libraryDir: string,
  name: string,
): Promise<void> {
  assertGroupName("profile", name);
  if (await entryKind(profileFile(libraryDir, name))) return;
  throw new UserError(
    `There is no profile "${name}". Run "rho profile list" to see them.`,
  );
}

/** Read a profile. Its resources might no longer be in the library. */
export async function readProfile(
  libraryDir: string,
  name: string,
): Promise<Profile> {
  await assertProfileExists(libraryDir, name);
  const file = profileFile(libraryDir, name);
  const data = await readJson(file);
  try {
    return parseProfile(name, data);
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    throw new UserError(`${file}: ${error.message}`);
  }
}

function parseProfile(name: string, data: unknown): Profile {
  if (!isObject(data) || data.schemaVersion !== 1) {
    throw new UserError("schemaVersion must be 1");
  }
  if (data.name !== name) {
    throw new UserError(`name must be "${name}", like the file`);
  }
  // Editing a profile rewrites the file, which would lose any other field.
  const lists = ["resources", "packages", "models", ...SERVICE_FIELDS];
  const known = ["schemaVersion", "name", ...lists, "settings"];
  const unknown = Object.keys(data).find((key) => !known.includes(key));
  if (unknown) throw new UserError(`there is no field "${unknown}"`);
  const { resources = [] } = data;
  if (!Array.isArray(resources)) {
    throw new UserError("resources must be a list");
  }
  const models = parseModelList(data.models);
  const profile = {
    name,
    resources: resources.map(parseEntry),
    packages: parsePackages(data.packages),
    ...(models && { models }),
    ...parseServices(data),
    settings: parseSettings(data.settings),
  };
  const clash = findClash(profile.resources.map(({ resource }) => resource));
  if (clash) throw new UserError(clash);
  return profile;
}

function parseEntry(entry: unknown): Profile["resources"][number] {
  const { resource, scope } = isObject(entry) ? entry : {};
  const [useCase, folder, name, ...rest] =
    typeof resource === "string" ? resource.split("/") : [];
  if (folder === PACKAGE_FOLDER) {
    throw new UserError(
      `${resource} is a package. Put its source under "packages" instead.`,
    );
  }
  if (
    typeof resource !== "string" ||
    !useCase ||
    !RESOURCE_TYPES.some((type) => type.folder === folder) ||
    !isResourceName(name ?? "") ||
    rest.length > 0
  ) {
    throw new UserError(
      `${JSON.stringify(entry)} needs a resource, such as "coding/skills/commit"`,
    );
  }
  if (scope !== "user" && scope !== "repo") {
    throw new UserError(`${resource} needs a scope, "user" or "repo"`);
  }
  if (scope === "repo" && isUserOnly(keyOf(resource))) {
    throw new UserError(`${resource} ${USER_ONLY}`);
  }
  return { resource, scope };
}

/** Such as `skills/commit` for `coding/skills/commit`. */
function keyOf(id: string): string {
  return id.slice(id.indexOf("/") + 1);
}

/** Two resources of one type can't share a name, because Pi has one folder. */
function findClash(ids: string[]): string | undefined {
  const seen = new Map<string, string>();
  for (const id of ids) {
    // macOS doesn't tell file names apart by case, and Pi doesn't tell a dash
    // from an underscore in the name of an MCP server.
    const name = keyOf(id).toLowerCase();
    const key = isUserOnly(name) ? name.replaceAll("_", "-") : name;
    const other = seen.get(key);
    if (other === id) return `${id} is listed twice.`;
    if (other) return `${other} and ${id} have the same name. Pick one.`;
    seen.set(key, id);
  }
  return undefined;
}

/** Why these can't be in one profile, or undefined if they can. */
export function findPickProblem(picked: Resource[]): string | undefined {
  const files = picked.filter(isFileResource);
  const clash = findClash(files.map(({ id }) => id));
  if (clash) return clash;
  const packages = picked.filter(isPackage);
  for (const item of packages) {
    const other = packages.find(
      ({ name, version }) => name === item.name && version !== item.version,
    );
    if (other) {
      return `${item.id} is ${item.version}, but ${other.id} is ${other.version}. Pick one.`;
    }
  }
  return undefined;
}

/** Which library resources a profile picks now, to mark them in a list. */
export function currentPicks(
  profile: Profile,
  library: Resource[],
): Resource[] {
  const files = profile.resources.map(({ resource }) =>
    library.find(({ id }) => id === resource),
  );
  const packages = profile.packages.map((item) => findPackage(item, library));
  return [...files, ...packages].filter((item) => item !== undefined);
}

function findPackage(
  { source, name }: PackageSource,
  library: Resource[],
): Resource | undefined {
  const available = library.filter(isPackage);
  return (
    available.find((item) => item.source === source) ??
    available.find((item) => item.name === name)
  );
}

/**
 * Change what a profile picks. Keeps its settings, the scope of resources that
 * it already had, and packages that aren't in the library.
 */
export function withPicks(
  profile: Profile,
  picked: Resource[],
  library: Resource[],
): Profile {
  const scopes = new Map(
    profile.resources.map(({ resource, scope }) => [resource, scope]),
  );
  const packages = new Map(
    profile.packages
      .filter((item) => !findPackage(item, library))
      .map((item) => [item.name, item]),
  );
  for (const { name, source, version } of picked.filter(isPackage)) {
    packages.set(name, { name, source, version });
  }
  return {
    ...profile,
    resources: picked.filter(isFileResource).map(({ id, scope }) => ({
      resource: id,
      scope: scopes.get(id) ?? scope,
    })),
    packages: [...packages.values()],
  };
}

/** What to change in a profile. Everything else stays as it is. */
export interface ProfileChanges {
  /** Names of library resources, or of use-cases for all that is in them. */
  add?: string[] | undefined;
  /** Like `add`. Also takes what the profile picks but the library lacks. */
  remove?: string[] | undefined;
  repoLevel?: string[] | undefined;
  userLevel?: string[] | undefined;
  set?: JsonObject | undefined;
  unset?: string[] | undefined;
  /** Replaces the whole list of models. */
  models?: string[] | undefined;
  /** Removes the list of models. */
  defaultModels?: boolean | undefined;
  /** Replaces the whole list of keys. */
  keys?: string[] | undefined;
  /** Adds plain variables, or changes them. */
  env?: Record<string, string> | undefined;
  unsetEnv?: string[] | undefined;
  /** Replaces the whole list of remote MCP servers. */
  mcpServers?: string[] | undefined;
}

/** Change a profile by name. Refuses names that match nothing. */
export function changeProfile(
  profile: Profile,
  changes: ProfileChanges,
  library: Resource[],
): Profile {
  const models = changes.defaultModels
    ? undefined
    : (changes.models ?? profile.models);
  const picked = changePicks(profile, changes, library);
  const changed = {
    ...picked,
    models,
    keys: changes.keys ?? profile.keys,
    env: changeEnv(profile, changes),
    mcpServers: changes.mcpServers ?? profile.mcpServers,
    resources: changeScopes(picked, changes, library),
    settings: changeSettings(profile, changes),
  };
  // Reading it back finds clashes and refused settings before it is saved.
  return parseProfile(profile.name, toFile(changed));
}

function changePicks(
  profile: Profile,
  { add = [], remove = [] }: ProfileChanges,
  library: Resource[],
): Profile {
  refuseBoth("--add", add, "--remove", remove);
  const unknown = add.find((name) => !matchesAny(name, library));
  if (unknown !== undefined) {
    throw new UserError(
      `The library has no resource or use-case "${unknown}". Run "rho resource list" to see what it has.`,
    );
  }
  const removable = [
    ...library,
    ...profile.resources.map(({ resource }) => toNamed(resource)),
    ...profile.packages
      .filter((item) => !findPackage(item, library))
      .map(({ name }) => ({ id: name })),
  ];
  const unmatched = remove.find((name) => !matchesAny(name, removable));
  if (unmatched !== undefined) {
    throw new UserError(
      `Neither the library nor profile "${profile.name}" has a resource or use-case "${unmatched}". Run "rho resource list" or "rho profile show ${profile.name}" to see the names.`,
    );
  }

  const added = library.filter((item) => decide(item, add, remove));
  const problem = findPickProblem(added);
  if (problem) throw new UserError(problem);

  const resources = profile.resources.filter(
    ({ resource }) => decide(toNamed(resource), add, remove) !== false,
  );
  for (const { id, scope } of added.filter(isFileResource)) {
    if (resources.some(({ resource }) => resource === id)) continue;
    resources.push({ resource: id, scope });
  }
  const packages = new Map(
    profile.packages
      .filter((item) => !removesPackage(item, add, remove, library))
      .map((item) => [item.name, item]),
  );
  for (const { name, source, version } of added.filter(isPackage)) {
    packages.set(name, { name, source, version });
  }
  return { ...profile, resources, packages: [...packages.values()] };
}

function removesPackage(
  item: PackageSource,
  add: string[],
  remove: string[],
  library: Resource[],
): boolean {
  // Two use-cases can have the same package, and either name can remove it.
  const named = library.some(
    (other) =>
      isPackage(other) &&
      other.source === item.source &&
      remove.includes(other.id),
  );
  const known = findPackage(item, library) ?? { id: item.name };
  return named || decide(known, add, remove) === false;
}

function changeScopes(
  { name, resources, packages }: Profile,
  { repoLevel = [], userLevel = [] }: ProfileChanges,
  library: Resource[],
): Profile["resources"] {
  refuseBoth("--repo-level", repoLevel, "--user-level", userLevel);
  const picked = resources.map(({ resource }) => toNamed(resource));
  for (const wanted of [...repoLevel, ...userLevel]) {
    if (matchesAny(wanted, picked)) continue;
    const isPackageName =
      library.some((item) => isPackage(item) && item.id === wanted) ||
      packages.some((item) => item.name === wanted);
    throw new UserError(
      isPackageName
        ? `${wanted} is a package, so it can't be repo-level or user-level.`
        : `Profile "${name}" doesn't pick "${wanted}", or anything in it that can be repo-level or user-level.`,
    );
  }
  return resources.map(({ resource, scope }) => {
    const repo = decide(toNamed(resource), repoLevel, userLevel);
    if (repo === undefined) return { resource, scope };
    // A whole use-case can be repo-level, and leaves these where they are.
    if (isUserOnly(keyOf(resource)) && !repoLevel.includes(resource)) {
      return { resource, scope };
    }
    return { resource, scope: repo ? "repo" : "user" };
  });
}

function changeSettings(
  { name, settings }: Profile,
  { set = {}, unset = [] }: ProfileChanges,
): JsonObject {
  refuseBoth("--set", Object.keys(set), "--unset", unset);
  const unknown = unset.find((setting) => !Object.hasOwn(settings, setting));
  if (unknown !== undefined) {
    throw new UserError(`Profile "${name}" has no setting "${unknown}".`);
  }
  const kept = Object.entries(settings).filter(([key]) => !unset.includes(key));
  return { ...Object.fromEntries(kept), ...set };
}

function changeEnv(
  { name, env: current }: Profile,
  { env = {}, unsetEnv = [] }: ProfileChanges,
): Record<string, string> {
  refuseBoth("--env", Object.keys(env), "--unset-env", unsetEnv);
  const unknown = unsetEnv.find((item) => !Object.hasOwn(current ?? {}, item));
  if (unknown !== undefined) {
    throw new UserError(`Profile "${name}" has no variable "${unknown}".`);
  }
  const kept = Object.entries(current ?? {}).filter(
    ([key]) => !unsetEnv.includes(key),
  );
  return { ...Object.fromEntries(kept), ...env };
}

/** Something that the user can name by its ID, or by its use-case. */
interface Named {
  id: string;
  useCase?: string | undefined;
}

function toNamed(id: string): Named {
  return { id, useCase: id.split("/")[0] };
}

function matchesAny(name: string, items: Named[]): boolean {
  return items.some(({ id, useCase }) => id === name || useCase === name);
}

/**
 * Whether the user said yes or no to an item, or undefined if neither. Its own
 * name wins over its use-case.
 */
function decide(
  { id, useCase }: Named,
  yes: string[],
  no: string[],
): boolean | undefined {
  for (const name of [id, useCase]) {
    if (name === undefined) continue;
    if (yes.includes(name)) return true;
    if (no.includes(name)) return false;
  }
  return undefined;
}

function refuseBoth(
  option: string,
  names: string[],
  otherOption: string,
  others: string[],
): void {
  const both = names.find((name) => others.includes(name));
  if (both === undefined) return;
  throw new UserError(`"${both}" is in both ${option} and ${otherOption}.`);
}

/** The files a profile picks. Refuses if any is missing from the library. */
export function resolveResources(
  profile: Profile,
  library: Resource[],
): { file: FileResource; scope: Scope }[] {
  const missing = missingResources(profile, library);
  if (missing.length > 0) {
    throw new UserError(
      `Profile "${profile.name}" picks resources that aren't in the library: ${missing.join(", ")}. Add them again, or run "rho profile edit ${profile.name}" to drop them.`,
    );
  }
  return profile.resources.flatMap(({ resource, scope }) => {
    const file = library.find(({ id }) => id === resource);
    return file && !isPackage(file) ? [{ file, scope }] : [];
  });
}

export function missingResources(
  profile: Profile,
  library: Resource[],
): string[] {
  const ids = new Set(library.map(({ id }) => id));
  return profile.resources
    .map(({ resource }) => resource)
    .filter((resource) => !ids.has(resource));
}

export async function saveProfile(
  libraryDir: string,
  profile: Profile,
): Promise<void> {
  const { name } = profile;
  await withHistory(libraryDir, `Save profile ${name}`, () =>
    writeJson(profileFile(libraryDir, name), toFile(profile)),
  );
}

/** What the profile's file holds. `parseProfile` reads it. */
function toFile(profile: Profile): JsonObject {
  const { name, resources, packages, models, settings } = profile;
  return {
    schemaVersion: 1,
    name,
    resources,
    packages: packages.map(({ source }) => source),
    ...(models && { models }),
    ...servicesOf(profile),
    settings,
  };
}

export async function removeProfile(
  libraryDir: string,
  name: string,
): Promise<void> {
  await withHistory(libraryDir, `Remove profile ${name}`, () =>
    rm(profileFile(libraryDir, name)),
  );
}

/** The names of the profiles that pick a resource. */
export function usersOf(resource: Resource, profiles: Profile[]): string[] {
  return profiles
    .filter((profile) =>
      isPackage(resource)
        ? profile.packages.some(({ name }) => name === resource.name)
        : profile.resources.some((item) => item.resource === resource.id),
    )
    .map(({ name }) => name);
}

/** Refuse if a profile still uses a resource that is about to be removed. */
export async function assertUnused(
  libraryDir: string,
  resource: Resource,
): Promise<void> {
  const names = usersOf(resource, await listProfiles(libraryDir));
  if (names.length > 0) {
    throw new UserError(
      `${resource.id} is still used by: ${names.join(", ")}. Remove it there first, with "rho profile edit".`,
      "in-use",
    );
  }
}
