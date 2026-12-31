import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { vi } from "vitest";
import type { StoredKey } from "./model-keys.ts";
import type {
  Diagnosis,
  RegisteredServer,
  Sandboxes,
  SandboxInfo,
} from "./sandbox.ts";

/** A temporary home folder with a model set up. */
export function tempHome(): string {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "rho-test-")));
  mkdirSync(join(home, ".config", "rho"), { recursive: true });
  writeFileSync(
    join(home, ".config", "rho", "models.json"),
    JSON.stringify({
      providers: {
        local: { baseUrl: "https://models.example/v1", models: [{ id: "m" }] },
      },
    }),
  );
  return home;
}

/** Write a file, creating its folder. */
export function write(root: string, path: string, text = ""): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

export function git(cwd: string, ...args: string[]): string {
  const user = ["-c", "user.name=t", "-c", "user.email=t@example.com"];
  return execFileSync("git", ["-C", cwd, ...user, ...args], {
    encoding: "utf8",
  });
}

/** Starts a server on this machine. Resolves to its port. */
export async function startServer(
  answer: RequestListener,
): Promise<{ port: number; close: () => void }> {
  const server = createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

/**
 * Answers for npm instead of the real one, until `vi.unstubAllGlobals()`. The
 * test can change the current versions.
 */
export function fakeNpm(current: Record<string, string> = {}) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    const name = /^https:\/\/registry\.npmjs\.org\/-\/package\/([^/]+)\//.exec(
      url,
    );
    if (!name?.[1]) throw new Error(`A test asked for ${url}`);
    const decoded = decodeURIComponent(name[1]);
    asked.push(decoded);
    const latest = current[decoded];
    return latest
      ? new Response(JSON.stringify({ latest }))
      : new Response('"Not Found"', { status: 404 });
  });
  return { current, asked };
}

