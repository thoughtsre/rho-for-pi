import { createHash } from "node:crypto";
import type { ApplyMode } from "./apply.ts";
import type { FileTree } from "./files.ts";
import type { ModelRef } from "./models.ts";

/** A sandbox that a plan deletes. */
export interface PlannedSandbox {
  name: string;
  /** Can come from the sandbox, so clean it before printing. */
  workspace: string;
  workspaceExists: boolean;
  running: boolean;
  /** Whether a terminal is attached, so that Pi would be stopped. */
  inUse: boolean;
}

export interface ApplyPlan {
  kind: "applyProfile";
  /** Undefined for a new project. */
  project?: string | undefined;
  folder: string;
  /** Whether the folder is in Git. */
  git: boolean;
  profile?: string | undefined;
  mode: ApplyMode | "create";
  /**
   * Such as `skills/commit`, `packages/ms`, `settings/theme`, `env/LOG_LEVEL`,
   * `keys/LINEAR_API_KEY` or `mcpServers/notion`. The list of models is just `models`.
   */
  adds: string[];
  replaces: string[];
  removes: string[];
  /** Resources that go to the folder's own `.pi/`. */
  repoLevel: string[];
  /** Files in `.pi/` that would be replaced. */
  overwrites: string[];
  /** Resources in `.pi/` that differ from the profile's, and stay. */
  leaves: string[];
  /** Changes if anything that would be written or overwritten does. */
  contents: string;
}

export interface AddResourcesPlan {
  kind: "addResources";
  adds: string[];
  replaces: string[];
  /** Resources that differ from the library's, which stay. */
  keeps: string[];
  unchanged: string[];
  /**
   * The packages among what is added or replaced, with exact versions, such as
   * `npm:@scope/name@1.2.3`.
   */
  packages: string[];
  skipped: string[];
  /** Changes if anything that would be written does. */
  contents: string;
}

/** A profile that lists a model that a plan removes. */
export interface AffectedProfile {
  name: string;
  /** How many of the removed models it lists. */
  lists: number;
  /** What its projects start with afterwards. Null if none is left. */
  start: ModelRef | null;
}

/** What removing models changes. */
interface RemovedModels {
  /** How many models are left, with or without an API key. */
  modelsLeft: number;
  /**
   * What Pi starts with afterwards, in a project that doesn't list its models.
   * Null if every model that is left needs an API key, or none is left.
   */
  start: ModelRef | null;
  profiles: AffectedProfile[];
  /** An address that nothing needs, but existing sandboxes can reach. */
  unusedHost?: string | undefined;
  /** The command that deletes an API key that nothing needs. */
  removeKeyCommand?: string | undefined;
}

/**
 * Everything that an operation is about to do. None of these can have an `id`,
 * because a preview has its own next to them.
 */
export type Plan =
  | ApplyPlan
  | AddResourcesPlan
  | {
      kind: "deleteProject";
      project: string;
      dir: string;
      folder: string;
      folderExists: boolean;
      sandboxes: PlannedSandbox[];
    }
  | { kind: "resetSandbox"; sandboxes: PlannedSandbox[] }
  | { kind: "deleteSandboxes"; sandboxes: PlannedSandbox[] }
  | { kind: "removeResource"; resource: string }
  | { kind: "removeProfile"; profile: string }
  | ({
      kind: "removeModel";
      provider: string;
      model: string;
      /** Whether the provider goes too, because it has no other models. */
      removesProvider: boolean;
    } & RemovedModels)
  | ({
      kind: "removeProvider";
      provider: string;
      models: string[];
    } & RemovedModels);

/**
 * Called once, just before the first change. Throws to stop. An operation may
 * change nothing before it, and must do no more than the plan says after it.
 */
export type Approve = (plan: Plan) => Promise<void>;

/** The same for two plans only if they would do the same. */
export function planId(plan: Plan): string {
  return hash(JSON.stringify(plan));
}

export function hash(text: string | Buffer): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 32);
}

/** Changes if any file in these trees does. */
export function hashTrees(trees: Iterable<[string, FileTree]>): string {
  const entries: unknown[] = [];
  for (const [name, tree] of trees) {
    entries.push(name);
    for (const [key, { data, executable }] of tree) {
      entries.push([name, key, executable, hash(data)]);
    }
  }
  return hash(JSON.stringify(entries));
}
