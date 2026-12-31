import type { StoredKey } from "./model-keys.ts";
import type { PiSetup } from "./settings.ts";

export interface SandboxInfo {
  name: string;
  /** Host folders mounted in the sandbox. */
  mounts: string[];
  running: boolean;
  /** When something last ran in it, if the sandbox tool says so. */
  lastUsed?: string | undefined;
}

/** Pi's agent folder in a sandbox. */
export const PI_FOLDER = "/home/agent/.pi/agent";

/** An MCP server that the user registered with the sandbox tool. */
export interface RegisteredServer {
  name: string;
  status: "ready" | "needs-login" | "needs-key" | "unknown";
  /** Whether it runs on this machine, outside the sandboxes. */
  onHost: boolean;
}

/** The remote MCP servers of one sandbox. */
export interface SandboxServers {
  /** Whether code in the sandbox can attach any registered server itself. */
  open: boolean;
  /** The names of those that it can use now. */
  attached: string[];
}

/** What the sandbox tool reports about its own setup. */
export interface Diagnosis {
  /** Undefined if it didn't say. */
  version: string | undefined;
  /** False unless it said so. */
  signedIn: boolean;
  /** Everything that didn't pass. */
  problems: Problem[];
}

export interface Problem {
  status: "warn" | "fail";
  name: string;
  message: string;
  /** How to fix it. Can be empty. */
  hint: string;
}

export interface Copy {
  /** A file or folder on the host. */
  from: string;
  /** Where it goes in the sandbox. */
  to: string;
}

/** Everything rho needs from a sandbox tool. Tests use a fake. */
export interface Sandboxes {
  list(): Promise<SandboxInfo[]>;
  /**
   * Create a sandbox that can see `folder` and no other host folder. It starts
   * without MCP servers, and can't attach any itself.
   */
  create(name: string, folder: string): Promise<void>;
  /** Delete a sandbox and everything in it, even while it is in use. */
  remove(name: string): Promise<void>;
  /** Whether anything is attached to a sandbox, such as Pi in a terminal. */
  inUse(name: string): Promise<boolean>;
  /** Start a stopped sandbox. Does nothing to one that is running. */
  start(name: string): Promise<void>;
  /** Copy host files and folders in, replacing what is there, for Pi to use. */
  replace(name: string, copies: Copy[]): Promise<void>;
  /** Merge into Pi's settings.json, undoing what the last merge set. */
  mergeSettings(name: string, wanted: PiSetup): Promise<void>;
  /**
   * Allow one `host:port` for this sandbox only. Replaces an earlier
   * `blockNetwork`.
   */
  allowNetwork(name: string, host: string): Promise<void>;
  /**
   * Block one `host:port` for this sandbox only, and check that it worked.
   * Replaces an earlier `allowNetwork`.
   */
  blockNetwork(name: string, host: string): Promise<void>;
  /**
   * The workspace's latest sessions, as untrusted JSON for `parseSessions`.
   * Starts the sandbox if it is stopped.
   */
  readSessions(name: string, workspace: string, limit: number): Promise<string>;
  /**
   * The model that a session used last, as untrusted JSON for
   * `parseSessionModel`. Takes a session ID or the start of it. Starts the
   * sandbox if it is stopped.
   */
  readSessionModel(
    name: string,
    workspace: string,
    sessionId: string,
  ): Promise<string>;
  /**
   * Check the sandbox tool itself, without touching a sandbox. Can start its
   * background process, as any other command would.
   */
  diagnose(): Promise<Diagnosis>;
  /** Whether this sandbox may reach one `host:port`. Never starts it. */
  allowsNetwork(name: string, host: string): Promise<boolean>;
  /**
   * The HTTP status that a URL gives inside the sandbox, or undefined if there
   * was no answer. Starts the sandbox if it is stopped. `placeholder` is what
   * to send as the API key, for the sandbox tool to replace.
   */
  httpStatus(
    name: string,
    url: string,
    placeholder?: string,
  ): Promise<number | undefined>;
  /** The API keys that every sandbox can use. Says only which ones there are. */
  storedKeys(): Promise<StoredKey[]>;
  /**
   * Run the sandbox tool in the user's terminal, so that it can ask for a key, a
   * login or a confirmation. rho sees none of it. Takes arguments from functions
   * such as `keyArgs`. Resolves to whether it worked.
   */
  runInTerminal(args: string[]): Promise<boolean>;
  /** Delete the key with this name, without asking. */
  removeKey(name: string): Promise<void>;
  /** The MCP servers that any sandbox could get. Leaves out their addresses. */
  registeredServers(): Promise<RegisteredServer[]>;
  /**
   * Where a remote MCP server is, as `host` or `host:port`. Undefined if the
   * sandbox tool doesn't say.
   */
  serverHost(server: string): Promise<string | undefined>;
  /** Forget an MCP server and its login, without asking. Keeps its keys. */
  removeServer(server: string): Promise<void>;
  /** Never starts the sandbox. */
  mcpServers(name: string): Promise<SandboxServers>;
  /** Let a sandbox use a registered server, or refresh one that it has. */
  attachServer(name: string, server: string): Promise<void>;
  detachServer(name: string, server: string): Promise<void>;
  /**
   * Run Pi attached to the current terminal. `env` has variables for this
   * session only. Resolves to its exit code.
   */
  runPi(
    name: string,
    args: string[],
    env?: Record<string, string>,
  ): Promise<number>;
}
