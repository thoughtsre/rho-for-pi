import { UserError } from "./errors.ts";
import type { Provider } from "./models.ts";

/** What models.json has as the key of a provider whose real key `sbx` holds. */
const PREFIX = "sbx-";

/** What the placeholder of a key for another service starts with. */
const SERVICE_PREFIX = "sbx-rho-";

export const OPENAI_URL = "https://api.openai.com/v1";

/** The `host:port` of the only server whose key `sbx` knows how to add. */
const OPENAI_HOST = "api.openai.com:443";

/** What `sbx` calls the key for that server. */
const OPENAI_SERVICE = "openai";

export function isOpenAi({ host }: Pick<Provider, "host">): boolean {
  return host === OPENAI_HOST;
}

/**
 * Why a model that needs an API key has to be in a profile's list. Takes the
 * providers that need a key, and whether the user has only their models.
 */
export function whyListed(
  providers: Pick<Provider, "name" | "host">[],
  areAll: boolean,
): string {
  const names = new Set(
    providers.map((item) => (isOpenAi(item) ? "OpenAI" : item.name)),
  );
  const who = [...names].join(", ").replace(/, ([^,]*)$/, " and $1");
  const sent = `and ${who} ${names.size === 1 ? "gets" : "get"} your prompts and code`;
  const needs = `${areAll ? "Your" : "These"} models need an API key`;
  const risk = providers.some(isOpenAi)
    ? `${needs}. They can spend your money, ${sent}.`
    : `${needs}, ${sent}.`;
  return `${risk} So rho gives them only to projects whose profile lists them.`;
}

/** The placeholder for a new provider's key. */
export function newPlaceholder(provider: string): string {
  return `${PREFIX}${provider}`;
}

/**
 * The placeholder that an `apiKey` in models.json is. Undefined if the server
 * needs no key.
 */
export function readPlaceholder(apiKey: unknown): string | undefined {
  if (typeof apiKey !== "string" || !apiKey.startsWith(PREFIX)) {
    return undefined;
  }
  // The user copies it into a terminal, as part of a command.
  if (/^[\w.-]+$/.test(apiKey)) return apiKey;
  throw new Error(
    `an apiKey that starts with "${PREFIX}" can have only letters, digits, dots, dashes and underscores`,
  );
}

type KeyProvider = Pick<Provider, "host" | "placeholder">;

/** A key that `sbx` has for every sandbox. */
export interface StoredKey {
  /** The service that `sbx` knows, or the placeholder of a custom secret. */
  name: string;
  /** Where a custom secret works. Empty for a service. */
  hosts: string[];
}

/**
 * The arguments for `sbx` that store a provider's key. `sbx` asks for the key
 * itself. Undefined if the provider needs none.
 */
export function keyArgs(provider: KeyProvider): string[] | undefined {
  const { placeholder } = provider;
  if (placeholder === undefined) return undefined;
  if (isOpenAi(provider)) return ["secret", "set", OPENAI_SERVICE];
  const target = ["--host", secretHost(provider), "--placeholder", placeholder];
  return ["secret", "set-custom", ...target];
}

/** The arguments for `sbx` that delete a provider's key. */
export function removeKeyArgs(provider: KeyProvider): string[] | undefined {
  const { placeholder } = provider;
  if (placeholder === undefined) return undefined;
  return isOpenAi(provider)
    ? ["secret", "rm", OPENAI_SERVICE]
    : ["secret", "rm", "--placeholder", placeholder];
}

/** What rho records about a key for another service. */
interface ServiceKey {
  placeholder: string;
  hosts: string[];
  header?: string | undefined;
}

/**
 * A new placeholder for a service's key. A sandbox that knows it can use the
 * key, so it has to be impossible to guess.
 */
export function newServicePlaceholder(): string {
  return `${SERVICE_PREFIX}${crypto.randomUUID().replaceAll("-", "")}`;
}

export function isServicePlaceholder(value: unknown): value is string {
  if (typeof value !== "string" || !value.startsWith(SERVICE_PREFIX)) {
    return false;
  }
  return /^[0-9a-f]{32}$/.test(value.slice(SERVICE_PREFIX.length));
}

/**
 * The arguments for `sbx` that store a service's key. They leave out `--env`,
 * which would give the placeholder to every sandbox.
 */
export function serviceKeyArgs(key: ServiceKey): string[] {
  const hosts = key.hosts.flatMap((host) => ["--host", host]);
  const header = key.header === undefined ? [] : ["--header", key.header];
  const target = [...hosts, "--placeholder", key.placeholder, ...header];
  return ["secret", "set-custom", ...target];
}

/** The arguments for `sbx` that delete a service's key. */
export function removeServiceKeyArgs(
  key: Pick<ServiceKey, "placeholder">,
): string[] {
  return ["secret", "rm", "--placeholder", key.placeholder];
}

/** Whether `sbx` has a service's key, for each of its hosts. */
export function hasServiceKey(key: ServiceKey, stored: StoredKey[]): boolean {
  const found = stored.find(({ name }) => name === key.placeholder);
  return found !== undefined && key.hosts.every((h) => found.hosts.includes(h));
}

/** `keyArgs` as a command to show. */
export function keyCommand(provider: KeyProvider): string | undefined {
  return toCommand(keyArgs(provider));
}

/** `removeKeyArgs` as a command to show. */
export function removeKeyCommand(provider: KeyProvider): string | undefined {
  return toCommand(removeKeyArgs(provider));
}

/** What `sbx` calls a provider's key. Undefined if the provider needs none. */
export function keyName(provider: KeyProvider): string | undefined {
  const { placeholder } = provider;
  return placeholder && isOpenAi(provider) ? OPENAI_SERVICE : placeholder;
}

/** Whether `sbx` has the key of a provider that needs one. */
export function hasKey(provider: KeyProvider, stored: StoredKey[]): boolean {
  // The same placeholder can be left from a server that had this name before.
  return stored.some(
    ({ name, hosts }) =>
      name === keyName(provider) &&
      (isOpenAi(provider) || hosts.includes(secretHost(provider))),
  );
}

/** `sbx` takes no port here, and no brackets around an IPv6 address. */
function secretHost({ host }: KeyProvider): string {
  return host.replace(/:\d+$/, "").replace(/^\[(.*)\]$/, "$1");
}

function toCommand(args: string[] | undefined): string | undefined {
  return args && sbxCommand(args);
}

/** Arguments for `sbx` as a command to show. */
export function sbxCommand(args: string[]): string {
  return ["sbx", ...args.map(quote)].join(" ");
}

/** Quote text for a shell, unless it is safe as it is. */
function quote(text: string): string {
  return /^[\w.:-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;
}

/** Refuse a server that `sbx` wouldn't send the key to. */
export function assertCanHaveKey(baseUrl: string): void {
  const { protocol, hostname } = new URL(baseUrl);
  if (protocol === "https:" || hostname === "host.docker.internal") return;
  throw new UserError(
    `${baseUrl} needs to be an https:// address, because sbx doesn't add keys to plain HTTP requests.`,
  );
}

/** What else a server on this machine needs before `sbx` adds its key. */
export function plainHttpNote({
  baseUrl,
  placeholder,
}: Pick<Provider, "baseUrl" | "placeholder">): string | undefined {
  if (placeholder === undefined || new URL(baseUrl).protocol !== "http:") {
    return undefined;
  }
  return 'sbx adds keys only to HTTPS requests at first. For a server on this machine that uses HTTP, also run "sbx settings set secret.allowPlaintextHTTP localhost". That applies to every sandbox.';
}
