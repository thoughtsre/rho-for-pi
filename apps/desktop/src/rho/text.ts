import { isOpenAi } from "../../../../src/core/model-keys.ts";
import { oneLine } from "../../../../src/core/text.ts";
import type { SandboxStatus } from "../design/index.ts";
import type {
  ListedProject,
  ListedProvider,
  ListedResource,
  ListedSandbox,
} from "./client.ts";

/** The last part of a path, safe to show. A sandbox can name a worktree. */
export function folderName(path: string): string {
  return oneLine(path.split("/").filter(Boolean).at(-1) ?? path);
}

const TYPES: [folder: string, plural: string][] = [
  ["skills", "Skills"],
  ["extensions", "Extensions"],
  ["prompts", "Prompts"],
  ["agents", "Agents"],
  ["workflows", "Workflows"],
  ["bin", "Scripts"],
  ["mcp", "Local MCP servers"],
];

/** Group resources such as `skills/commit` by type, with their short names. */
export function byType(
  resources: string[],
): { title: string; names: string[] }[] {
  return TYPES.map(([folder, title]) => ({
    title,
    names: resources
      .filter((resource) => resource.startsWith(`${folder}/`))
      .map(resourceName),
  })).filter(({ names }) => names.length > 0);
}

/** What to call the type of a resource, such as `Skill`. */
export function typeName(type: string): string {
  return type === "mcp" ? "MCP server" : capital(type);
}

/** Such as `sprint` for `coding/workflows/sprint.js`. Scripts keep their ending. */
export function resourceName(resource: string): string {
  const name = oneLine(resource.split("/").at(-1) ?? resource);
  return /(^|\/)bin\//.test(resource)
    ? name
    : name.replace(/\.(md|ts|js|json)$/, "");
}

/** Split `npm:pi-subagents@0.27.0`. */
export function packageParts(source: string): {
  name: string;
  version: string;
} {
  const at = source.lastIndexOf("@");
  return {
    name: source.slice(0, at).replace(/^npm:/, ""),
    version: source.slice(at + 1),
  };
}

/** Such as `3 skills`. */
export function count(number: number, one: string, many = `${one}s`): string {
  return `${number} ${number === 1 ? one : many}`;
}

const COUNTED = [
  "skill",
  "prompt",
  "extension",
  "agent",
  "workflow",
  "script",
  "package",
  "mcp",
];

/** How many resources of each type there are, without the types that have none. */
export function typeCounts(
  resources: Pick<ListedResource, "type">[],
): { count: number; label: string }[] {
  return COUNTED.map((type) => {
    const count = resources.filter((resource) => resource.type === type).length;
    const one = type === "mcp" ? typeName(type) : type;
    return { count, label: count === 1 ? one : `${one}s` };
  }).filter(({ count }) => count > 0);
}

/** Such as `6 resources, 1 package and 2 settings`. */
export function list(parts: string[]): string {
  if (parts.length < 2) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** Leaves names alone, such as `macOS`, `models.json`, `sbx` and addresses. */
export function capital(text: string): string {
  if (/^(\S+[A-Z./:]\S|(rho|sbx)\b)/.test(text)) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Such as `12 min ago`, `Today, 09:20`, `Saturday` or `18 December`. */
export function when(date: Date, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const day = (of: Date) =>
    new Date(of.getFullYear(), of.getMonth(), of.getDate()).getTime();
  const days = Math.round((day(now) - day(date)) / 86_400_000);
  const time = date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  if (days < 7) return date.toLocaleDateString("en-GB", { weekday: "long" });
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    ...(!sameYear && { year: "numeric" }),
  });
}

const LEVELS: Record<string, string> = {
  off: "Off",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
};

/** The levels of thinking that Pi has. */
export const THINKING = Object.entries(LEVELS).map(([value, label]) => ({
  value,
  label,
}));

export function thinkingLabel(value: unknown): string {
  return LEVELS[String(value)] ?? oneLine(String(value));
}

/**
 * What Pi starts with in a project that doesn't list its models. Undefined if
 * every model needs an API key.
 */
export function startModel(
  providers: ListedProvider[] | undefined,
): { provider: string; id: string } | undefined {
  for (const { provider, models } of providers ?? []) {
    const model = models.find(({ start }) => start);
    if (model) return { provider, id: model.id };
  }
  return undefined;
}

/** Whether there is any model, even if all of them need an API key. */
export function hasModels(providers: ListedProvider[] | undefined): boolean {
  return (
    providers?.some(({ models }) => models.some(({ added }) => added)) ?? false
  );
}

/**
 * Whether all of the user's models need an API key. A project then has a model
 * only if its profile lists one.
 */
export function needsList(providers: ListedProvider[] | undefined): boolean {
  return hasModels(providers) && !startModel(providers);
}

/** A server as people call it. */
export function serverName(server: Pick<ListedProvider, "provider" | "host">) {
  return isOpenAi(server) ? "OpenAI" : server.provider;
}

/** Split `provider/id`. An ID can have slashes too. */
export function modelParts(name: string): { provider: string; id: string } {
  const at = name.indexOf("/");
  return { provider: name.slice(0, at), id: name.slice(at + 1) };
}

/** The server of a model such as `local/qwen`, if models.json has the model. */
export function serverOf(
  name: string,
  providers: ListedProvider[] | undefined,
): ListedProvider | undefined {
  const { provider, id } = modelParts(name);
  return providers?.find(
    (server) =>
      server.provider === provider &&
      server.models.some((model) => model.added && model.id === id),
  );
}

/** A model's ID, with its provider only if another one has the same ID. */
export function modelLabel(
  name: string,
  providers: ListedProvider[] | undefined,
): string {
  const { provider, id } = modelParts(name);
  const shared = providers?.some(
    (server) =>
      server.provider !== provider &&
      server.models.some((model) => model.added && model.id === id),
  );
  return oneLine(shared ? name : id);
}

/**
 * What Pi starts with, given the models that a profile or project lists. rho
 * skips those that models.json no longer has.
 */
export function firstModel(
  models: string[] | undefined,
  providers: ListedProvider[] | undefined,
): string | undefined {
  if (!models) {
    const start = startModel(providers);
    return start && `${start.provider}/${start.id}`;
  }
  return providers
    ? models.find((name) => serverOf(name, providers))
    : models[0];
}

/** Whether the server of the model that Pi starts with answers. */
export function serverAnswers(providers: ListedProvider[]): boolean {
  const start = startModel(providers);
  return !providers.some(
    ({ provider, error }) => provider === start?.provider && error,
  );
}

export function sandboxStatus(
  sandbox: Pick<ListedSandbox, "workspaceExists" | "running">,
): SandboxStatus {
  if (!sandbox.workspaceExists) return "missing";
  return sandbox.running ? "running" : "stopped";
}

export function projectStatus(
  project: ListedProject,
  sandboxes: ListedSandbox[] | undefined,
): SandboxStatus {
  if (!project.folderExists) return "missing";
  const running = sandboxes?.some(
    ({ projectId, running }) => projectId === project.id && running,
  );
  return running ? "running" : "stopped";
}
