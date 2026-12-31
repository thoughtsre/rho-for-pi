import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { newServicePlaceholder } from "./model-keys.ts";
import { readServiceKeys, saveServiceKey } from "./service-keys.ts";
import { tempHome, write } from "./test-helpers.ts";

let home: string;
beforeEach(() => {
  home = tempHome();
});
afterEach(() => rmSync(home, { recursive: true }));

const file = () => join(home, "keys.json");
const key = (name: string) => ({
  ...{ name, placeholder: newServicePlaceholder(), hosts: ["a.example"] },
});

test("keeps keys in order of name, and replaces one with the same", async () => {
  expect(await readServiceKeys(file())).toEqual([]);
  const [a, b, newer] = [key("A_KEY"), key("B_KEY"), key("A_KEY")];
  for (const item of [b, a, newer]) await saveServiceKey(file(), item);
  expect(await readServiceKeys(file())).toEqual([newer, b]);
});

test("never repeats what could be a real key", async () => {
  const keys = [{ ...key("A_KEY"), placeholder: "sk-real" }];
  write(home, "keys.json", JSON.stringify({ schemaVersion: 1, keys }));
  const error = await readServiceKeys(file()).catch((error) => error.message);
  expect(error).toContain("Never put a real key here");
  expect(error).not.toContain("sk-real");
});

test.each([
  [{ schemaVersion: 2, keys: [] }, "schemaVersion must be 1"],
  [{ schemaVersion: 1 }, "keys must be a list"],
  [{ schemaVersion: 1, keys: [null] }, "a key needs a name"],
  [{ schemaVersion: 1, keys: [{ ...key("A"), hosts: [] }] }, "list of hosts"],
  [{ schemaVersion: 1, keys: [{ ...key("A"), hosts: ["*"] }] }, "too many"],
  [{ schemaVersion: 1, keys: [{ ...key("A"), value: "x" }] }, 'field "value"'],
  [{ schemaVersion: 1, keys: [key("A"), key("A")] }, "A is there twice"],
])("refuses %j", async (data, message) => {
  write(home, "keys.json", JSON.stringify(data));
  await expect(readServiceKeys(file())).rejects.toThrow(message);
});
