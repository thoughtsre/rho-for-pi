import { errorCode, UserError } from "./errors.ts";
import { isObject } from "./json.ts";
import { stripControl } from "./sessions.ts";

/** A model that a server offers. */
export interface ServerModel {
  id: string;
  /** Left out if the server doesn't report it. */
  contextWindow?: number;
  images: boolean;
}

/** How the sandbox reaches a server on this machine. */
export const HOST_MACHINE = "host.docker.internal";

export interface ServerAccess {
  /** Whether rho itself runs in a sandbox, where HOST_MACHINE has a meaning. */
  inSandbox?: boolean | undefined;
}

const TIMEOUT = 10_000;
const MAX_BYTES = 5_000_000;

class NotFoundError extends UserError {}

/** The server gave no answer at all. */
export class UnreachableError extends UserError {
  constructor(message: string) {
    super(message, "unreachable");
  }
}

/** The server refused, as it does without an API key. */
export class NeedsKeyError extends UserError {
  /** The address that refused, as models.json needs it. */
  readonly baseUrl: string;

  constructor(message: string, baseUrl: string) {
    super(message, "needs-key");
    this.baseUrl = baseUrl;
  }
}

/** Check a URL that the user typed, and return it as models.json needs it. */
export function parseServerUrl(text: string): string {
  const url = URL.canParse(text) ? new URL(text) : undefined;
  if (!url || !/^https?:$/.test(url.protocol)) {
    throw new UserError(
      "Type a full URL, starting with http:// or https://, such as https://host/v1.",
    );
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new UserError(
      "Leave out any username, password, or text after ? or #. rho doesn't store credentials.",
    );
  }
  // In the sandbox, these addresses would mean the sandbox itself.
  if (/^(localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1?\])$/.test(url.hostname)) {
    url.hostname = HOST_MACHINE;
  }
  return url.href.replace(/\/+$/, "");
}

/**
 * Get a server's models, trying the URL with `/v1` if there is nothing at the
 * URL itself, or it needs a key. Resolves to the URL that worked, too.
 */
export async function findServer(
  baseUrl: string,
  access: ServerAccess = {},
): Promise<{ baseUrl: string; models: ServerModel[] }> {
  try {
    return { baseUrl, models: await fetchModels(baseUrl, access) };
  } catch (error) {
    const needsKey = error instanceof NeedsKeyError;
    if (
      !(needsKey || error instanceof NotFoundError) ||
      baseUrl.endsWith("/v1")
    ) {
      throw error;
    }
    const longer = `${baseUrl}/v1`;
    try {
      return { baseUrl: longer, models: await fetchModels(longer, access) };
    } catch (second) {
      // A server can refuse every address without a key, even a wrong one.
      if (needsKey) throw second instanceof NeedsKeyError ? second : error;
      throw second instanceof NotFoundError ? error : second;
    }
  }
}

/** Ask a server for its models. Never sends credentials. */
export async function fetchModels(
  baseUrl: string,
  { timeout = TIMEOUT, inSandbox }: ServerAccess & { timeout?: number } = {},
): Promise<ServerModel[]> {
  const listUrl = modelsUrl(baseUrl);
  const url = inSandbox ? listUrl : fromThisMachine(listUrl);
  let status: number;
  let text: string | undefined;
  try {
    const response = await fetch(url, {
      // The sandbox can reach only the host in models.json.
      redirect: "manual",
      signal: AbortSignal.timeout(timeout),
    });
    status = response.status;
    if (response.ok) text = await readText(response);
    else await response.body?.cancel();
  } catch (error) {
    throw new UnreachableError(
      `Can't reach ${url}: ${reason(error, timeout)}.`,
    );
  }
  if (inSandbox && status === 403) {
    // This is how the sandbox's proxy answers for a server that isn't allowed.
    throw new UnreachableError(`This sandbox isn't allowed to reach ${url}.`);
  }
  if (status === 401 || status === 403) {
    throw new NeedsKeyError(
      `${url} refused with status ${status}, so it probably needs an API key. To add its models, use "rho model add" with --key.`,
      baseUrl,
    );
  }
  if (status >= 300 && status < 400) {
    throw new UserError(
      `${url} redirects to another address. Use the server's final URL.`,
    );
  }
  if (status === 404) throw new NotFoundError(`There is nothing at ${url}.`);
  if (status < 200 || status >= 300) {
    throw new UserError(`${url} answered with status ${status}.`);
  }
  const models = text === undefined ? undefined : parseModels(text);
  if (!models) throw new UserError(`${url} didn't return a list of models.`);
  return models;
}

/**
 * Where the sandbox finds a server's list of models. Leaves out anything in the
 * URL that could be a credential.
 */
export function modelsUrl(baseUrl: string): string {
  const url = new URL(baseUrl);
  url.username = "";
  url.password = "";
  url.search = "";
  url.hash = "";
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/models`;
  return url.href;
}

/** The same address, as this machine and not the sandbox reaches it. */
function fromThisMachine(sandboxUrl: string): string {
  const url = new URL(sandboxUrl);
  if (url.hostname === HOST_MACHINE) url.hostname = "localhost";
  return url.href;
}

/** Resolves to undefined if the response is too long. */
async function readText(response: Response): Promise<string | undefined> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > MAX_BYTES) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function reason(error: unknown, timeout: number): string {
  const { name, message, cause } = error as Error;
  if (name === "TimeoutError") return `no answer in ${timeout / 1000} seconds`;
  if (!(cause instanceof Error)) return message;
  return errorCode(cause) ?? cause.message;
}

/** Skips entries that make no sense. Undefined if it isn't a list of models. */
function parseModels(text: string): ServerModel[] | undefined {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isObject(body) || !Array.isArray(body.data)) return undefined;
  const models = new Map<string, ServerModel>();
  for (const item of body.data) {
    if (!isObject(item)) continue;
    const { id, max_model_len: length, model_type: type } = item;
    // An ID with control characters could send escape codes to the terminal.
    if (typeof id !== "string" || !id || stripControl(id) !== id) continue;
    const known = Number.isSafeInteger(length) && Number(length) > 0;
    models.set(id, {
      id,
      ...(known && { contextWindow: Number(length) }),
      images: type === "vlm",
    });
  }
  return [...models.values()];
}
