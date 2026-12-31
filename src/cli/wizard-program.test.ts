import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { fakeSandboxes, git, tempHome, write } from "../core/test-helpers.ts";
import { fakeUi } from "./fake-prompts.ts";
import { type Actions, createProgram } from "./program.ts";
import {
  commandHelp,
  createWizardProgram,
  UNAVAILABLE,
} from "./wizard-program.ts";

let draft: string;

beforeEach(() => {
  draft = tempHome();
});
afterEach(() => rmSync(draft, { recursive: true }));

async function rho(command: string) {
  const { ui, printed } = fakeUi();
  const program = createWizardProgram("1.2.3", { cwd: draft, home: draft, ui });
  const error = await program
    .parseAsync(command.split(" "), { from: "user" })
    .then(
      () => undefined,
      (error: Error) => error.message,
    );
  return { out: printed.join("\n"), error };
}

test("changes the settings in the draft", async () => {
  write(draft, "work/skills/think/SKILL.md", "Think.");
  await rho("resource add work/skills/think --use-case shared");
  await rho(
    "profile create research --add shared --set hideThinkingBlock=true",
  );
  await rho(
    "model add m2 --url https://new.invalid/v1 --name new --context-window 8192",
  );
  const storage = join(draft, ".config", "rho");
  const profile = readFileSync(
    join(storage, "library", "profiles", "research.json"),
    "utf8",
  );
  expect(JSON.parse(profile)).toMatchObject({
    resources: [{ resource: "shared/skills/think", scope: "user" }],
    settings: { hideThinkingBlock: true },
  });
  expect(git(join(storage, "library"), "log", "--format=%s")).toContain(
    "Save profile research",
  );
  expect(readFileSync(join(storage, "models.json"), "utf8")).toContain(
    "https://new.invalid/v1",
  );
});

test("never asks, because Pi can't answer", async () => {
  write(draft, "work/skills/think/SKILL.md", "Think.");
  await rho("resource add work/skills/think --use-case shared");
  const { error } = await rho("resource remove shared/skills/think");
  expect(error).toContain("--yes");
  expect((await rho("resource list")).out).toContain("shared/skills/think");
});

test.each([
  "launch my-app",
  "init --profile research --update",
  "project list --json",
  "sandbox --help",
])("explains that the user must run it: rho %s", async (command) => {
  const { error } = await rho(command);
  expect(error).toContain(`"rho ${command.split(" ")[0]}" isn't available`);
  expect(error).toContain("after they exit Pi");
});

test("every command is either available or explained", () => {
  const names = (program: ReturnType<typeof createProgram>) =>
    program.commands.map((command) => command.name()).sort();
  const { ui } = fakeUi();
  const full = createProgram("1.2.3", [], {} as Actions, {
    cwd: draft,
    home: draft,
    sandboxes: fakeSandboxes().sandboxes,
    ui,
  });
  const wizard = createWizardProgram("1.2.3", { cwd: draft, home: draft, ui });
  expect(names(wizard)).toEqual(expect.arrayContaining(names(full)));
  const help = commandHelp(wizard);
  for (const name of UNAVAILABLE) expect(help).not.toContain(`rho ${name}`);
  for (const group of wizard.commands) {
    for (const command of group.commands) {
      expect(help).toContain(`Usage: rho ${group.name()} ${command.name()}`);
      for (const { long } of command.options) expect(help).toContain(long);
    }
  }
});

test("can list a model with a key in a profile, but not add one", async () => {
  const add = "model add m2 --url https://new.invalid/v1 --context-window 9";
  const { error } = await rho(`${add} --key`);
  expect(error).toContain("after they exit Pi");
  const file = join(draft, ".config", "rho", "models.json");
  expect(readFileSync(file, "utf8")).not.toContain("m2");

  const data = JSON.parse(readFileSync(file, "utf8"));
  data.providers.paid = {
    baseUrl: "https://paid.invalid/v1",
    apiKey: "sbx-paid",
    models: [{ id: "p" }],
  };
  write(draft, ".config/rho/models.json", JSON.stringify(data));
  await rho("profile create research --models paid/p");
  const { out } = await rho("profile show research --json");
  expect(JSON.parse(out).models).toEqual(["paid/p"]);
});

test("can list keys and servers in a profile, but not add them", async () => {
  await rho(
    "profile create research --keys SEARCH_API_KEY --mcp-servers notion",
  );
  const { out } = await rho("profile show research --json");
  expect(JSON.parse(out)).toMatchObject({
    keys: ["SEARCH_API_KEY"],
    mcpServers: ["notion"],
  });
  for (const command of ["key add A_KEY --host a.example", "mcp list"]) {
    expect((await rho(command)).error).toContain("after they exit Pi");
  }
});
