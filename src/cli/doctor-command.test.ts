import { Command } from "commander";
import { expect, test } from "vitest";
import type { Check } from "../core/doctor.ts";
import { addDoctorCommand } from "./doctor-command.ts";
import { fakeUi } from "./fake-prompts.ts";

const check = (status: Check["status"]): Check => ({
  name: `A ${status}`,
  group: "machine",
  status,
  message: "because",
});

async function run(statuses: Check["status"][], ...options: string[]) {
  const { ui, printed, busy } = fakeUi();
  const program = new Command();
  const actions = { doctor: async () => statuses.map(check) };
  addDoctorCommand(program, actions, ui);
  const error = await program
    .parseAsync(["doctor", ...options], { from: "user" })
    .then(
      () => undefined,
      (error: Error) => error.message,
    );
  return { out: printed.join("\n"), error, busy };
}

test("prints each check, and succeeds unless one failed", async () => {
  expect(await run(["pass", "warn", "skip"])).toEqual({
    out: "✓ A pass: because\n! A warn: because\n- A skip: because",
    error: undefined,
    busy: ["Checking"],
  });
});

test("counts the failures", async () => {
  expect(await run(["fail"])).toEqual({
    out: "✗ A fail: because",
    error: "1 check failed.",
    busy: ["Checking"],
  });
  expect((await run(["fail", "pass", "fail"])).error).toBe("2 checks failed.");
});

test("prints only JSON on request, even if a check failed", async () => {
  const { out, error, busy } = await run(["pass", "fail"], "--json");
  expect(JSON.parse(out)).toEqual([check("pass"), check("fail")]);
  expect(error).toBe("1 check failed.");
  expect(busy).toEqual([]);
});
