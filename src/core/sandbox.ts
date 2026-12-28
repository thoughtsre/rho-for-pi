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
  /** Create a sandbox that can see `folder` and no other host folder. */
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
  /** Allow one `host:port` for this sandbox only. */
  allowNetwork(name: string, host: string): Promise<void>;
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
   * was no answer. Starts the sandbox if it is stopped.
   */
  httpStatus(name: string, url: string): Promise<number | undefined>;
  /** Run Pi attached to the current terminal. Resolves to its exit code. */
  runPi(name: string, args: string[]): Promise<number>;
}
