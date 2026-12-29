import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  assertGroupName,
  assertNoDependencies,
  isResourceName,
  packageSource,
  parsePackage,
  parsePackages,
  RESOURCE_TYPES,
  unpinnedName,
} from "./resources.ts";
import { tempHome, write } from "./test-helpers.ts";

test("reads a package's name and version", () => {
  expect(parsePackage("npm:@tintinweb/pi-subagents@0.27.0")).toEqual({
    source: "npm:@tintinweb/pi-subagents@0.27.0",
    name: "@tintinweb/pi-subagents",
    version: "0.27.0",
  });
  expect(parsePackage("npm:ms@2.1.3-rc.1").version).toBe("2.1.3-rc.1");
});

test.each([
  "npm:ms",
  "npm:ms@latest",
  "npm:ms@^2.1.3",
  "npm:ms@2",
  "npm:@scope@1.2.3",
  "npm:../ms@1.2.3",
  "npm:ms@1.2.3 --global",
])("refuses %s, which has no exact version or name", (source) => {
  expect(() => parsePackage(source)).toThrow("exact version");
});

test.each(["git:github.com/a/b@v1", "./local", 3, { source: "npm:ms@2.1.3" }])(
  "refuses package source %j",
  (source) => {
    expect(() => parsePackage(source)).toThrow("isn't supported");
  },
);

test.each([
  ["@a/b", "npm:@a/b"],
  ["@a/b@1.2.3", "npm:@a/b@1.2.3"],
  ["b@1.2.3", "npm:b@1.2.3"],
  ["b@latest", "npm:b@latest"],
  ["npm:b", "npm:b"],
  ["npm:@a/b@1.2.3", "npm:@a/b@1.2.3"],
  ["git:github.com/a/b@v1", "git:github.com/a/b@v1"],
  ["b", undefined],
  ["./b@1.2.3", undefined],
  ["~/b@1.2.3", undefined],
  ["/x/b@1.2.3", undefined],
  ["x/b@1.2.3", undefined],
  ["@a", undefined],
  ["@a/b/index.ts", undefined],
])("takes %s for an extension as %s", (text, source) => {
  expect(packageSource(text, "extension")).toBe(source);
  expect(packageSource(text, undefined)).toBe(source);
});

test("takes any name for a package only if the user says it is one", () => {
  expect(packageSource("b", "package")).toBe("npm:b");
  expect(packageSource("@a/b", "package")).toBe("npm:@a/b");
  expect(packageSource("@a/b", "skill")).toBeUndefined();
});

test("finds the name of a package without a version", () => {
  expect(unpinnedName("npm:@a/b")).toBe("@a/b");
  expect(unpinnedName("npm:b")).toBe("b");
  for (const source of ["npm:b@1.2.3", "npm:b@latest", "npm:b@", "npm:@a"]) {
    expect(unpinnedName(source)).toBeUndefined();
  }
  for (const source of ["npm:../b", "npm:b --global", "npm:", "b"]) {
    expect(unpinnedName(source)).toBeUndefined();
  }
});

test("refuses two versions of one package", () => {
  expect(parsePackages(undefined)).toEqual([]);
  expect(() => parsePackages("npm:ms@2.1.3")).toThrow("must be a list");
  expect(() => parsePackages(["npm:ms@2.1.3", "npm:ms@2.1.2"])).toThrow(
    "lists ms twice",
  );
});

test("keeps names safe to use in paths and in the picker", () => {
  assertGroupName("use-case", "data-strategy");
  for (const name of ["", "1-6", "-a", "..", "a/b", "A"]) {
    expect(() => assertGroupName("use-case", name)).toThrow("can't be");
  }
  expect(isResourceName("bug-triage.md")).toBe(true);
  for (const name of ["", "..", ".git", "a/b", "-rf"]) {
    expect(isResourceName(name)).toBe(false);
  }
});

test("recognises each type by its shape", async () => {
  const home = tempHome();
  const typesOf = async (path: string) => {
    const found = [];
    for (const type of RESOURCE_TYPES) {
      if (await type.matches(join(home, path))) found.push(type.name);
    }
    return found;
  };
  write(home, "commit/SKILL.md");
  write(home, "plan/index.ts");
  write(home, "packed/package.json", '{"pi":{"extensions":["./x.ts"]}}');
  write(home, "plain/package.json", "{}");
  write(home, "notes.md");
  write(home, "run.js");
  write(home, "test-slot");
  expect(await typesOf("commit")).toEqual(["skill"]);
  expect(await typesOf("plan")).toEqual(["extension"]);
  expect(await typesOf("packed")).toEqual(["extension"]);
  expect(await typesOf("plain")).toEqual([]);
  expect(await typesOf("notes.md")).toEqual(["prompt", "agent", "script"]);
  expect(await typesOf("run.js")).toEqual(["extension", "workflow", "script"]);
  expect(await typesOf("test-slot")).toEqual(["script"]);
  rmSync(home, { recursive: true });
});

test("refuses only extensions that need npm packages", async () => {
  const home = tempHome();
  mkdirSync(join(home, "x"));
  const manifest = join(home, "x", "package.json");
  await assertNoDependencies(join(home, "x"));
  writeFileSync(
    manifest,
    JSON.stringify({ dependencies: {}, peerDependencies: { typebox: "*" } }),
  );
  await assertNoDependencies(join(home, "x"));
  writeFileSync(manifest, JSON.stringify({ dependencies: { ms: "2.1.3" } }));
  await expect(assertNoDependencies(join(home, "x"))).rejects.toThrow(
    "needs npm packages (ms)",
  );
  rmSync(home, { recursive: true });
});
