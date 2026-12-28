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
import {
  assertGroupName,
  isResourceName,
  PACKAGE_FOLDER,
  type PackageSource,
  parsePackages,
  RESOURCE_TYPES,
  type Scope,
} from "./resources.ts";
import { parseSettings } from "./settings.ts";

export interface Profile {
  name: string;
  /** The files it picks. */
  resources: { resource: string; scope: Scope }[];
  packages: PackageSource[];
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
  const known = ["schemaVersion", "name", "resources", "packages", "settings"];
  const unknown = Object.keys(data).find((key) => !known.includes(key));
  if (unknown) throw new UserError(`there is no field "${unknown}"`);
  const { resources = [] } = data;
  if (!Array.isArray(resources)) {
    throw new UserError("resources must be a list");
  }
  const profile = {
    name,
    resources: resources.map(parseEntry),
    packages: parsePackages(data.packages),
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
  return { resource, scope };
}

/** Two resources of one type can't share a name, because Pi has one folder. */
function findClash(ids: string[]): string | undefined {
  const seen = new Map<string, string>();
  for (const id of ids) {
    // macOS doesn't tell file names apart by case.
    const key = id.slice(id.indexOf("/") + 1).toLowerCase();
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
  const { name, resources, packages, settings } = profile;
  await withHistory(libraryDir, `Save profile ${name}`, async () => {
    await writeJson(profileFile(libraryDir, name), {
      schemaVersion: 1,
      name,
      resources,
      packages: packages.map(({ source }) => source),
      settings,
    });
  });
}

export async function removeProfile(
  libraryDir: string,
  name: string,
): Promise<void> {
  await withHistory(libraryDir, `Remove profile ${name}`, () =>
    rm(profileFile(libraryDir, name)),
  );
}

/** Refuse if a profile still uses a resource that is about to be removed. */
export async function assertUnused(
  libraryDir: string,
  resource: Resource,
): Promise<void> {
  const users = (await listProfiles(libraryDir)).filter((profile) =>
    isPackage(resource)
      ? profile.packages.some(({ name }) => name === resource.name)
      : profile.resources.some((item) => item.resource === resource.id),
  );
  if (users.length > 0) {
    const names = users.map(({ name }) => name).join(", ");
    throw new UserError(
      `${resource.id} is still used by: ${names}. Remove it there first, with "rho profile edit".`,
    );
  }
}
