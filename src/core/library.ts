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
import { type Approve, hashTrees } from "./plan.ts";
import {
  assertGroupName,
  assertNoDependencies,
  isResourceName,
  PACKAGE_FOLDER,
  PACKAGE_TYPE,
  type PackageSource,
  parsePackage,
  parsePackages,
  RESOURCE_TYPES,
  type ResourceType,
  type Scope,
} from "./resources.ts";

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
  /** Files, folders and `npm:` packages. Paths are relative to `cwd`. */
  sources: string[];
  cwd: string;
  useCase?: string | undefined;
  /** The type of a single resource, if its path doesn't show it. */
  type?: string | undefined;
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
}

/** Something to put in the library: a tree of files, or a package. */
type Incoming =
  | { key: string; useCase: string; tree: FileTree; scope?: Scope }
  | { key: string; useCase: string; package: PackageSource };

/** Refuse a source that can't be added, without adding it. */
export async function assertCanAdd(
  source: string,
  options: Pick<AddOptions, "cwd" | "useCase" | "type">,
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
  const replace =
    changed.length > 0 &&
    !options.keepExisting &&
    (await options.confirm(
      `These are already in the library, but differ:\n${bullets(changed.map(idOf))}\nReplace them?`,
    ));
  const accepted = replace ? [...added, ...changed] : added;
  const result = {
    added: added.map(idOf),
    replaced: replace ? changed.map(idOf) : [],
    unchanged: unchanged.map(idOf),
    kept: replace ? [] : changed.map(idOf),
    skipped,
  };
  await options.approve?.({
    kind: "addResources",
    adds: result.added,
    replaces: result.replaced,
    keeps: result.kept,
    unchanged: result.unchanged,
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
  options: Pick<AddOptions, "cwd" | "useCase" | "type">,
  skipped: string[],
): Promise<Incoming[]> {
  const { useCase } = options;
  if (useCase) assertGroupName("use-case", useCase);
  if (/^(npm|git|https?|ssh):/.test(source)) {
    const parsed = parsePackage(source);
    if (options.type && options.type !== PACKAGE_TYPE) {
      throw new UserError(`${source} is a package, not a ${options.type}.`);
    }
    const key = `${PACKAGE_FOLDER}/${parsed.name}`;
    return [{ key, useCase: needUseCase(source, useCase), package: parsed }];
  }
  const path = resolve(options.cwd, source);
  const kind = await entryKind(path);
  if (!kind) throw new UserError(`${path} doesn't exist.`);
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
  if (type.name === "extension") await assertNoDependencies(path);
  return [
    {
      key: resourceKey(type, path),
      useCase: needUseCase(source, useCase),
      tree: await readTree(path),
    },
  ];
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
        `There is no resource type "${typeName}". Use one of: ${typeNames()}.`,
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
  return /^[aeiou]/.test(name) ? `an ${name}` : `a ${name}`;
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
        const scope = repoKeys.includes(key) ? "repo" : "user";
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
    if (type.name === "extension") await assertNoDependencies(path);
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
