import { expect, test } from "vitest";
import {
  looksSecret,
  mergeServices,
  parseEnvArgs,
  parseServices,
} from "./services.ts";

test("reads keys and variables, and leaves out empty ones", () => {
  const services = { keys: ["A_KEY"], env: { LOG_LEVEL: "debug" } };
  expect(parseServices({ ...services, name: "x" })).toEqual(services);
  expect(parseServices({ keys: [], env: {} })).toEqual({});
  expect(parseServices({})).toEqual({});
});

test.each([
  [{ keys: "A_KEY" }, "keys must be a list"],
  [{ keys: [1] }, "list of names"],
  [{ keys: ["a-key"] }, "can't be the name of a key"],
  [{ keys: ["A_KEY", "A_KEY"] }, "keys lists A_KEY twice"],
  [{ env: [] }, "env must be an object"],
  [{ env: { "A B": "x" } }, "can't be the name of a variable"],
  [{ env: { PATH: "/tmp" } }, "the sandbox needs it"],
  [{ env: { no_proxy: "*" } }, "the sandbox needs it"],
  [{ env: { PI_CODING_AGENT_DIR: "/x" } }, "the sandbox needs it"],
  [{ env: { LINEAR_API_KEY: "x" } }, "rho key add LINEAR_API_KEY"],
  [{ env: { DEBUG: true } }, "one line of text"],
  [{ env: { DEBUG: "a\nb" } }, "one line of text"],
  [{ keys: ["DEBUG"], env: { DEBUG: "1" } }, "in both keys and env"],
])("refuses %j", (data, message) => {
  expect(() => parseServices(data)).toThrow(message);
});

test("knows which names look like a secret", () => {
  const secret = [
    ...["A_KEY", "GH_TOKEN", "githubToken", "DB_PASSWORD", "SECRET_ID"],
    ...["OPENAI_APIKEY", "GITHUB_PAT", "aws_credentials"],
  ];
  const plain = ["LOG_LEVEL", "MAX_TOKENS", "KEYBOARD", "COMPAT", "MONKEY"];
  expect(secret.filter((name) => !looksSecret(name))).toEqual([]);
  expect(plain.filter(looksSecret)).toEqual([]);
});

test("reads variables from the command line", () => {
  expect(parseEnvArgs(["A=1", "URL=http://a/?b=c", "EMPTY="])).toEqual({
    A: "1",
    URL: "http://a/?b=c",
    EMPTY: "",
  });
  expect(() => parseEnvArgs(["A"])).toThrow("such as LOG_LEVEL=debug");
});

test("adds services, and lets the added ones win", () => {
  const current = { keys: ["A", "B"], env: { C: "1", D: "1" } };
  const added = { keys: ["C", "A"], env: { B: "2", D: "2" } };
  expect(mergeServices(current, added)).toEqual({
    keys: ["A", "C"],
    env: { D: "2", B: "2" },
  });
  expect(mergeServices(current, {})).toEqual(current);
});
