import type { PiSetup } from "./settings.ts";

export interface SandboxInfo {
  name: string;
  /** Host folders mounted in the sandbox. */
  mounts: string[];
  running: boolean;
}

/** Pi's agent folder in a sandbox. */
export const PI_FOLDER = "/home/agent/.pi/agent";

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
  /** Run Pi attached to the current terminal. Resolves to its exit code. */
  runPi(name: string, args: string[]): Promise<number>;
}
