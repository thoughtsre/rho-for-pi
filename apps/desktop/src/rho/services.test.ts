import { expect, test } from "vitest";
import type { ListedProfile } from "./client.ts";
import { mcpServer } from "./fake.ts";
import { changeService, serverWarning, usableNames } from "./services.ts";

const profile = {
  name: "coding",
  keys: ["OLD_KEY", "GITHUB_TOKEN"],
} as ListedProfile;

test("a changed list has no names that rho would refuse", () => {
  const usable = ["GITHUB_TOKEN", "NEW_KEY"];
  const key = (name: string) => ({ type: "key", name }) as const;
  expect(changeService(profile, key("NEW_KEY"), true, usable)).toEqual({
    keys: ["GITHUB_TOKEN", "NEW_KEY"],
  });
  expect(changeService(profile, key("GITHUB_TOKEN"), false, usable)).toEqual({
    keys: [],
  });
  const server = { type: "server", name: "linear" } as const;
  expect(changeService(profile, server, true, ["linear"])).toEqual({
    mcpServers: ["linear"],
  });
});

test("a server on this Mac can't be used, whatever its status", () => {
  const server = { ...mcpServer("local", { onHost: true }), profiles: [] };
  expect(serverWarning(server)).toBe("Runs on this Mac");
  expect(usableNames("server", undefined, [server])).toEqual([]);
  expect(serverWarning({ ...server, onHost: false })).toBeUndefined();
});
