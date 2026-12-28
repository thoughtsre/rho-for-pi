import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Sandboxes, SandboxInfo } from "./sandbox.ts";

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

export function git(cwd: string, ...args: string[]): void {
  const user = ["-c", "user.name=t", "-c", "user.email=t@example.com"];
  execFileSync("git", ["-C", cwd, ...user, ...args]);
}

/** Records each call instead of running `sbx`. */
export function fakeSandboxes() {
  const existing: SandboxInfo[] = [];
  const calls: string[] = [];
  const sandboxes: Sandboxes = {
    list: async () => existing,
    create: async (name, folder) => {
      calls.push(`create ${folder}`);
      existing.push({ name, mounts: [folder] });
    },
    replace: async (_name, from, to) => {
      calls.push(`replace ${to} with ${from}`);
    },
    allowNetwork: async (_name, host) => {
      calls.push(`allow ${host}`);
    },
    runPi: async (_name, args) => {
      calls.push(`pi ${args.join(" ")}`);
      return 7;
    },
  };
  return { sandboxes, existing, calls };
}
