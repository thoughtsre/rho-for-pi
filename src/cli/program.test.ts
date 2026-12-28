import { expect, test } from "vitest";
import { createProgram } from "./program.ts";

function run(...args: string[]) {
  let out = "";
  let err = "";
  const program = createProgram("1.2.3")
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
    program.parse(args, { from: "user" });
  } catch (error) {
    code = (error as { exitCode: number }).exitCode;
  }
  return { out, err, code };
}

test("prints its version", () => {
  expect(run("--version")).toEqual({ out: "1.2.3\n", err: "", code: 0 });
});

test("prints help", () => {
  const result = run("--help");
  expect(result.out).toContain("Usage: rho");
  expect(result.code).toBe(0);
});

test("rejects an unknown command", () => {
  const result = run("nonsense");
  expect(result.err).toContain("error:");
  expect(result.code).toBe(1);
});
