import { Command } from "commander";
import { expect, test } from "vitest";
import { type Plan, planId } from "../core/plan.ts";
import { addApprovalOptions, withApproval } from "./approval.ts";
import { fakeUi } from "./fake-prompts.ts";

const plan: Plan = { kind: "removeProfile", profile: "coding" };

async function run(options: object, asks = true) {
  const { ui, printed } = fakeUi();
  let done = false;
  const error = await withApproval(ui, options, async (approval) => {
    if (asks && !(await approval.confirm("Sure?"))) return;
    await approval.approve(plan);
    done = true;
  }).then(
    () => undefined,
    (error: Error & { code?: string }) => error,
  );
  return { done, error, printed };
}

test("a preview prints the plan with its ID, and does nothing", async () => {
  const { done, error, printed } = await run({ preview: true });
  expect({ done, error }).toEqual({ done: false, error: undefined });
  expect(JSON.parse(printed.join())).toEqual({ id: planId(plan), ...plan });
});

test("approving works only for the same plan", async () => {
  expect((await run({ approve: planId(plan) })).done).toBe(true);
  const other = planId({ ...plan, profile: "other" });
  for (const approve of [other, ""]) {
    const { done, error } = await run({ approve });
    expect(done).toBe(false);
    expect(error?.code).toBe("changed");
  }
});

test("without a preview, asks as before", async () => {
  expect((await run({})).error?.message).toContain("Use --yes to agree");
  expect((await run({ yes: true })).done).toBe(true);
  expect((await run({}, false)).done).toBe(true);
});

test("the options exclude each other", async () => {
  const parse = (...args: string[]) => {
    const command = addApprovalOptions(new Command(), "yes")
      .exitOverride()
      .configureOutput({ writeErr: () => {} });
    return () => command.parse(args, { from: "user" });
  };
  expect(parse("--yes", "--preview")).toThrow("cannot be used with");
  expect(parse("--yes", "--approve", "x")).toThrow("cannot be used with");
  expect(parse("--preview", "--approve", "x")).toThrow("cannot be used with");
  expect(parse("--approve", "x")).not.toThrow();
});
