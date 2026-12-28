import { expect, test } from "vitest";
import { UserError } from "../core/errors.ts";
import { CHECKS_FAILED } from "./doctor-command.ts";
import { describeError } from "./json-errors.ts";

const error = new UserError("It is\nstopped", "sandbox-stopped");

test.each([
  ["project", "show", "--json"],
  ["init", "--preview"],
  ["init", "--approve", "x"],
  ["init", "--approve=x"],
  ["model", "add", "--json-input"],
])("prints an error as one line of JSON for %s %s %s", (...args) => {
  const line = describeError(args, error) ?? "";
  expect(line).not.toContain("\n");
  expect(JSON.parse(line)).toEqual({
    error: { code: "sandbox-stopped", message: "It is\nstopped" },
  });
  const plain = describeError(args, new UserError("x")) ?? "";
  expect(JSON.parse(plain).error.code).toBe("other");
});

test("prints no JSON unless it was asked for, or after doctor's checks", () => {
  expect(describeError(["project", "show"], error)).toBeUndefined();
  const failed = new UserError("1 check failed.", CHECKS_FAILED);
  expect(describeError(["doctor", "--json"], failed)).toBeUndefined();
});
