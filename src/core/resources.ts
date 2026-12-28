import { join } from "node:path";
import { UserError } from "./errors.ts";
import { entryKind } from "./files.ts";
import { isObject, readJson } from "./json.ts";

export type Scope = "user" | "repo";

export interface ResourceType {
  name: string;
  /** Its folder in a use-case, in a project, and in Pi's own agent folder. */
  folder: string;
  /** What one looks like, for error messages. */
  shape: string;
  matches: (path: string) => Promise<boolean>;
  /** Pi keeps files of its own in this folder, so never replace all of it. */
  sharedWithPi?: boolean;
}

/** The resource types that are files. To support another one, add it here. */
export const RESOURCE_TYPES: readonly ResourceType[] = [
  {
    name: "skill",
    folder: "skills",
    shape: "a folder with a SKILL.md",
    matches: async (path) =>
      (await entryKind(join(path, "SKILL.md"))) === "file",
  },
  {
    name: "extension",
    folder: "extensions",
    shape: "a .ts or .js file, or a folder with an index.ts or index.js",
    matches: isExtension,
  },
  {
    name: "prompt",
    folder: "prompts",
    shape: "a .md file",
    matches: (path) => isFile(path, ".md"),
  },
  {
    name: "agent",
    folder: "agents",
    shape: "a .md file",
    matches: (path) => isFile(path, ".md"),
  },
  {
    name: "workflow",
    folder: "workflows",
    shape: "a .js file",
    matches: (path) => isFile(path, ".js"),
  },
  {
    name: "script",
    folder: "bin",
    shape: "a file",
    matches: (path) => isFile(path, ""),
    sharedWithPi: true,
  },
];

/** Published Pi packages are resources too, but Pi installs them itself. */
export const PACKAGE_TYPE = "package";
export const PACKAGE_FOLDER = "packages";

async function isFile(path: string, extension: string): Promise<boolean> {
  return path.endsWith(extension) && (await entryKind(path)) === "file";
}

async function isExtension(path: string): Promise<boolean> {
  if ((await isFile(path, ".ts")) || (await isFile(path, ".js"))) return true;
  for (const index of ["index.ts", "index.js"]) {
    if ((await entryKind(join(path, index))) === "file") return true;
  }
  if ((await entryKind(join(path, "package.json"))) !== "file") return false;
  const manifest = await readJson(join(path, "package.json"));
  return (
    isObject(manifest) && isObject(manifest.pi) && "extensions" in manifest.pi
  );
}

/** Use-cases and profiles. Starting with a letter keeps them unlike numbers. */
export function assertGroupName(kind: string, name: string): void {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) {
    throw new UserError(
      `"${name}" can't be a ${kind} name. Use lowercase letters, digits and dashes, starting with a letter.`,
    );
  }
}

export function isResourceName(name: string): boolean {
  return /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(name);
}

export interface PackageSource {
  /** As Pi's settings.json has it, such as `npm:@scope/name@1.2.3`. */
  source: string;
  name: string;
  version: string;
}

/** Parse a package source. Refuses any that isn't npm with an exact version. */
export function parsePackage(source: unknown): PackageSource {
  if (typeof source !== "string" || !source.startsWith("npm:")) {
    throw new UserError(
      `Package ${JSON.stringify(source)} isn't supported. Use npm:<package>@<version>.`,
    );
  }
  const match =
    /^npm:((?:@[a-z0-9~_-][a-z0-9._~-]*\/)?[a-z0-9~_-][a-z0-9._~-]*)@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(
      source,
    );
  if (!match?.[1] || !match[2]) {
    throw new UserError(
      `Package "${source}" needs an exact version, such as npm:my-package@1.2.3.`,
    );
  }
  return { source, name: match[1], version: match[2] };
}

/** Parse a list of package sources. Refuses two versions of one package. */
export function parsePackages(value: unknown): PackageSource[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new UserError("packages must be a list");
  const packages = value.map(parsePackage);
  packages.forEach(({ name }, i) => {
    if (packages.findIndex((other) => other.name === name) !== i) {
      throw new UserError(`packages lists ${name} twice`);
    }
  });
  return packages;
}

/** rho can't install an extension's npm packages, so it would fail in Pi. */
export async function assertNoDependencies(extension: string): Promise<void> {
  const manifest = await readJson(join(extension, "package.json"));
  const data = isObject(manifest) ? manifest.dependencies : undefined;
  const names = isObject(data) ? Object.keys(data) : [];
  if (names.length > 0) {
    throw new UserError(
      `The extension ${extension} needs npm packages (${names.join(", ")}), and rho can't install those yet.`,
      "npm-dependencies",
    );
  }
}
