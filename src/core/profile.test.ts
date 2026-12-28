import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { listProfiles, readProfile, resolveResources } from "./profile.ts";
import { tempHome, write } from "./test-helpers.ts";

let home: string;
beforeEach(() => {
  home = tempHome();
});
afterEach(() => rmSync(home, { recursive: true }));

const valid = { schemaVersion: 1, name: "a" };
const pick = (resource: unknown, scope: unknown = "user") => ({
  resource,
  scope,
});
const save = (data: unknown) =>
  write(home, "profiles/a.json", JSON.stringify(data));

test("reads a profile with only the required fields", async () => {
  save(valid);
  write(home, "profiles/.hidden.json", "{");
  expect(await listProfiles(home)).toEqual([
    { name: "a", resources: [], packages: [], settings: {} },
  ]);
});

test.each<[string, object | null, string]>([
  ["null", null, "schemaVersion"],
  ["another version", { schemaVersion: 2 }, "schemaVersion"],
  ["another name", { name: "b" }, 'name must be "a"'],
  ["an unknown field", { network: {} }, 'no field "network"'],
  ["resources that aren't a list", { resources: {} }, "must be a list"],
  [
    "a resource with no scope",
    { resources: [{ resource: "c/skills/x" }] },
    "needs a scope",
  ],
  ["a bare name", { resources: [pick("commit")] }, "needs a resource"],
  [
    "a path that leaves the library",
    { resources: [pick("c/skills/..")] },
    "needs a resource",
  ],
  ["an unknown type", { resources: [pick("c/themes/x")] }, "needs a resource"],
  [
    "a package as a resource",
    { resources: [pick("c/packages/ms")] },
    "is a package",
  ],
  [
    "one name twice",
    { resources: [pick("c/skills/x"), pick("d/skills/x", "repo")] },
    "same name",
  ],
  [
    "one resource twice",
    { resources: [pick("c/skills/x"), pick("c/skills/x")] },
    "listed twice",
  ],
  ["an unpinned package", { packages: ["npm:ms"] }, "exact version"],
  [
    "packages in settings",
    { settings: { packages: [] } },
    "can't include packages",
  ],
  [
    "project trust in settings",
    { settings: { defaultProjectTrust: "never" } },
    "can't include defaultProjectTrust",
  ],
  ["settings that aren't an object", { settings: [] }, "must be an object"],
])("refuses %s, and names the file", async (_name, change, message) => {
  save(change && { ...valid, ...change });
  await expect(readProfile(home, "a")).rejects.toThrow(message);
  await expect(readProfile(home, "a")).rejects.toThrow(
    join(home, "profiles", "a.json"),
  );
});

test("allows one name for two types", async () => {
  save({
    ...valid,
    resources: [pick("c/agents/x.md"), pick("c/prompts/x.md")],
  });
  expect((await readProfile(home, "a")).resources).toHaveLength(2);
});

test("refuses to use a profile whose resources are missing", async () => {
  save({ ...valid, resources: [pick("c/skills/x")] });
  const profile = await readProfile(home, "a");
  expect(() => resolveResources(profile, [])).toThrow("c/skills/x");
});
