import { PassThrough } from "node:stream";
import { stripVTControlCharacters } from "node:util";
import { expect, test } from "vitest";
import { UserError } from "../core/errors.ts";
import { clackPrompts, type Prompts, problemOf } from "./prompts.ts";

const UP = "\u001b[A";
const DOWN = "\u001b[B";
const ENTER = "\r";
const ESC = "\u001b";
const CTRL_C = "\u0003";
const CTRL_D = "\u0004";

/** Asks a question with real Clack, and presses keys once it is on screen. */
async function press<T>(
  ask: (prompts: Prompts) => Promise<T>,
  keys: string[],
  { rows = 24, columns = 80 } = {},
) {
  const input = new PassThrough();
  const output = Object.assign(new PassThrough(), { rows, columns });
  /** What Clack wrote each time, without colours. */
  const frames: string[] = [];
  output.on("data", (chunk) => {
    frames.push(stripVTControlCharacters(String(chunk)));
  });
  const answer = ask(clackPrompts({ input, output }));
  for (const key of keys) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    input.write(key);
  }
  return { answer: await answer, frames, shown: frames.join("") };
}

const choices = (...values: (string | null)[]) =>
  values.map((value) => ({ value, label: value ?? "none" }));

test("select moves with the arrows, and can return null", async () => {
  const ask = (prompts: Prompts) =>
    prompts.select({ message: "Which?", choices: choices("a", "b", null) });
  expect((await press(ask, [ENTER])).answer).toBe("a");
  expect((await press(ask, [DOWN, ENTER])).answer).toBe("b");
  expect((await press(ask, [UP, ENTER])).answer).toBeNull();
});

test("select can start on another choice", async () => {
  const from = (initial: string | null) => (prompts: Prompts) =>
    prompts.select({
      message: "Which?",
      choices: choices("a", "b", null),
      initial,
    });
  expect((await press(from("b"), [ENTER])).answer).toBe("b");
  expect((await press(from(null), [ENTER])).answer).toBeNull();
  expect((await press(from("gone"), [ENTER])).answer).toBe("a");
});

test("selectMany keeps the order of the list", async () => {
  const ask = (prompts: Prompts) =>
    prompts.selectMany({
      message: "Which?",
      choices: choices("a", "b", "c"),
      initial: ["c"],
    });
  expect((await press(ask, [" ", ENTER])).answer).toEqual(["a", "c"]);
  expect((await press(ask, [UP, " ", UP, " ", ENTER])).answer).toEqual(["b"]);
});

test("selectMany needs a pick, unless it is optional", async () => {
  const ask = (optional: boolean) => (prompts: Prompts) =>
    prompts.selectMany({ message: "Which?", choices: choices("a"), optional });
  const { answer, shown } = await press(ask(false), [ENTER, " ", ENTER]);
  expect(answer).toEqual(["a"]);
  expect(shown).toContain("select at least one");
  expect((await press(ask(true), [ENTER])).answer).toEqual([]);
});

test("space on a group picks or clears all of it", async () => {
  const ask = (prompts: Prompts) =>
    prompts.selectMany({
      message: "Which?",
      choices: ["a1", "a2", "b1"].map((value) => ({
        value,
        label: value,
        group: value.slice(0, 1),
      })),
      initial: ["b1"],
    });
  expect((await press(ask, [" ", ENTER])).answer).toEqual(["a1", "a2", "b1"]);
  expect((await press(ask, [" ", " ", ENTER])).answer).toEqual(["b1"]);
  // One of a group.
  expect((await press(ask, [DOWN, " ", ENTER])).answer).toEqual(["a1", "b1"]);
});

test("confirm means No unless the user changes it", async () => {
  const ask = (prompts: Prompts) => prompts.confirm("Sure?");
  expect((await press(ask, [ENTER])).answer).toBe(false);
  expect((await press(ask, ["y"])).answer).toBe(true);
  expect((await press(ask, ["n"])).answer).toBe(false);
  expect((await press(ask, [DOWN, ENTER])).answer).toBe(true);
  const yes = (prompts: Prompts) => prompts.confirm("Sure?", true);
  expect((await press(yes, [ENTER])).answer).toBe(true);
});

test("confirm prints a long question once, and redraws only its end", async () => {
  const folders = Array.from({ length: 60 }, (_, i) => `/code/${i}`);
  const question = `Folders:\n${folders.join("\n")}\nDelete them?`;
  const { answer, shown } = await press(
    (prompts) => prompts.confirm(question),
    [DOWN, UP, DOWN, ENTER],
  );
  expect(answer).toBe(true);
  expect(shown.split("/code/59\n")).toHaveLength(2);
});

test("every question can be cancelled", async () => {
  const questions: ((prompts: Prompts) => Promise<unknown>)[] = [
    (prompts) => prompts.select({ message: "?", choices: choices("a") }),
    (prompts) => prompts.selectMany({ message: "?", choices: choices("a") }),
    (prompts) =>
      prompts.selectMany({
        message: "?",
        choices: [{ value: "a", label: "a", group: "g" }],
      }),
    (prompts) => prompts.text({ message: "?", initial: "x" }),
    (prompts) => prompts.confirm("?"),
  ];
  for (const ask of questions) {
    for (const key of [CTRL_C, CTRL_D, ESC]) {
      expect((await press(ask, [key])).answer).toBeUndefined();
    }
  }
});

test("a text answer with a problem can be corrected", async () => {
  const seen: string[] = [];
  const { answer, shown } = await press(
    (prompts) =>
      prompts.text({
        message: "Name",
        validate: async (text) => {
          seen.push(text);
          return text === "abc" ? undefined : `"${text}" is wrong`;
        },
      }),
    [ENTER, "ab", ENTER, "c ", ENTER],
  );
  expect(answer).toBe("abc");
  expect(shown).toContain("Type an answer");
  expect(shown).toContain('"ab" is wrong');
  // An empty answer never gets as far as `validate`.
  expect(seen).toEqual(["ab", "abc"]);
});

test("a text answer can start from a suggestion", async () => {
  const ask = (prompts: Prompts) =>
    prompts.text({ message: "Name", initial: "local" });
  expect((await press(ask, [ENTER])).answer).toBe("local");
  expect((await press(ask, ["-2", ENTER])).answer).toBe("local-2");
});

test("a slow check can be cancelled, whatever it finds later", async () => {
  for (const key of [CTRL_C, CTRL_D, ESC]) {
    let finish = (_problem: string) => {};
    const { answer, frames } = await press(
      (prompts) =>
        prompts.text({
          message: "URL",
          validate: () =>
            new Promise((resolve) => {
              finish = resolve;
            }),
        }),
      ["x", ENTER, key],
    );
    expect(answer).toBeUndefined();
    const before = frames.length;
    finish("too late");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(frames).toHaveLength(before);
  }
});

test("a list longer than the window scrolls to the choice", async () => {
  const values = Array.from({ length: 60 }, (_, i) => `item-${i}`);
  const { answer, frames } = await press(
    (prompts) =>
      prompts.select({ message: "Which?", choices: choices(...values) }),
    [UP, ENTER],
  );
  expect(answer).toBe("item-59");
  for (const frame of frames) {
    expect(frame.split("\n").length).toBeLessThanOrEqual(24);
  }
});

test("problemOf hides nothing but a UserError", async () => {
  const fail = (error: Error) => () => {
    throw error;
  };
  expect(await problemOf(() => {})).toBeUndefined();
  expect(await problemOf(fail(new UserError("bad")))).toBe("bad");
  await expect(problemOf(fail(new TypeError("bug")))).rejects.toThrow("bug");
});
