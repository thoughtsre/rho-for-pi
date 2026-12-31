import { rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { UserError } from "./errors.ts";
import {
  entryKind,
  type FileTree,
  listFolder,
  readTree,
  sameTree,
  writeTree,
} from "./files.ts";
import { withHistory } from "./history.ts";
import { isObject, readJson, writeJson } from "./json.ts";
import { packageServer, readLocalServer } from "./local-servers.ts";
import { latestVersion } from "./npm.ts";
import { type Approve, hashTrees } from "./plan.ts";
import {
  assertGroupName,
  assertNoDependencies,
  isResourceName,
  isUserOnly,
  LOCAL_SERVER_FOLDER,
  LOCAL_SERVER_TYPE,
  PACKAGE_FOLDER,
  PACKAGE_TYPE,
  type PackageSource,
  packageSource,
  parsePackage,
  parsePackages,
  RESOURCE_TYPES,
  type ResourceType,
  type Scope,
  USER_ONLY,
  unpinnedName,
} from "./resources.ts";
import { assertLocalServerName } from "./service-names.ts";

interface ResourceBase {
  /** Its path in the library, such as `coding/skills/commit`. */
  id: string;
  useCase: string;
  /** The name of its resource type, or "package". */
  type: string;
  name: string;
}

export interface FileResource extends ResourceBase {
  /** The folder for its type. */
  folder: string;
  path: string;
  /** Where profiles put it unless they say otherwise. */
  scope: Scope;
}

export interface PackageResource extends ResourceBase {
  type: typeof PACKAGE_TYPE;
  source: string;
  version: string;
}

export type Resource = FileResource | PackageResource;

export function isPackage(resource: Resource): resource is PackageResource {
  return resource.type === PACKAGE_TYPE;
}

export function isFileResource(resource: Resource): resource is FileResource {
  return !isPackage(resource);
}

interface UseCase {
  packages: PackageSource[];
  /** Resources for the repo's own .pi/, as `skills/<name>`. */
  repoLevel: string[];
}

/** Every resource in the library, grouped by use-case and type. */
export async function readLibrary(libraryDir: string): Promise<Resource[]> {
  const root = join(libraryDir, "use-cases");
  const resources: Resource[] = [];
  for (const useCase of await listFolder(root)) {
    const { packages, repoLevel } = await readUseCase(libraryDir, useCase);
    for (const type of RESOURCE_TYPES) {
      for (const name of await listFolder(join(root, useCase, type.folder))) {
        const key = `${type.folder}/${name}`;
        const path = join(root, useCase, key);
        if (!(await type.matches(path))) continue;
        resources.push({
          id: `${useCase}/${key}`,
          useCase,
          type: type.name,
          name,
          folder: type.folder,
          path,
          scope: repoLevel.includes(key) ? "repo" : "user",
        });
      }
    }
    for (const { source, name, version } of packages) {
      const id = `${useCase}/${PACKAGE_FOLDER}/${name}`;
      const type = PACKAGE_TYPE;
      resources.push({ id, useCase, type, name, source, version });
    }
  }
  return resources;
}

export interface AddOptions {
  libraryDir: string;
  /** Files, folders and npm packages. Paths are relative to `cwd`. */
  sources: string[];
  cwd: string;
  useCase?: string | undefined;
  /**
   * The type of a single resource, if its path doesn't show it. An extension can
   * be a package too.
   */
  type?: string | undefined;
  /** What to call a local MCP server from a package. */
  name?: string | undefined;
  /** The variables of the API keys that this server reads. */
  keys?: string[] | undefined;
  /** Keep the library's resources where they differ, without asking. */
  keepExisting?: boolean | undefined;
  confirm: (question: string) => Promise<boolean>;
  approve?: Approve | undefined;
}

export interface AddResult {
  added: string[];
  replaced: string[];
  unchanged: string[];
  /** Resources that differ, but that the user chose not to replace. */
  kept: string[];
  /** Parts of an imported folder that rho didn't read, and why. */
  skipped: string[];
  /** The versions of the packages that were added or replaced, by resource. */
  versions: Map<string, string>;
}

/** Something to put in the library: a tree of files, or a package. */
type Incoming =
  | { key: string; useCase: string; tree: FileTree; scope?: Scope }
  | IncomingPackage;

interface IncomingPackage {
  key: string;
  useCase: string;
  package: PackageSource;
  /** The user gave no version, so this is npm's current one. */
  lookedUp?: boolean;
}

/** The options that say how to read a source. */
type SourceOptions = Pick<
  AddOptions,
  "cwd" | "useCase" | "type" | "name" | "keys"
>;

/** Refuse a source that can't be added, without adding it. */
export async function assertCanAdd(
  source: string,
  options: SourceOptions,
): Promise<void> {
  await readSource(source, options, []);
}

/** Copy resources into the library. Nothing is written if one is refused. */
export async function addResources(options: AddOptions): Promise<AddResult> {
  const { libraryDir } = options;
  const skipped: string[] = [];
  const incoming: Incoming[] = [];
  for (const source of options.sources) {
    incoming.push(...(await readSource(source, options, skipped)));
  }
  const ids = incoming.map(idOf);
  // macOS doesn't tell file names apart by case.
  const lowerCase = ids.map((id) => id.toLowerCase());
  const repeated = ids.find(
    (_, i) => lowerCase.indexOf(lowerCase[i] ?? "") !== i,
  );
  if (repeated) throw new UserError(`${repeated} comes from two places.`);

  const current = new Map<string, Resource>();
  for (const item of await readLibrary(libraryDir)) {
    current.set(item.id, item);
    const id = ids[lowerCase.indexOf(item.id.toLowerCase())];
    if (id && id !== item.id) {
      throw new UserError(
        `The library already has ${item.id}, which differs from ${id} only in upper and lower case.`,
      );
    }
  }
  const added: Incoming[] = [];
  const changed: Incoming[] = [];
  const unchanged: Incoming[] = [];
  for (const item of incoming) {
    const existing = current.get(idOf(item));
    if (!existing) added.push(item);
    else if (await isSame(item, existing)) unchanged.push(item);
    else changed.push(item);
  }
  // A changed one is in the next question, with its version.
  const lookedUp = added.filter(isPackageItem).filter((item) => item.lookedUp);
  if (
    lookedUp.length > 0 &&
    !(await options.confirm(versionQuestion(lookedUp)))
  ) {
    return {
      ...{ added: [], replaced: [], unchanged: [], kept: [], skipped },
      versions: new Map(),
    };
  }
  const replace =
    changed.length > 0 &&
    !options.keepExisting &&
    (await options.confirm(
      `These are already in the library, but differ:\n${bullets(changed.map(describe))}\nReplace them?`,
    ));
  const accepted = replace ? [...added, ...changed] : added;
  const packages = accepted.filter(isPackageItem);
  const result = {
    added: added.map(idOf),
    replaced: replace ? changed.map(idOf) : [],
    unchanged: unchanged.map(idOf),
    kept: replace ? [] : changed.map(idOf),
    skipped,
    versions: new Map(
      packages.map((item) => [idOf(item), item.package.version]),
    ),
  };
  await options.approve?.({
    kind: "addResources",
    adds: result.added,
    replaces: result.replaced,
    keeps: result.kept,
    unchanged: result.unchanged,
    packages: packages.map((item) => item.package.source),
    skipped,
    contents: hashTrees(
      accepted.map((item) => [
        // A package's source, or the scope that a folder asks for.
        `${idOf(item)} ${"package" in item ? item.package.source : item.scope}`,
        "package" in item ? new Map() : item.tree,
      ]),
    ),
  });
  if (accepted.length > 0) {
    const [first, ...rest] = accepted.map(idOf);
    const what = rest.length > 0 ? `${accepted.length} resources` : first;
    await withHistory(libraryDir, `Add ${what}`, () =>
      write(libraryDir, accepted),
    );
  }
  return result;
}

/** Remove a resource. Check first that no profile uses it. */
export async function removeResource(
  libraryDir: string,
  resource: Resource,
): Promise<void> {
  await withHistory(libraryDir, `Remove ${resource.id}`, async () => {
    if (!isPackage(resource)) await rm(resource.path, { recursive: true });
    await changeUseCase(libraryDir, resource.useCase, (useCase) => {
      if (isPackage(resource)) removePackage(useCase, resource.name);
      else removeRepoLevel(useCase, `${resource.folder}/${resource.name}`);
    });
  });
}

function idOf({ useCase, key }: Incoming): string {
  return `${useCase}/${key}`;
}

function isPackageItem(item: Incoming): item is IncomingPackage {
  return "package" in item;
}

/** A package's new version matters as much as its name. */
function describe(item: Incoming): string {
  return isPackageItem(item)
    ? `${idOf(item)} (new version: ${item.package.version})`
    : idOf(item);
}

function versionQuestion(items: IncomingPackage[]): string {
  const [first, ...others] = items.map((item) => item.package);
  if (first && others.length === 0) {
    return `npm's current version of ${first.name} is ${first.version}. Add it?`;
  }
  const lines = items.map(({ package: { name, version } }) => {
    return `${name} ${version}`;
  });
  return `These are npm's current versions:\n${bullets(lines)}\nAdd them?`;
}

export function bullets(lines: string[]): string {
  return lines.map((line) => `  ${line}`).join("\n");
}

async function isSame(item: Incoming, existing: Resource): Promise<boolean> {
  if (isPackage(existing)) {
    return "package" in item && item.package.source === existing.source;
  }
  if ("package" in item) return false;
  if (item.scope && item.scope !== existing.scope) return false;
  return sameTree(item.tree, await readTree(existing.path));
}

async function write(libraryDir: string, items: Incoming[]): Promise<void> {
  for (const item of items) {
    if (!("package" in item)) {
      const path = join(libraryDir, "use-cases", item.useCase, item.key);
      await rm(path, { recursive: true, force: true });
      await writeTree(path, item.tree);
    }
    await changeUseCase(libraryDir, item.useCase, (useCase) => {
      if ("package" in item) {
        removePackage(useCase, item.package.name);
        useCase.packages.push(item.package);
      } else if (item.scope) {
        removeRepoLevel(useCase, item.key);
        if (item.scope === "repo") useCase.repoLevel.push(item.key);
      }
    });
  }
}

function removePackage(useCase: UseCase, name: string): void {
  useCase.packages = useCase.packages.filter((item) => item.name !== name);
}

function removeRepoLevel(useCase: UseCase, key: string): void {
  useCase.repoLevel = useCase.repoLevel.filter((item) => item !== key);
}

function useCaseFile(libraryDir: string, useCase: string): string {
  return join(libraryDir, "use-cases", useCase, "use-case.json");
}

async function readUseCase(libraryDir: string, name: string): Promise<UseCase> {
  const file = useCaseFile(libraryDir, name);
  const data = await readJson(file);
  if (data === undefined) return { packages: [], repoLevel: [] };
  if (!isObject(data) || data.schemaVersion !== 1) {
    throw new UserError(`${file}: schemaVersion must be 1`);
  }
  const { repoLevel = [] } = data;
  if (
    !Array.isArray(repoLevel) ||
    !repoLevel.every((key) => typeof key === "string")
  ) {
    throw new UserError(`${file}: repoLevel must be a list of paths`);
  }
  const wrong = repoLevel.find(isUserOnly);
  if (wrong) throw new UserError(`${file}: ${wrong} ${USER_ONLY}`);
  try {
    return { packages: parsePackages(data.packages), repoLevel };
  } catch (error) {
    throw new UserError(`${file}: ${(error as Error).message}`);
  }
}

async function changeUseCase(
  libraryDir: string,
  name: string,
  change: (useCase: UseCase) => void,
): Promise<void> {
  const useCase = await readUseCase(libraryDir, name);
  change(useCase);
  await writeJson(useCaseFile(libraryDir, name), {
    schemaVersion: 1,
    packages: useCase.packages.map(({ source }) => source).sort(),
    repoLevel: useCase.repoLevel.sort(),
  });
}

async function readSource(
  source: string,
  options: SourceOptions,
  skipped: string[],
): Promise<Incoming[]> {
  const { useCase } = options;
  if (useCase) assertGroupName("use-case", useCase);
  if (options.type === LOCAL_SERVER_TYPE && source.startsWith("npm:")) {
    return [readPackageServer(source, options)];
  }
  if (options.name !== undefined || options.keys) {
    throw new UserError(
      `--name and --keys are only for a local MCP server from a package: npm:<package>@<version> --type ${LOCAL_SERVER_TYPE}.`,
    );
  }
  const path = resolve(options.cwd, source);
  const kind = await entryKind(path);
  const wanted = packageSource(source, options.type);
  // Text without npm: can be a path too, unless the user said it's a package.
  if (wanted && (wanted === source || options.type === PACKAGE_TYPE || !kind)) {
    return [await readPackage(wanted, options)];
  }
  if (!kind) {
    throw new UserError(
      `${path} doesn't exist.${suggestPackage(source, options.type)}`,
    );
  }
  await refuseSymlink(path);
  const type = await findType(path, options.type);
  if (!type) {
    if (!(await isUseCaseFolder(path))) {
      throw new UserError(
        `rho can't tell what ${path} is. If it is one resource, give its type with --type (${typeNames()}). A use-case folder needs one of these inside it, or inside its common/ or pi/ folder: ${RESOURCE_TYPES.map(({ folder }) => folder).join(", ")}.`,
      );
    }
    const name = useCase ?? basename(path);
    assertGroupName("use-case", name);
    return readUseCaseFolder(path, name, skipped);
  }
  await assertUsable(type, path);
  return [
    {
      key: resourceKey(type, path),
      useCase: needUseCase(source, useCase),
      tree: await readTree(path),
    },
  ];
}

/** Refuse a resource that wouldn't work in Pi, or isn't safe to give it. */
async function assertUsable(type: ResourceType, path: string): Promise<void> {
  if (type.name === "extension") await assertNoDependencies(path);
  if (type.merged) await readLocalServer(path);
}

/** Write the file of a local MCP server that is an npm package. */
function readPackageServer(
  source: string,
  { useCase, name, keys = [] }: SourceOptions,
): Incoming {
  if (name === undefined) {
    throw new UserError(
      `Say what to call the server from ${source}, with --name <name>.`,
    );
  }
  assertLocalServerName(name);
  const server = packageServer(parsePackage(source), keys);
  const data = Buffer.from(`${JSON.stringify(server, null, 2)}\n`);
  return {
    key: `${LOCAL_SERVER_FOLDER}/${name}.json`,
    useCase: needUseCase(source, useCase),
    tree: new Map([["", { data, executable: false }]]),
  };
}

async function readPackage(
  source: string,
  { type, useCase }: Pick<AddOptions, "useCase" | "type">,
): Promise<IncomingPackage> {
  const name = unpinnedName(source);
  // Refuse what is wrong before asking npm.
  if (name === undefined) parsePackage(source);
  if (type && type !== PACKAGE_TYPE && type !== "extension") {
    throw new UserError(`${source} is a package, not ${article(type)}.`);
  }
  const group = needUseCase(source, useCase);
  const lookedUp = name !== undefined;
  const found = lookedUp ? await latestVersion(name) : parsePackage(source);
  return {
    key: `${PACKAGE_FOLDER}/${found.name}`,
    useCase: group,
    package: found,
    lookedUp,
  };
}

/** What to type instead, if a missing path could be the name of a package. */
function suggestPackage(source: string, type: string | undefined): string {
  const isName = unpinnedName(`npm:${source}`) !== undefined;
  const isFile = /\.(ts|js|md)$/.test(source);
  if (!isName || isFile || (type && type !== "extension")) return "";
  return ` For a package on npm, use npm:${source}.`;
}

function typeNames(): string {
  return RESOURCE_TYPES.map(({ name }) => name).join(", ");
}

function needUseCase(source: string, useCase: string | undefined): string {
  if (useCase) return useCase;
  throw new UserError(
    `Say which use-case ${source} belongs to, with --use-case <name>.`,
  );
}

function resourceKey(type: ResourceType, path: string): string {
  const name = basename(path);
  if (!isResourceName(name)) {
    throw new UserError(
      `"${name}" can't be a resource name. Use letters, digits, dots, dashes and underscores.`,
    );
  }
  return `${type.folder}/${name}`;
}

/** The type of a single resource, or undefined if it isn't clear. */
async function findType(
  path: string,
  typeName: string | undefined,
): Promise<ResourceType | undefined> {
  if (typeName) {
    const type = RESOURCE_TYPES.find(({ name }) => name === typeName);
    if (!type) {
      throw new UserError(
        `There is no resource type "${typeName}". Use one of: ${typeNames()}, ${PACKAGE_TYPE}.`,
      );
    }
    if (!(await type.matches(path))) {
      throw new UserError(
        `${path} isn't ${article(type.name)}, which is ${type.shape}.`,
      );
    }
    return type;
  }
  // A file's folder shows its type, because many types are .md or .js files.
  const parent = basename(resolve(path, ".."));
  const folderType = RESOURCE_TYPES.find(({ folder }) => folder === parent);
  if (folderType && (await folderType.matches(path))) return folderType;
  if ((await entryKind(path)) !== "folder") return undefined;
  for (const type of RESOURCE_TYPES) {
    if (await type.matches(path)) return type;
  }
  return undefined;
}

function article(name: string): string {
  return /^([aeiou]|mcp)/.test(name) ? `an ${name}` : `a ${name}`;
}

async function refuseSymlink(path: string): Promise<void> {
  if ((await entryKind(path)) === "symlink") await readTree(path);
}

/** Where a use-case folder keeps its resource folders. "" is the folder itself. */
const USE_CASE_ROOTS = ["", "common", "pi"];

async function isUseCaseFolder(folder: string): Promise<boolean> {
  const signs = RESOURCE_TYPES.map((type) => type.folder);
  for (const root of USE_CASE_ROOTS) {
    for (const sign of signs) {
      if (await entryKind(join(folder, root, sign))) return true;
    }
  }
  return (await entryKind(join(folder, "pi", "extensions.json"))) === "file";
}

/** Read a folder that groups resources like the library does. */
async function readUseCaseFolder(
  folder: string,
  useCase: string,
  skipped: string[],
): Promise<Incoming[]> {
  const incoming: Incoming[] = [];
  const shown = (path: string) => join(basename(folder), path);
  const repoLevel = await readJson(join(folder, "repo-level.json"));
  const scopes = isObject(repoLevel) ? (repoLevel.repo_level ?? {}) : undefined;
  for (const root of USE_CASE_ROOTS) {
    await refuseSymlink(join(folder, root));
    const listed = isObject(scopes) ? scopes[root] : undefined;
    const repoKeys = Array.isArray(listed) ? listed : [];
    for (const part of await listFolder(join(folder, root))) {
      const type = RESOURCE_TYPES.find((type) => type.folder === part);
      const place = join(root, part);
      if (!type) {
        if (!["common", "pi", "repo-level.json", PI_PACKAGES].includes(place)) {
          skipped.push(`${shown(place)}: not a resource folder`);
        }
        continue;
      }
      await refuseSymlink(join(folder, place));
      for (const name of await listFolder(join(folder, place))) {
        const path = join(folder, place, name);
        await refuseSymlink(path);
        const problem = await findProblem(type, path);
        if (problem) {
          skipped.push(`${shown(join(place, name))}: ${problem}`);
          continue;
        }
        const key = resourceKey(type, path);
        const tree = await readTree(path);
        const isRepoLevel = repoKeys.includes(key);
        if (isRepoLevel && isUserOnly(key)) {
          skipped.push(`${shown(join(place, name))}: ${USER_ONLY}`);
          continue;
        }
        const scope = isRepoLevel ? "repo" : "user";
        // Without a repo-level.json, the library keeps the scope it has.
        incoming.push({ key, useCase, tree, ...(scopes && { scope }) });
      }
    }
  }
  incoming.push(...(await readPiPackages(folder, useCase, skipped)));
  return incoming;
}

async function findProblem(
  type: ResourceType,
  path: string,
): Promise<string | undefined> {
  if (!(await type.matches(path))) return `not ${type.shape}`;
  try {
    resourceKey(type, path);
    await assertUsable(type, path);
    return undefined;
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    return error.message;
  }
}

const PI_PACKAGES = join("pi", "extensions.json");

async function readPiPackages(
  folder: string,
  useCase: string,
  skipped: string[],
): Promise<Incoming[]> {
  const data = await readJson(join(folder, PI_PACKAGES));
  const packages = isObject(data) ? data.packages : undefined;
  const incoming: Incoming[] = [];
  for (const source of Array.isArray(packages) ? packages : []) {
    try {
      const parsed = parsePackage(source);
      const key = `${PACKAGE_FOLDER}/${parsed.name}`;
      incoming.push({ key, useCase, package: parsed });
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      skipped.push(`${join(basename(folder), PI_PACKAGES)}: ${error.message}`);
    }
  }
  return incoming;
}
