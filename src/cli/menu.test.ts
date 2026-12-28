import { expect, test } from "vitest";
import { fakeSandboxes } from "../core/test-helpers.ts";
import { type Answer, fakeUi } from "./fake-prompts.ts";
import { chooseCommand } from "./menu.ts";
import { type Actions, createProgram } from "./program.ts";
import type { Prompts } from "./prompts.ts";

async function menu(...answers: Answer[]) {
  const { ui, asked } = fakeUi(answers);
  const program = createProgram("1.2.3", [], {} as Actions, {
    cwd: "/nowhere",
    home: "/nowhere",
    sandboxes: fakeSandboxes().sandboxes,
    ui,
  });
  const args = await chooseCommand(program, ui.prompts as Prompts);
  return { args, asked, program };
}

const firstWords = (labels: string[] = []) =>
  labels.map((label) => label.split(" ")[0]);

test("lists every command, and those in each group", async () => {
  const { asked, program } = await menu();
  expect(firstWords(asked[0]?.choices)).toEqual(
    program.commands.map((command) => command.name()),
  );
  for (const group of program.commands) {
    if (group.commands.length === 0 || group.name() === "wizard") continue;
    const { asked, args } = await menu(group.name());
    expect(args).toBeUndefined();
    expect(asked[1]?.message).toBe(`rho ${group.name()}`);
    expect(firstWords(asked[1]?.choices)).toEqual(
      group.commands.map((command) => command.name()),
    );
  }
});

test("returns the arguments of the chosen command", async () => {
  expect((await menu("doctor")).args).toEqual(["doctor"]);
  expect((await menu("wizard")).args).toEqual(["wizard"]);
  expect((await menu("profile", "list")).args).toEqual(["profile", "list"]);
});

test("returns nothing if cancelled", async () => {
  expect((await menu()).args).toBeUndefined();
});
