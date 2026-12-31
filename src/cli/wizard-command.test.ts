import { expect, test } from "vitest";
import type { Change } from "../core/draft-changes.ts";
import { fakeSandboxes } from "../core/test-helpers.ts";
import type { Decision, WizardResult } from "../core/wizard.ts";
import { wizardPrompt } from "../core/wizard-prompt.ts";
import { type Answer, fakeUi } from "./fake-prompts.ts";
import { type Actions, createProgram } from "./program.ts";
import { describeChanges } from "./wizard-command.ts";
import { commandHelp, createWizardProgram } from "./wizard-program.ts";

const changes: Change[] = [
  {
    ...{ action: "added", name: "server address of new", risk: "server" },
    path: "models.json",
    details: ["now https://new.example/v1 (new.example)"],
  },
  {
    action: "added",
    name: "extension a/extensions/x.ts",
    path: "library/use-cases/a/extensions/x.ts",
    details: [],
    risk: "code",
  },
  {
    action: "changed",
    name: "profile p\n  added  \u001b[2K",
    path: "library/profiles/p.json",
    details: [],
  },
];

const context = (ui: ReturnType<typeof fakeUi>["ui"]) => ({
  ...{ cwd: "/nowhere", home: "/nowhere", ui },
  sandboxes: fakeSandboxes().sandboxes,
});

async function run(answers?: Answer[]) {
  const fake = fakeUi(answers);
  let decision: Decision | undefined;
  const actions: Pick<Actions, "wizard"> = {
    async wizard({ decide }): Promise<WizardResult> {
      decision = await decide?.({ changes, diff: async () => "THE DIFF" });
      return { outcome: "saved", code: 0 };
    },
  };
  const program = createProgram(
    "1.2.3",
    [],
    actions as Actions,
    context(fake.ui),
  );
  const error = await program.parseAsync(["wizard"], { from: "user" }).then(
    () => undefined,
    (error: Error) => error.message,
  );
  const { asked, printed, notified } = fake;
  return { decision, error, asked, printed, notified };
}

test("shows the changes, then the full diff on request", async () => {
  const { decision, asked, notified, printed } = await run([
    "Show the full diff",
    "Save them",
  ]);
  expect(decision).toBe("save");
  expect(asked).toHaveLength(2);
  expect(notified.join("\n")).toContain("(new.example)");
  expect(notified.at(-1)).toBe("THE DIFF");
  expect(printed.join()).toContain("rho init");
});

test("decides nothing if cancelled, and needs a terminal", async () => {
  expect((await run(["Discard them"])).decision).toBe("discard");
  expect((await run([])).decision).toBe("keep");
  expect((await run()).error).toContain("needs a terminal");
});

test("puts risky changes first, and one change on each line", () => {
  expect(describeChanges(changes)).toEqual([
    "",
    "Check these first. They choose where prompts and code go, or who can use your keys and logins:",
    "  added    server address of new",
    "             now https://new.example/v1 (new.example)",
    "",
    "Check this code. It will run in the sandboxes of projects that use it:",
    "  added    extension a/extensions/x.ts",
    "",
    "Other changes:",
    "  changed  profile p<U+000A>  added  <U+001B>[2K",
    "",
  ]);
});

test("Pi's prompt names only commands that exist", () => {
  const { ui } = fakeUi();
  const wizard = createWizardProgram("1.2.3", context(ui));
  const places = { draft: "/draft", work: "/work" };
  const known = {
    keys: [{ name: "SEARCH_API_KEY", hosts: ["a.example", "b.example"] }],
    servers: [],
  };
  const prompt = wizardPrompt(places, known, commandHelp(wizard));
  expect(prompt).toContain("  - SEARCH_API_KEY: a.example, b.example\n");
  expect(prompt).toContain("Remote MCP servers:\n  - none\n");
  const full = createProgram("1.2.3", [], {} as Actions, context(ui));
  // Its own text puts each command in backticks, and can wrap after a word.
  const mentioned = [...prompt.matchAll(/`rho\s+([a-z][^`]*)`/g)].map(
    ([, command = ""]) => command.split(/\s+/),
  );
  expect(mentioned.length).toBeGreaterThan(3);
  for (const [name, sub, ...rest] of mentioned) {
    const command = full.commands.find((item) => item.name() === name);
    expect(command, name).toBeDefined();
    const found = command?.commands.find((item) => item.name() === sub);
    if (command?.commands.length) expect(found, sub).toBeDefined();
    const long = (found ?? command)?.options.map((option) => option.long);
    for (const word of [sub, ...rest]) {
      if (word?.startsWith("--")) expect(long).toContain(word);
    }
  }
  for (const name of ["resource add", "profile edit", "model add"]) {
    expect(prompt).toContain(`Usage: rho ${name}`);
  }
});
