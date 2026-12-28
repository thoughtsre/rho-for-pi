import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { launch } from "./launch.ts";
import type { Sandboxes, SandboxInfo } from "./sandbox.ts";

let home: string;
let work: string;

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "rho-test-")));
  work = join(home, "work");
  mkdirSync(work);
  mkdirSync(join(home, ".config", "rho"), { recursive: true });
  writeFileSync(
    join(home, ".config", "rho", "models.json"),
    JSON.stringify({
      providers: {
        local: { baseUrl: "https://models.example/v1", models: [{ id: "m" }] },
      },
    }),
  );
});
afterEach(() => rmSync(home, { recursive: true }));

function fake() {
  const existing: SandboxInfo[] = [];
  const calls: string[] = [];
  const sandboxes: Sandboxes = {
    list: async () => existing,
    create: async (name, folder) => {
      calls.push(`create ${folder}`);
      existing.push({ name, mounts: [folder] });
    },
    copyIn: async (_name, from, to) => {
      calls.push(`copy ${from} ${to}`);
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

function start(sandboxes: Sandboxes, piArgs: string[] = []) {
  return launch({ cwd: work, home, piArgs, sandboxes, notify: () => {} });
}

test("creates the sandbox once and sets it up on every launch", async () => {
  const { sandboxes, calls } = fake();
  const setUp = [
    `copy ${home}/.config/rho/models.json /home/agent/.pi/agent/models.json`,
    "allow models.example:443",
  ];
  expect(await start(sandboxes)).toBe(7);
  expect(calls).toEqual([`create ${work}`, ...setUp, "pi --model local/m"]);

  calls.length = 0;
  await start(sandboxes, ["--continue"]);
  expect(calls).toEqual([...setUp, "pi --model local/m --continue"]);
});

test("refuses a sandbox that has anything else mounted", async () => {
  const { sandboxes, existing, calls } = fake();
  await start(sandboxes);
  existing[0]?.mounts.push("/other");
  calls.length = 0;
  await expect(start(sandboxes)).rejects.toThrow("/other");
  expect(calls).toEqual([]);
});

test("explains a missing models.json before creating anything", async () => {
  const { sandboxes, calls } = fake();
  rmSync(join(home, ".config", "rho", "models.json"));
  await expect(start(sandboxes)).rejects.toThrow("No model is set up");
  expect(calls).toEqual([]);
});
