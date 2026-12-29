import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Resource } from "./library.ts";
import {
  changeProfile,
  listProfiles,
  type Profile,
  type ProfileChanges,
  readProfile,
  resolveResources,
} from "./profile.ts";
import type { Scope } from "./resources.ts";
import { parseSettingArgs } from "./settings.ts";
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

const file = (id: string, scope: Scope = "user"): Resource => {
  const [useCase = "", folder = "", name = ""] = id.split("/");
  return { id, useCase, type: folder, name, folder, path: `/${id}`, scope };
};
const pack = (useCase: string, name: string, version: string): Resource => ({
  id: `${useCase}/packages/${name}`,
  useCase,
  type: "package",
  name,
  source: `npm:${name}@${version}`,
  version,
});

const library = [
  file("c/skills/x"),
  file("c/skills/y", "repo"),
  file("c/prompts/z.md"),
  pack("c", "ms", "2.0.0"),
  file("d/skills/w"),
  file("d/skills/X"),
  pack("d", "ms", "3.0.0"),
  file("e/skills/v"),
  pack("e", "ms", "2.0.0"),
  pack("e", "other", "1.0.0"),
];

const empty: Profile = { name: "a", resources: [], packages: [], settings: {} };
const packages = (...sources: string[]) =>
  sources.map((source) => {
    const [name = "", version = ""] = source.split("@");
    return { source: `npm:${source}`, name, version };
  });
/** The names, scopes and packages after a change. */
function change(profile: Partial<Profile>, changes: ProfileChanges) {
  const after = changeProfile({ ...empty, ...profile }, changes, library);
  return [
    ...after.resources.map(({ resource, scope }) => `${resource} ${scope}`),
    ...after.packages.map(({ source }) => source),
  ];
}
const all = ["c/skills/x user", "c/skills/y repo", "c/prompts/z.md user"];

test("adds and removes resources, use-cases and packages", () => {
  expect(change({}, { add: ["c"] })).toEqual([...all, "npm:ms@2.0.0"]);
  expect(change({}, { add: ["c/skills/y", "e/packages/other"] })).toEqual([
    "c/skills/y repo",
    "npm:other@1.0.0",
  ]);
  const both = {
    resources: [pick("c/skills/x"), pick("d/skills/w")],
    packages: packages("ms@2.0.0"),
  } as Partial<Profile>;
  expect(change(both, { remove: ["c"] })).toEqual(["d/skills/w user"]);
  expect(change(both, { remove: ["c/packages/ms", "d"] })).toEqual([
    "c/skills/x user",
  ]);
});

test("a resource's own name wins over its use-case", () => {
  expect(change({}, { add: ["c"], remove: ["c/skills/x"] })).toEqual([
    ...all.slice(1),
    "npm:ms@2.0.0",
  ]);
  const { resources } = changeProfile(empty, { add: ["c"] }, library);
  expect(change({ resources }, { remove: ["c"], add: ["c/skills/y"] })).toEqual(
    ["c/skills/y repo"],
  );
  expect(
    change({ resources }, { repoLevel: ["c"], userLevel: ["c/skills/y"] }),
  ).toEqual(["c/skills/x repo", "c/skills/y user", "c/prompts/z.md repo"]);
});

test("keeps the order and scopes, and appends new picks", () => {
  const resources = [pick("d/skills/w", "repo"), pick("c/skills/y")];
  expect(
    change({ resources } as Partial<Profile>, { add: ["c", "d/skills/w"] }),
  ).toEqual([
    "d/skills/w repo",
    "c/skills/y user",
    "c/skills/x user",
    "c/prompts/z.md user",
    "npm:ms@2.0.0",
  ]);
});

test("changes only what is named", () => {
  const profile = {
    resources: [pick("c/skills/gone"), pick("old/skills/gone2")],
    packages: packages("ms@1.0.0", "by-hand@1.0.0"),
    settings: { theme: "dark" },
  } as Partial<Profile>;
  const before = change(profile, {});
  expect(change(profile, { add: ["d/skills/w"] })).toEqual([
    ...before.slice(0, 2),
    "d/skills/w user",
    ...before.slice(2),
  ]);
  expect(change(profile, { add: ["c/packages/ms"] })).toEqual([
    ...before.slice(0, 2),
    "npm:ms@2.0.0",
    "npm:by-hand@1.0.0",
  ]);
  const remove = ["c/skills/gone", "old", "by-hand"];
  expect(change(profile, { remove })).toEqual(["npm:ms@1.0.0"]);
  expect(change(profile, { repoLevel: ["old"] })).toContain(
    "old/skills/gone2 repo",
  );
});

test("removes a package by its name in any use-case that has it", () => {
  const profile = {
    resources: [pick("e/skills/v")],
    packages: packages("ms@2.0.0"),
  } as Partial<Profile>;
  expect(change(profile, { remove: ["e/packages/ms"] })).toEqual([
    "e/skills/v user",
  ]);
  expect(
    change(profile, { remove: ["c/packages/ms"], add: ["d/packages/ms"] }),
  ).toEqual(["e/skills/v user", "npm:ms@3.0.0"]);
});

test("sets and unsets settings", () => {
  const profile = { ...empty, settings: { theme: "dark", a: 1 } };
  const changes = { set: { a: { b: 2 }, c: null }, unset: ["theme"] };
  expect(changeProfile(profile, changes, library).settings).toEqual({
    a: { b: 2 },
    c: null,
  });
});

test("a profile can lose its last resource, and its list of models", () => {
  const profile = {
    ...empty,
    resources: [{ resource: "c/skills/x", scope: "user" as const }],
    models: ["a/1"],
  };
  const changes = { remove: ["c"], defaultModels: true };
  expect(changeProfile(profile, changes, library)).toEqual(empty);
});

test.each<[string, ProfileChanges, string]>([
  ["one name added and removed", { add: ["c"], remove: ["c"] }, "is in both"],
  [
    "one name with two scopes",
    { repoLevel: ["c"], userLevel: ["c"] },
    "is in both",
  ],
  [
    "one setting set and unset",
    { set: { theme: "x" }, unset: ["theme"] },
    "is in both",
  ],
  ["adding an unknown name", { add: ["skills/x"] }, "library has no"],
  ["removing an unknown name", { remove: ["nope"] }, "Neither the library"],
  [
    "a scope for an unpicked one",
    { repoLevel: ["d/skills/w"] },
    "doesn't pick",
  ],
  ["a scope for a package", { repoLevel: ["c/packages/ms"] }, "is a package"],
  ["a name that is picked already", { add: ["d/skills/X"] }, "same name"],
  ["two new picks with one name", { add: ["c", "d/skills/X"] }, "same name"],
  [
    "two versions of a package",
    { add: ["c/packages/ms", "d/packages/ms"] },
    "Pick one",
  ],
  ["unsetting an unknown setting", { unset: ["nope"] }, 'no setting "nope"'],
  [
    "a setting that rho controls",
    { set: parseSettingArgs(["sessionDir=/tmp"]) },
    "can't include sessionDir",
  ],
])("refuses %s", (_name, changes, message) => {
  const profile = {
    resources: [pick("c/skills/x")],
    packages: packages("ms@2.0.0"),
    settings: { theme: "dark" },
  } as Partial<Profile>;
  expect(() => change(profile, changes)).toThrow(message);
});
