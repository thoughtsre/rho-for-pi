import { expect, test } from "vitest";
import {
  assertCanHaveKey,
  keyCommand,
  plainHttpNote,
  removeKeyCommand,
} from "./model-keys.ts";
import { parseProviders } from "./models.ts";

const provider = (baseUrl: string, apiKey = "sbx-x") => {
  const [found] = parseProviders({ providers: { x: { baseUrl, apiKey } } });
  if (!found) throw new Error("no provider");
  return found;
};

test.each([
  ["https://api.openai.com/v1", "secret set openai", "secret rm openai"],
  // Other addresses of OpenAI don't get the key that sbx knows about.
  [
    "https://eu.api.openai.com/v1",
    "secret set-custom --host eu.api.openai.com --placeholder sbx-x",
    "secret rm --placeholder sbx-x",
  ],
  [
    "https://host.docker.internal:8000/v1",
    "secret set-custom --host localhost --placeholder sbx-x",
    "secret rm --placeholder sbx-x",
  ],
  [
    "https://[fd00::1]:8000/v1",
    "secret set-custom --host fd00::1 --placeholder sbx-x",
    "secret rm --placeholder sbx-x",
  ],
  [
    "https://a$(id).example/v1",
    "secret set-custom --host 'a$(id).example' --placeholder sbx-x",
    "secret rm --placeholder sbx-x",
  ],
])("knows the commands for the key of %s", (url, set, remove) => {
  expect(keyCommand(provider(url))).toBe(`sbx ${set}`);
  expect(removeKeyCommand(provider(url))).toBe(`sbx ${remove}`);
});

test("has no commands for a provider without a key", () => {
  const local = provider("https://x.example", "not-needed");
  expect(keyCommand(local)).toBeUndefined();
  expect(removeKeyCommand(local)).toBeUndefined();
});

test("allows plain HTTP with a key only on this machine", () => {
  const here = "http://host.docker.internal:8000/v1";
  expect(() => assertCanHaveKey("https://x.example/v1")).not.toThrow();
  expect(() => assertCanHaveKey(here)).not.toThrow();
  expect(() => assertCanHaveKey("http://x.example/v1")).toThrow("https://");
  expect(plainHttpNote(provider(here))).toContain("allowPlaintextHTTP");
  expect(plainHttpNote(provider(here, "none"))).toBeUndefined();
  expect(plainHttpNote(provider("https://x.example"))).toBeUndefined();
});
