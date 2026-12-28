import { expect, test } from "vitest";
import { projectId, sandboxName } from "./names.ts";

test.each(["/a/My App!", "/a/日本", "/a/-x-", `/a/${"y".repeat(99)}`])(
  "makes names that sbx accepts for %s",
  (path) => {
    expect(sandboxName(projectId(path), path)).toMatch(
      /^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/,
    );
  },
);

test("tells folders with the same name apart", () => {
  expect(projectId("/a/app")).toMatch(/^app-[0-9a-f]{6}$/);
  expect(projectId("/a/app")).not.toBe(projectId("/b/app"));
});

test("gives each workspace of a project its own sandbox", () => {
  expect(sandboxName("app-1", "/a/app")).not.toBe(
    sandboxName("app-1", "/a/tree"),
  );
});