/** Records each call instead of running `sbx`. */
export function fakeSandboxes() {
  const existing: SandboxInfo[] = [];
  const calls: string[] = [];
  /** Names of sandboxes with something attached. */
  const attached = new Set<string>();
  /** What the session scripts print. */
  const sessions = { json: "[]", model: "null" };
  /** What the sandbox tool reports about itself. */
  const diagnosis: Diagnosis = {
    version: "1.0.0",
    signedIn: true,
    problems: [],
  };
  /** What a sandbox can reach, and the status that it gets there. */
  const network = {
    allowed: true,
    status: 200 as number | undefined,
    /** What any sandbox was blocked from last. */
    blocked: new Set<string>(),
  };
  /** What Pi does until it exits. Resolves to its exit code. */
  const pi = { run: async () => 7 };
  const keys: StoredKey[] = [];
  /** The MCP servers in `sbx`, and which ones a sandbox has. */
  const mcp = {
    registered: [] as RegisteredServer[],
    /** Where each one is. */
    hosts: {} as Record<string, string>,
    /** What `sbx` does in the terminal. Returns whether it worked. */
    run: (_args: string[]): boolean => true,
    attached: new Set<string>(),
    open: false,
  };
  const sandboxes: Sandboxes = {
    list: async () => existing,
    create: async (name, folder) => {
      calls.push(`create ${folder}`);
      existing.push({ name, mounts: [folder], running: true });
    },
    remove: async (name) => {
      calls.push(`remove ${name}`);
      const at = existing.findIndex((item) => item.name === name);
      existing.splice(at, 1);
    },
    inUse: async (name) => attached.has(name),
    readSessions: async (_name, workspace, limit) => {
      calls.push(`sessions ${workspace} ${limit}`);
      return sessions.json;
    },
    readSessionModel: async (_name, workspace, sessionId) => {
      calls.push(`model of ${workspace} ${sessionId}`);
      return sessions.model;
    },
    start: async (name) => {
      calls.push(`start ${name}`);
      const found = existing.find((item) => item.name === name);
      if (found) found.running = true;
    },
    replace: async (_name, copies) => {
      for (const { from, to } of copies) {
        calls.push(`replace ${to} with ${from}`);
      }
    },
    mergeSettings: async (_name, wanted) => {
      calls.push(`merge ${JSON.stringify(wanted)}`);
    },
    allowNetwork: async (_name, host) => {
      calls.push(`allow ${host}`);
      network.blocked.delete(host);
    },
    blockNetwork: async (_name, host) => {
      calls.push(`block ${host}`);
      network.blocked.add(host);
    },
    diagnose: async () => diagnosis,
    allowsNetwork: async (_name, host) =>
      network.allowed && !network.blocked.has(host),
    httpStatus: async (_name, url, placeholder) => {
      calls.push(`request ${url}${placeholder ? ` as ${placeholder}` : ""}`);
      return network.status;
    },
    storedKeys: async () => keys,
    runInTerminal: async (args) => {
      calls.push(args.join(" "));
      return mcp.run(args);
    },
    removeKey: async (name) => {
      calls.push(`delete key ${name}`);
      const at = keys.findIndex((key) => key.name === name);
      if (at !== -1) keys.splice(at, 1);
    },
    registeredServers: async () => mcp.registered,
    serverHost: async (server) => mcp.hosts[server],
    removeServer: async (server) => {
      calls.push(`forget ${server}`);
      mcp.registered = mcp.registered.filter(({ name }) => name !== server);
    },
    mcpServers: async () => ({ open: mcp.open, attached: [...mcp.attached] }),
    attachServer: async (_name, server) => {
      calls.push(`attach ${server}`);
      mcp.attached.add(server);
    },
    detachServer: async (_name, server) => {
      calls.push(`detach ${server}`);
      mcp.attached.delete(server);
    },
    runPi: async (_name, args, env = {}) => {
      const names = Object.entries(env).map(
        ([key, value]) => `${key}=${value} `,
      );
      calls.push(`${names.join("")}pi ${args.join(" ")}`);
      return pi.run();
    },
  };
  return {
    sandboxes,
    /** What `sbx` has stored. */
    keys,
    mcp,
    existing,
    calls,
    attached,
    sessions,
    diagnosis,
    network,
    pi,
  };
}

/** A use-case folder in `home`, laid out for several coding agents. */
export function writeUseCase(home: string): void {
  const files = {
    "common/skills/commit/SKILL.md": "commit",
    "common/rules/style.md": "",
    "claudecode/skills/other/SKILL.md": "",
    "pi/.gitkeep": "",
    "pi/skills/init-workflows/SKILL.md": "init",
    "pi/skills/init-workflows/references/a.md": "a",
    "pi/prompts/sprint.md": "sprint",
    "pi/agents/triage.md": "triage",
    "pi/agents/notes.txt": "",
    "pi/workflows/sprint.js": "sprint",
    "pi/bin/test-slot": "#!/bin/sh",
    "pi/project-profile.example.json": "{}",
    "pi/extensions.json": '{"packages":["npm:@tintinweb/pi-subagents@0.27.0"]}',
    "repo-level.json": JSON.stringify({
      repo_level: {
        claudecode: ["skills/commit"],
        pi: ["skills/init-workflows", "agents/triage.md"],
      },
    }),
  };
  for (const [path, text] of Object.entries(files)) {
    write(join(home, "coding"), path, text);
  }
  chmodSync(join(home, "coding", "pi", "bin", "test-slot"), 0o755);
}

/** Every path below a folder with its content, to show that nothing changed. */
export function snapshot(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true, recursive: true })
    .map((entry) => {
      const path = join(entry.parentPath, entry.name);
      if (entry.isSymbolicLink()) return `${path} -> ${readlinkSync(path)}`;
      return entry.isFile() ? `${path}: ${readFileSync(path, "base64")}` : path;
    })
    .sort();
}
