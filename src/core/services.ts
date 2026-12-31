import { UserError } from "./errors.ts";
import { isObject, type JsonObject } from "./json.ts";

/** What a profile or project gives Pi besides resources, settings and models. */
export interface Services {
  /** The variables of the API keys in keys.json that it may use. */
  keys?: string[] | undefined;
  /** Variables with plain values. */
  env?: Record<string, string> | undefined;
  /** The names of the remote MCP servers in `sbx` that it may use. */
  mcpServers?: string[] | undefined;
}

/** The fields of `Services`, as a file has them. */
export const SERVICE_FIELDS = ["keys", "env", "mcpServers"];

/** Variables that the sandbox or rho needs as they are. */
const RESERVED = /^(PATH|HOME|PI_CODING_AGENT_.*|.*_PROXY)$/i;

/** Names that say that the value is a secret. */
const SECRET =
  /(^|_)(KEY|PAT|AUTH|CREDENTIALS?)$|API_?KEY$|TOKEN$|SECRET|PASSW(OR)?D/i;

/** Read the fields that the data has. Leaves out those that are empty. */
export function parseServices(data: JsonObject): Services {
  const keys = parseNames("keys", data.keys, assertKeyName);
  const env = parseEnv(data.env);
  const mcpServers = parseNames("mcpServers", data.mcpServers, assertServer);
  const both = keys.find((name) => Object.hasOwn(env, name));
  if (both) throw new UserError(`${both} is in both keys and env.`);
  return {
    ...(keys.length > 0 && { keys }),
    ...(Object.keys(env).length > 0 && { env }),
    ...(mcpServers.length > 0 && { mcpServers }),
  };
}

/** The same fields, without anything else that the object has. */
export function servicesOf({ keys, env, mcpServers }: Services): Services {
  return {
    ...(keys && { keys }),
    ...(env && { env }),
    ...(mcpServers && { mcpServers }),
  };
}

function parseNames(
  field: string,
  value: unknown,
  check: (name: string) => void,
): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new UserError(`${field} must be a list`);
  for (const [i, name] of value.entries()) {
    if (typeof name !== "string") {
      throw new UserError(`${field} must be a list of names`);
    }
    check(name);
    if (value.indexOf(name) !== i) {
      throw new UserError(`${field} lists ${name} twice`);
    }
  }
  return value;
}

/** Refuse a name that an API key's variable can't have. */
export function assertKeyName(name: string): void {
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) {
    throw new UserError(
      `${JSON.stringify(name)} can't be the name of a key. Use the variable that programs read, such as FIRECRAWL_API_KEY.`,
    );
  }
  assertNotReserved(name);
}

/** Refuse text that `sbx` could take for an option. */
function assertServer(name: string): void {
  if (/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) return;
  throw new UserError(
    `${JSON.stringify(name)} can't be the name of an MCP server.`,
  );
}

function parseEnv(value: unknown): Record<string, string> {
  if (value === undefined) return {};
  if (!isObject(value)) throw new UserError("env must be an object");
  for (const [name, text] of Object.entries(value)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      throw new UserError(
        `${JSON.stringify(name)} can't be the name of a variable. Use letters, digits and underscores.`,
      );
    }
    assertNotReserved(name);
    if (looksSecret(name)) {
      throw new UserError(
        `env can't include ${name}, because it looks like a key, and Git keeps the history of profiles. Use "rho key add ${name.toUpperCase()} --host <host>" instead.`,
      );
    }
    if (typeof text !== "string" || /\p{Cc}/u.test(text)) {
      throw new UserError(
        `The value of ${name} in env must be one line of text`,
      );
    }
  }
  return value as Record<string, string>;
}

function assertNotReserved(name: string): void {
  if (!RESERVED.test(name)) return;
  throw new UserError(`rho can't set ${name}, because the sandbox needs it.`);
}

/** Whether a variable's value is probably a key or password. */
export function looksSecret(name: string): boolean {
  return SECRET.test(name);
}

/** Parse variables from the command line, such as `LOG_LEVEL=debug`. */
export function parseEnvArgs(args: string[]): Record<string, string> {
  return Object.fromEntries(
    args.map((arg) => {
      const equals = arg.indexOf("=");
      if (equals < 1) {
        throw new UserError(
          `"${arg}" needs a variable and a value, such as LOG_LEVEL=debug.`,
        );
      }
      return [arg.slice(0, equals), arg.slice(equals + 1)];
    }),
  );
}

/** Each one's value, by what a plan calls it, such as `keys/LINEAR_API_KEY`. */
export function serviceEntries({
  keys,
  env,
  mcpServers,
}: Services): Map<string, string> {
  return new Map([
    ...(keys ?? []).map((name) => [`keys/${name}`, ""] as const),
    ...Object.entries(env ?? {}).map(
      ([name, value]) => [`env/${name}`, value] as const,
    ),
    ...(mcpServers ?? []).map((name) => [`mcpServers/${name}`, ""] as const),
  ]);
}

/** Add services to those that are there. The added ones win. */
export function mergeServices(current: Services, added: Services): Services {
  // One name can't be both a key and a plain variable.
  const isKey = (name: string) => added.keys?.includes(name);
  const isPlain = (name: string) => Object.hasOwn(added.env ?? {}, name);
  const keys = (current.keys ?? []).filter((name) => !isPlain(name));
  const env = Object.entries(current.env ?? {}).filter(
    ([name]) => !isKey(name),
  );
  return parseServices({
    keys: [...new Set([...keys, ...(added.keys ?? [])])],
    env: { ...Object.fromEntries(env), ...added.env },
    mcpServers: [
      ...new Set([...(current.mcpServers ?? []), ...(added.mcpServers ?? [])]),
    ],
  });
}
