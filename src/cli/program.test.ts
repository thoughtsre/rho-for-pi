import { expect, test } from "vitest";
import { createProgram, splitArgs } from "./program.ts";

async function run(...args: string[]) {
  let out = "";
  let err = "";
  const launches: string[][] = [];
  const { own, pi } = splitArgs(args);
  const program = createProgram("1.2.3", pi, {
    launch: async (piArgs) => {
      launches.push(piArgs);
    },
  })
    .exitOverride()
    .configureOutput({
      writeOut: (text) => {
        out += text;
      },
      writeErr: (text) => {
        err += text;
      },
    });
  let code = 0;
  try {
    await program.parseAsync(own, { from: "user" });
  } catch (error) {
    code = (error as { exitCode: number }).exitCode;
  }
  return { out, err, code, launches };
}

test("prints its version without launching", async () => {
  const result = await run("--version");
  expect(result).toEqual({ out: "1.2.3\n", err: "", code: 0, launches: [] });
});

test("launches with no arguments", async () => {
  expect((await run()).launches).toEqual([[]]);
});

test("passes everything after -- to Pi", async () => {
  const result = await run("--", "--continue", "--version", "--");
  expect(result.launches).toEqual([["--continue", "--version", "--"]]);
});

test("rejects an unknown command without launching", async () => {
  const result = await run("nonsense");
  expect(result.err).toContain("error:");
  expect(result.code).toBe(1);
  expect(result.launches).toEqual([]);
});
