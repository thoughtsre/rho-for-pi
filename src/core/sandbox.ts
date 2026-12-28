export interface SandboxInfo {
  name: string;
  /** Host folders mounted in the sandbox. */
  mounts: string[];
}

/** Everything rho needs from a sandbox tool. Tests use a fake. */
export interface Sandboxes {
  list(): Promise<SandboxInfo[]>;
  /** Create a sandbox that can see `folder` and no other host folder. */
  create(name: string, folder: string): Promise<void>;
  /** Copy a host file or folder in, replacing what is there, for Pi to use. */
  replace(name: string, hostPath: string, sandboxPath: string): Promise<void>;
  /** Allow one `host:port` for this sandbox only. */
  allowNetwork(name: string, host: string): Promise<void>;
  /** Run Pi attached to the current terminal. Resolves to its exit code. */
  runPi(name: string, args: string[]): Promise<number>;
}
