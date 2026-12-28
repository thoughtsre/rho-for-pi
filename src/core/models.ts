import { readFile } from "node:fs/promises";
import { UserError } from "./errors.ts";

export interface ModelConfig {
  /** The first model in the file, as Pi's `provider/id`. */
  defaultModel: string;
  /** Every model in the file, named the same way. */
  models: string[];
  /** The `host:port` of each model server, as sbx network rules name them. */
  hosts: string[];
}

/** Read what rho needs from a Pi models.json. */
export async function readModelConfig(file: string): Promise<ModelConfig> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    throw new UserError(
      `No model is set up. Create ${file}, using Pi's models.json format.`,
    );
  }
  try {
    return parseModelConfig(text);
  } catch (error) {
    throw new UserError(`${file}: ${(error as Error).message}`);
  }
}

export function parseModelConfig(text: string): ModelConfig {
  const data = JSON.parse(text) as {
    providers?: Record<
      string,
      { baseUrl?: unknown; models?: { id?: unknown }[] }
    >;
  } | null;
  const hosts = new Set<string>();
  const models: string[] = [];
  for (const [name, provider] of Object.entries(data?.providers ?? {})) {
    if (typeof provider?.baseUrl !== "string") {
      throw new Error(`provider "${name}" has no baseUrl`);
    }
    hosts.add(networkHost(name, provider.baseUrl));
    for (const model of provider.models ?? []) {
      if (typeof model?.id === "string") models.push(`${name}/${model.id}`);
    }
  }
  const defaultModel = models[0];
  if (!defaultModel) throw new Error("no provider lists a model");
  return { defaultModel, models, hosts: [...hosts] };
}

function networkHost(provider: string, baseUrl: string): string {
  if (!URL.canParse(baseUrl)) {
    throw new Error(`provider "${provider}" has an invalid baseUrl`);
  }
  const url = new URL(baseUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`provider "${provider}" needs an http or https baseUrl`);
  }
  if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error(
      `provider "${provider}" uses ${url.hostname}, which is the sandbox itself. Use host.docker.internal to reach this machine.`,
    );
  }
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  // sbx translates host.docker.internal to localhost before checking its rules.
  const host =
    url.hostname === "host.docker.internal" ? "localhost" : url.hostname;
  return `${host}:${port}`;
}
