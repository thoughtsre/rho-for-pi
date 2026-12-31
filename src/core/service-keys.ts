import { UserError } from "./errors.ts";
import { isObject, readJson, writeJson } from "./json.ts";
import { isServicePlaceholder } from "./model-keys.ts";
import type { Provider } from "./models.ts";
import { listProfiles } from "./profile.ts";
import { listProjects } from "./project.ts";
import { assertKeyName } from "./services.ts";

/** An API key for something other than a model. `sbx` holds the key itself. */
export interface ServiceKey {
  /** The variable that programs in the sandbox read. */
  name: string;
  /** What the variable has there. `sbx` replaces it with the key. */
  placeholder: string;
  /** The only hosts that `sbx` sends the key to. Can have wildcards. */
  hosts: string[];
  /** The request header, if it isn't one that `sbx` replaces by default. */
  header?: string | undefined;
}

/** Read keys.json, in order of name. There are none without the file. */
export async function readServiceKeys(file: string): Promise<ServiceKey[]> {
  const data = await readJson(file);
  if (data === undefined) return [];
  try {
    if (!isObject(data) || data.schemaVersion !== 1) {
      throw new UserError("schemaVersion must be 1");
    }
    if (!Array.isArray(data.keys)) throw new UserError("keys must be a list");
    const keys = data.keys.map(parseServiceKey);
    keys.forEach(({ name }, i) => {
      if (keys.findIndex((other) => other.name === name) !== i) {
        throw new UserError(`${name} is there twice`);
      }
    });
    return keys;
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    throw new UserError(`${file}: ${error.message}`);
  }
}

function parseServiceKey(value: unknown): ServiceKey {
  const { name, placeholder, hosts, header, ...rest } = isObject(value)
    ? value
    : {};
  if (typeof name !== "string") throw new UserError("a key needs a name");
  assertKeyName(name);
  // Don't repeat the text, in case someone put the real key there.
  if (!isServicePlaceholder(placeholder)) {
    throw new UserError(
      `the placeholder of ${name} isn't one that rho made. Remove the entry, and use "rho key add". Never put a real key here.`,
    );
  }
  const unknown = Object.keys(rest)[0];
  if (unknown) throw new UserError(`${name} can't have a field "${unknown}"`);
  if (!Array.isArray(hosts) || hosts.length === 0) {
    throw new UserError(`${name} needs a list of hosts`);
  }
  return {
    name,
    placeholder,
    hosts: hosts.map(parseKeyHost),
    ...(header !== undefined && { header: parseHeader(header) }),
  };
}

/** Check a host for a key. Resolves to how `sbx` writes it. */
export function parseKeyHost(value: unknown): string {
  const host = typeof value === "string" ? value.toLowerCase() : "";
  const label = "[a-z0-9]([a-z0-9-]*[a-z0-9])?";
  if (!new RegExp(`^(\\*\\*?\\.)?${label}(\\.${label})+$`).test(host)) {
    const what = JSON.stringify(value);
    throw new UserError(
      /^[*.]*(\.[a-z0-9-]+)?$/.test(host) && host.includes("*")
        ? `${what} covers too many hosts for a key. Name the service's own domain, such as *.example.com.`
        : `${what} can't be the host of a key. Use a name such as api.example.com or *.example.com, without https://, a port or a path.`,
    );
  }
  return host;
}

export function parseHeader(value: unknown): string {
  if (typeof value === "string" && /^[A-Za-z0-9-]+$/.test(value)) return value;
  throw new UserError(
    `${JSON.stringify(value)} can't be the name of a header. Use one such as X-Service-Key.`,
  );
}

/** Whether a key's host, which can have a wildcard, covers a host. */
function covers(pattern: string, host: string): boolean {
  const [, stars, domain] = /^(\*\*?)\.(.*)$/.exec(pattern) ?? [];
  if (domain === undefined) return pattern === host;
  if (!host.endsWith(`.${domain}`)) return false;
  const rest = host.slice(0, -domain.length - 1);
  return stars === "**" || !rest.includes(".");
}

/**
 * Refuse a host whose key is a model's. A project may use that server only if
 * it lists the server's models.
 */
export function assertNotModelHost(
  hosts: string[],
  providers: Provider[],
): void {
  const keyed = [
    "api.openai.com",
    ...providers
      .filter(({ needsKey }) => needsKey)
      .map(({ host }) => host.replace(/:\d+$/, "")),
  ];
  const found = keyed.find((host) => hosts.some((item) => covers(item, host)));
  if (found === undefined) return;
  throw new UserError(
    `${found} is a model server, so rho manages its key in another way. Use "rho model add" and "rho key set".`,
  );
}

/** Record a key, or replace the one with this name. */
export async function saveServiceKey(
  file: string,
  key: ServiceKey,
): Promise<void> {
  const others = (await readServiceKeys(file)).filter(
    ({ name }) => name !== key.name,
  );
  await writeKeys(file, [...others, key]);
}

export async function removeServiceKey(
  file: string,
  name: string,
): Promise<void> {
  const keys = await readServiceKeys(file);
  await writeKeys(
    file,
    keys.filter((key) => key.name !== name),
  );
}

async function writeKeys(file: string, keys: ServiceKey[]): Promise<void> {
  const sorted = keys.toSorted((a, b) => (a.name < b.name ? -1 : 1));
  await writeJson(file, { schemaVersion: 1, keys: sorted }, 0o600);
}

/** The keys that a project lists. Refuses one that keys.json doesn't have. */
export async function selectServiceKeys(
  file: string,
  names: string[] = [],
): Promise<ServiceKey[]> {
  if (names.length === 0) return [];
  const keys = await readServiceKeys(file);
  const missing = names.filter((name) => !keys.some((k) => k.name === name));
  if (missing.length > 0) {
    throw new UserError(
      `This project uses keys that rho doesn't have: ${missing.join(", ")}. Add each one with "rho key add <name> --host <host>", or change the profile and apply it again with "rho init --reset".`,
      "unknown-key",
    );
  }
  return keys.filter(({ name }) => names.includes(name));
}

/** The variables that Pi gets: a project's plain ones, and the placeholders. */
export function variablesOf(
  keys: ServiceKey[],
  env: Record<string, string> = {},
): Record<string, string> {
  return {
    ...env,
    ...Object.fromEntries(keys.map((key) => [key.name, key.placeholder])),
  };
}

/** The names of what lists a key. */
export interface KeyUsers {
  profiles: string[];
  /** The IDs of projects. */
  projects: string[];
}

export async function keyUsers(
  { libraryDir, projectsDir }: { libraryDir: string; projectsDir: string },
  name: string,
): Promise<KeyUsers> {
  const lists = ({ keys }: { keys?: string[] | undefined }) =>
    keys?.includes(name) ?? false;
  return {
    profiles: (await listProfiles(libraryDir)).filter(lists).map((p) => p.name),
    projects: (await listProjects(projectsDir)).filter(lists).map((p) => p.id),
  };
}
