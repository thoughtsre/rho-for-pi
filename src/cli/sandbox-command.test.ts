import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { sandboxName } from "../core/names.ts";
import { fakeSandboxes, tempHome, write } from "../core/test-helpers.ts";
import { type Actions, createProgram } from "./program.ts";

let home: string;
beforeEach(() => {
  home = tempHome();
});
afterEach(() => rmSync(home, { recursive: true }));

test("lists sandboxes under column titles, except in JSON", async () => {
  const fake = fakeSandboxes();
  const list = async (...options: string[]) => {
    const lines: string[] = [];
    const program = createProgram("1.2.3", [], {} as Actions, {
      libraryDir: join(home, ".config/rho/library"),
      cwd: home,
      home,
      sandboxes: fake.sandboxes,
      ui: {
        print: (line) => lines.push(line),
        notify: () => {},
        terminal: undefined,
      },
    });
    const args = ["sandbox", "list", ...options];
    await program.parseAsync(args, { from: "user" });
    return lines.join("\n");
  };
  expect(await list()).toBe('No sandboxes yet. "rho launch" creates one.');
  expect(await list("--json")).toBe("[]");

  const folder = join(home, "repo");
  mkdirSync(folder);
  const project = { schemaVersion: 1, id: "app", folder };
  write(home, ".config/rho/projects/app/project.json", JSON.stringify(project));
  const gone = join(home, "gone");
  const [first, second] = [folder, gone].map((mount, i) => {
    const name = sandboxName("app", mount);
    fake.existing.push({ name, mounts: [mount], running: i === 0 });
    return name;
  });
  const title = "SANDBOX".padEnd(first?.length ?? 0);
  expect((await list()).split("\n")).toEqual([
    `${title}  PROJECT  STATUS   WORKSPACE`,
    `${first}  app      running  ${folder}`,
    `${second}  app      stopped  ${gone}  (folder not found)`,
  ]);
  expect(JSON.parse(await list("--json"))).toHaveLength(2);
});
