import { expect, test } from "vitest";
import {
  byType,
  capital,
  folderName,
  list,
  packageParts,
  resourceName,
  typeCounts,
  typeName,
  when,
} from "./text.ts";

test("names from a sandbox can't hide anything", () => {
  expect(folderName("/w/a\u202Eb\nc")).not.toMatch(/[\u202E\n]/);
});

test("resources have short names", () => {
  expect(resourceName("coding/workflows/sprint.js")).toBe("sprint");
  expect(resourceName("coding/bin/run.js")).toBe("run.js");
  expect(
    byType(["agents/planner.md", "skills/commit", "skills/review"]),
  ).toEqual([
    { title: "Skills", names: ["commit", "review"] },
    { title: "Agents", names: ["planner"] },
  ]);
  expect(resourceName("research/mcp/firecrawl.json")).toBe("firecrawl");
  expect(typeName("mcp")).toBe("MCP server");
  expect(typeName("skill")).toBe("Skill");
  expect(packageParts("npm:@scope/name@1.2.3")).toEqual({
    name: "@scope/name",
    version: "1.2.3",
  });
});

test("resources are counted by type, always in the same order", () => {
  const types = [
    "mcp",
    "mcp",
    "package",
    "script",
    "agent",
    "skill",
    "prompt",
    "skill",
  ];
  expect(typeCounts(types.map((type) => ({ type })))).toEqual([
    { count: 2, label: "skills" },
    { count: 1, label: "prompt" },
    { count: 1, label: "agent" },
    { count: 1, label: "script" },
    { count: 1, label: "package" },
    { count: 2, label: "MCP servers" },
  ]);
  expect(typeCounts([])).toEqual([]);
});

test("sentences", () => {
  expect(list(["a", "b", "c"])).toBe("a, b and c");
  expect(
    [
      "the server",
      "macOS on Apple silicon",
      "models.json changed",
      "sbx works",
      "http://a",
    ].map(capital),
  ).toEqual([
    "The server",
    "macOS on Apple silicon",
    "models.json changed",
    "sbx works",
    "http://a",
  ]);
});

test("times", () => {
  const now = new Date(2026, 11, 29, 14, 20);
  const at = (...parts: [number, number, number, number, number]) =>
    when(new Date(...parts), now);
  expect(at(2026, 11, 29, 14, 20)).toBe("Just now");
  expect(at(2026, 11, 29, 14, 8)).toBe("12 min ago");
  expect(at(2026, 11, 29, 9, 20)).toBe("Today, 09:20");
  expect(at(2026, 11, 28, 23, 5)).toBe("Yesterday, 23:05");
  expect(at(2026, 11, 26, 9, 0)).toBe("Saturday");
  expect(at(2026, 11, 18, 9, 0)).toBe("18 December");
  expect(at(2025, 11, 18, 9, 0)).toBe("18 December 2025");
});
