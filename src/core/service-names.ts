/**
 * Checks for the names, hosts and addresses of services. The desktop app uses
 * them in its forms, so nothing here can need Node.
 */

import { UserError } from "./errors.ts";

/** Variables that the sandbox or rho needs as they are. */
const RESERVED = /^(PATH|HOME|PI_CODING_AGENT_.*|.*_PROXY)$/i;

/** Names that say that the value is a secret. */
const SECRET =
  /(^|_)(KEY|PAT|AUTH|CREDENTIALS?)$|API_?KEY$|TOKEN$|SECRET|PASSW(OR)?D/i;

/** Refuse a name that an API key's variable can't have. */
export function assertKeyName(name: string): void {
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) {
    throw new UserError(
      `${JSON.stringify(name)} can't be the name of a key. Use the variable that programs read, such as FIRECRAWL_API_KEY.`,
    );
  }
  assertNotReserved(name);
}

/** Refuse a name that a plain variable can't have, or that is for a key. */
export function assertVariableName(name: string): void {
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
}

/** Refuse text that `sbx` could take for an option. */
export function assertServerName(name: string): void {
  if (/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) return;
  throw new UserError(
    `${JSON.stringify(name)} can't be the name of an MCP server.`,
  );
}

/** What the image calls the servers that `sbx` connects to. */
const GATEWAY = "mcp-gateway";

/** Refuse a name that an MCP server in the library can't have. */
export function assertLocalServerName(name: string): void {
  if (!/^[A-Za-z0-9_-]+$/.test(name)) {
    throw new UserError(
      "the name of a server can have only letters, digits, dashes and underscores",
    );
  }
  // Pi takes a dash and an underscore for the same.
  if (name.toLowerCase().replaceAll("_", "-") === GATEWAY) {
    throw new UserError(`${GATEWAY} is the sandbox's own server`);
  }
}

function assertNotReserved(name: string): void {
  if (!RESERVED.test(name)) return;
  throw new UserError(`rho can't set ${name}, because the sandbox needs it.`);
}

/** Whether a variable's value is probably a key or password. */
export function looksSecret(name: string): boolean {
  return SECRET.test(name);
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
  providers: { host: string; needsKey?: boolean | undefined }[],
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

export function parseHeader(value: unknown): string {
  if (typeof value === "string" && /^[A-Za-z0-9-]+$/.test(value)) return value;
  throw new UserError(
    `${JSON.stringify(value)} can't be the name of a header. Use one such as X-Service-Key.`,
  );
}

/**
 * Check the address of a remote MCP server. It mustn't hold a key, because `sbx`
 * shows it, and programs can see the arguments of others.
 */
export function parseServerUrl(value: string): URL {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (url?.protocol !== "https:") {
    // Don't repeat the text, in case it has a key.
    throw new UserError(
      "The address of an MCP server has to start with https://, such as https://mcp.example.com/mcp.",
    );
  }
  if (url.username || url.password) {
    throw new UserError(
      "The address can't have a user name or password in it. If the server needs a key, name its header.",
    );
  }
  const secret = [...url.searchParams.keys()].find(looksSecret);
  if (secret) {
    throw new UserError(
      `The address can't have a key in it, and ${secret} looks like one. If the server can read the key from a header, name that header.`,
    );
  }
  return url;
}
