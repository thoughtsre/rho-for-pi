/**
 * What the commands print as JSON for other programs. The desktop app uses these
 * types too, so a change here shows up in its type check.
 */

import type { ProjectDetails } from "./manage-project.ts";
import type { ProjectSandbox } from "./manage-sandboxes.ts";
import type { Provider } from "./models.ts";
import type { Plan } from "./plan.ts";
import type { Profile } from "./profile.ts";
import type { Project } from "./project.ts";
import type { Scope } from "./resources.ts";
import type { RegisteredServer } from "./sandbox.ts";
import type { Services } from "./services.ts";
import type { Session } from "./sessions.ts";

/** From `rho project list`. */
export type ListedProject = Pick<
  Project,
  "id" | "folder" | "folderExists" | "profile"
>;

/** From `rho project show`. */
export type ShownProject = ListedProject &
  Pick<Project, "dir" | "models" | "settings"> &
  Services &
  Pick<ProjectDetails, "git" | "resources" | "repoResources" | "workspaces"> & {
    /** Such as `npm:pi-subagents@0.27.0`. */
    packages: string[];
  };

/** From `rho sandbox list`. */
export type ListedSandbox = ProjectSandbox & { inUse: boolean };

/** From `rho sessions`, with its date as text. */
export type ListedSession = Omit<Session, "modified"> & { modified: string };

interface ListedResourceBase {
  id: string;
  useCase: string;
  type: string;
  name: string;
}

/** From `rho resource list`. A package has a source, and a file has a path. */
export type LibraryResource =
  | (ListedResourceBase & { source: string })
  | (ListedResourceBase & { scope: Scope; path: string });

export type ListedResource = LibraryResource & {
  /**
   * The variables that a local MCP server reads from the sandbox. Only such a
   * server has this, and only if rho can read its file.
   */
  needs?: string[];
  /** The names of the profiles that pick it. */
  profiles: string[];
};

/** From `rho profile list`. */
export type ListedProfile = Pick<
  Profile,
  "name" | "resources" | "models" | "settings"
> &
  Services & {
    file: string;
    packages: string[];
  };

export interface ListedModel {
  id: string;
  /** Whether Pi starts with it. */
  start: boolean;
  /** Whether it is in models.json. */
  added: boolean;
  /** Null if the server didn't say. */
  offered: boolean | null;
  /** Left out if neither the file nor the server says. */
  contextWindow?: number;
  /** Only models.json has this. */
  maxTokens?: number;
  images: boolean;
  /** Only models.json has this. */
  thinking?: boolean;
}

/** From `rho model list`. */
export interface ListedProvider extends Pick<Provider, "baseUrl" | "host"> {
  provider: string;
  /** Why the server gave no list. */
  error?: string;
  /** Whether only projects that list its models may use them. */
  needsKey?: boolean;
  /** The command that stores its API key. */
  keyCommand?: string;
  /** Whether `sbx` has the key. Left out if it didn't say. */
  keyStored?: boolean;
  /** What else the server needs before `sbx` adds its key. */
  keyNote?: string;
  models: ListedModel[];
}

/** From `rho mcp list`. */
export interface ListedServer extends RegisteredServer {
  /** Null for a server on this Mac, or if `sbx` didn't say. */
  host: string | null;
  /** The names of the profiles that list it. */
  profiles: string[];
}

/** From `rho key list`. */
export interface ListedKey {
  /** What `sbx` calls it: a service, or a placeholder. */
  name: string;
  /** Null for a key that isn't for a provider in models.json. */
  provider: string | null;
  /** Where it works. Null for a service that rho doesn't know. */
  host: string | null;
  stored: boolean;
  /** The IDs of the provider's models. */
  models: string[];
  /** The variable of a key for another service. Others don't have this. */
  variable?: string;
  /** The names of the profiles that list that variable. */
  profiles?: string[];
}

/** From `--preview`. */
export type Preview<Kind extends Plan["kind"] = Plan["kind"]> = {
  id: string;
} & Extract<Plan, { kind: Kind }>;

/** Printed instead of a result. */
export interface PrintedError {
  error: { code: string; message: string };
}
