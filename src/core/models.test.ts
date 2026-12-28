import { expect, test } from "vitest";
import { parseModelConfig } from "./models.ts";

function config(...urls: string[]) {
  const providers = Object.fromEntries(
    urls.map((baseUrl, i) => [
      `p${i}`,
      { baseUrl, models: [{ id: `org/m${i}` }] },
    ]),
  );
  return parseModelConfig(JSON.stringify({ providers }));
}

test("uses the first model and every server", () => {
  expect(config("https://a.example/v1", "http://b.example:8000/v1")).toEqual({
    defaultModel: "p0/org/m0",
    models: ["p0/org/m0", "p1/org/m1"],
    hosts: ["a.example:443", "b.example:8000"],
  });
});

test("names localhost in the rule for a server on this machine", () => {
  expect(config("http://host.docker.internal:1234/v1").hosts).toEqual([
    "localhost:1234",
  ]);
});

test.each([
  ["a localhost address", "http://localhost:1234/v1", "host.docker.internal"],
  ["an invalid address", "not a url", "invalid baseUrl"],
  ["another protocol", "file:///etc/passwd", "http or https"],
])("rejects %s", (_name, url, message) => {
  expect(() => config(url)).toThrow(message);
});

test("rejects a file without a model", () => {
  expect(() => parseModelConfig("{}")).toThrow("no provider lists a model");
  expect(() => parseModelConfig("null")).toThrow("no provider lists a model");
});
