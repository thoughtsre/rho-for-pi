import { expect, test } from "vitest";
import { fakeUi } from "./fake-prompts.ts";
import { confirmer, printOver, spin } from "./ui.ts";

const ERASE = "\u001b[2K";

test("a spinner fits on one line, and leaves nothing behind", async () => {
  let text = "";
  const output = { columns: 10, write: (part: string) => (text += part) };
  const result = await spin(output, "a longish message", async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    return 7;
  });
  expect(result).toBe(7);
  const [, ...frames] = text.split(ERASE);
  expect(frames.pop()).toBe("");
  expect(frames.length).toBeGreaterThan(1);
  for (const frame of frames) expect(frame).toMatch(/^. a longi\r$/);
});

test("a spinner stops if the work fails", async () => {
  let text = "";
  const output = { write: (part: string) => (text += part) };
  const failing = spin(output, "x", async () => {
    throw new Error("broken");
  });
  await expect(failing).rejects.toThrow("broken");
  const before = text;
  expect(before.endsWith(ERASE)).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(text).toBe(before);
});

test("a message replaces the spinner, and stays plain in a file", () => {
  const print = (isTTY: boolean) => {
    let text = "";
    printOver({ isTTY, write: (part) => (text += part) }, "hello");
    return text;
  };
  expect(print(true)).toBe(`${ERASE}hello\n`);
  expect(print(false)).toBe("hello\n");
});

test("only a yes confirms, and --yes skips the question", async () => {
  const sure = (answers?: boolean[], yes?: boolean) =>
    confirmer(fakeUi(answers).ui, yes)("Sure?");
  expect(await sure([true])).toBe(true);
  expect(await sure([false])).toBe(false);
  expect(await sure([])).toBe(false);
  expect(await sure(undefined, true)).toBe(true);
  await expect(sure()).rejects.toThrow("--yes");
});
