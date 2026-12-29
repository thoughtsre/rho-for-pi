import { afterEach, expect, test, vi } from "vitest";
import { UnreachableError } from "./http.ts";
import { latestVersion } from "./npm.ts";

afterEach(() => vi.unstubAllGlobals());

function stub(answer: () => Response | Promise<Response>) {
  const fetch = vi.fn(async (_url: string, _options: RequestInit) => answer());
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const tags = (body: unknown) => () => new Response(JSON.stringify(body));

test("asks npm for the current version, and sends only the name", async () => {
  const fetch = stub(tags({ latest: "0.27.0", next: "1.0.0-rc.1" }));
  expect(await latestVersion("@tintinweb/pi-subagents")).toEqual({
    source: "npm:@tintinweb/pi-subagents@0.27.0",
    name: "@tintinweb/pi-subagents",
    version: "0.27.0",
  });
  expect(fetch).toHaveBeenCalledOnce();
  const [url, options] = fetch.mock.calls[0] ?? [];
  expect(url).toBe(
    "https://registry.npmjs.org/-/package/%40tintinweb%2Fpi-subagents/dist-tags",
  );
  expect(options).toMatchObject({ credentials: "omit", redirect: "manual" });
  expect(options).not.toHaveProperty("headers");
  expect(options).not.toHaveProperty("body");
});

test.each([401, 403, 404])(
  "status %i means no such package",
  async (status) => {
    stub(() => new Response('"Not Found"', { status }));
    await expect(latestVersion("pi-tools")).rejects.toThrow(
      "npm has no public package named pi-tools",
    );
  },
);

test.each([
  ["no JSON", () => new Response("<html>")],
  ["a list", tags(["1.0.0"])],
  ["no latest", tags({ next: "1.0.0" })],
  ["a version that isn't text", tags({ latest: 1 })],
  ["a range", tags({ latest: "^1.0.0" })],
  ["more than a version", tags({ latest: "1.0.0 --global" })],
  ["escape codes", tags({ latest: "1.0.0\u001b[2J" })],
  ["too much", () => new Response("x".repeat(5_000_001))],
])("refuses an answer with %s", async (_, answer) => {
  stub(answer);
  await expect(latestVersion("pi-tools")).rejects.toThrow(
    "didn't give a usable current version of pi-tools",
  );
});

test.each([302, 500])("doesn't follow or trust status %i", async (status) => {
  const headers = { location: "https://elsewhere.example/" };
  const fetch = stub(() => new Response(null, { status, headers }));
  await expect(latestVersion("pi-tools")).rejects.toThrow(`status ${status}`);
  expect(fetch).toHaveBeenCalledOnce();
});

test("suggests an exact version if npm can't be reached", async () => {
  stub(() => {
    throw new TypeError("fetch failed", {
      cause: Object.assign(new Error("no"), { code: "ENOTFOUND" }),
    });
  });
  const failed = expect(latestVersion("pi-tools")).rejects;
  await failed.toThrow(UnreachableError);
  await failed.toThrow(/ENOTFOUND.*npm:pi-tools@1\.2\.3/);
});
