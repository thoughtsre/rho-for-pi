import type { RequestListener, ServerResponse } from "node:http";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { UnreachableError } from "./http.ts";
import {
  fetchModels,
  findServer,
  modelsUrl,
  parseServerUrl,
} from "./model-server.ts";
import { startServer } from "./test-helpers.ts";

let answer: RequestListener;
let requests: { url: string | undefined; authorization: string | undefined }[];
let server: Awaited<ReturnType<typeof startServer>>;
/** As models.json has it. */
let base: string;

beforeEach(async () => {
  requests = [];
  server = await startServer((request, response) => {
    const { url, headers } = request;
    requests.push({ url, authorization: headers.authorization });
    answer(request, response);
  });
  base = `http://host.docker.internal:${server.port}`;
});
afterEach(() => server.close());

const send = (response: ServerResponse, body: unknown, status = 200) =>
  response.writeHead(status).end(JSON.stringify(body));

test.each([
  ["https://Host.example/llm/v1/", "https://host.example/llm/v1"],
  ["https://host.example:443", "https://host.example"],
  ["http://localhost:1234/v1", "http://host.docker.internal:1234/v1"],
  ["http://127.0.0.1:1234", "http://host.docker.internal:1234"],
  ["http://0.0.0.0:1234", "http://host.docker.internal:1234"],
  ["http://[::1]:1234/v1", "http://host.docker.internal:1234/v1"],
  ["http://192.168.1.5:80/v1", "http://192.168.1.5/v1"],
])("reads %s", (text, url) => {
  expect(parseServerUrl(text)).toBe(url);
});

test.each([
  ["host.example/v1", "http:// or https://"],
  ["localhost:1234", "http:// or https://"],
  ["file:///etc/passwd", "http:// or https://"],
  ["https://me:secret@host.example/v1", "doesn't store credentials"],
  ["https://host.example/v1?key=secret", "doesn't store credentials"],
])("refuses %s", (text, message) => {
  expect(() => parseServerUrl(text)).toThrow(message);
});

test("reads what the server reports, and skips what makes no sense", async () => {
  answer = (_request, response) =>
    send(response, {
      data: [
        { id: "a", max_model_len: 4096, model_type: "vlm" },
        { id: "org/b", max_model_len: null, model_type: "llm" },
        { id: "c", max_model_len: -1 },
        { id: "d", max_model_len: "4096" },
        { id: "bad\u001b[2J" },
        { id: "" },
        { id: 7 },
        null,
      ],
    });
  expect(await fetchModels(`${base}/v1/`)).toEqual([
    { id: "a", contextWindow: 4096, images: true },
    { id: "org/b", images: false },
    { id: "c", images: false },
    { id: "d", images: false },
  ]);
  expect(requests).toEqual([{ url: "/v1/models", authorization: undefined }]);
});

test("doesn't send credentials from a URL in the file", async () => {
  answer = (_request, response) => send(response, { data: [] });
  await fetchModels(`${base.replace("//", "//me:secret@")}?key=secret`);
  expect(requests).toEqual([{ url: "/models", authorization: undefined }]);
});

test("names the list of models as the sandbox reaches it", () => {
  expect(
    modelsUrl("http://me:secret@host.docker.internal:1234/v1/?key=secret#x"),
  ).toBe("http://host.docker.internal:1234/v1/models");
});

test.each<[string, RequestListener, string]>([
  ["401", (_, response) => send(response, {}, 401), "needs an API key"],
  ["403", (_, response) => send(response, {}, 403), "needs an API key"],
  ["500", (_, response) => send(response, {}, 500), "status 500"],
  ["HTML", (_, response) => response.end("<html>"), "a list of models"],
  ["another format", (_, response) => send(response, []), "a list of models"],
  [
    "a very long answer",
    (_, response) => response.end("x".repeat(5_000_001)),
    "a list of models",
  ],
  ["a broken connection", (request) => request.socket.destroy(), "Can't reach"],
])("explains %s", async (_name, listener, message) => {
  answer = listener;
  await expect(fetchModels(base)).rejects.toThrow(message);
});

test("doesn't follow a redirect", async () => {
  answer = (_request, response) =>
    response.writeHead(302, { location: "/elsewhere" }).end();
  await expect(fetchModels(base)).rejects.toThrow("redirects");
  expect(requests).toHaveLength(1);
});

test("in a sandbox, uses its address and knows its proxy's answer", async () => {
  const asked: string[] = [];
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url) => {
      asked.push(String(url));
      return new Response("", { status: 403 });
    });
  try {
    const sandbox = { inSandbox: true };
    const blocked = expect(fetchModels(base, sandbox)).rejects;
    await blocked.toThrow(UnreachableError);
    await expect(fetchModels(base)).rejects.toThrow("API key");
  } finally {
    fetch.mockRestore();
  }
  expect(asked).toEqual([
    `${base}/models`,
    `http://localhost:${server.port}/models`,
  ]);
});

test("explains a server that is down or too slow", async () => {
  answer = () => {};
  await expect(fetchModels(base, { timeout: 50 })).rejects.toThrow(
    "no answer in 0.05 seconds",
  );
  // The time limit covers the body too.
  answer = (_request, response) => response.writeHead(200).write("{");
  await expect(fetchModels(base, { timeout: 50 })).rejects.toThrow("no answer");
  server.close();
  await expect(fetchModels(base)).rejects.toThrow("ECONNREFUSED");
});

test("tries /v1 only when there is nothing at the URL", async () => {
  answer = ({ url }, response) =>
    url === "/llm/v1/models"
      ? send(response, { data: [{ id: "a" }] })
      : send(response, {}, 404);
  const models = [{ id: "a", images: false }];
  const found = { baseUrl: `${base}/llm/v1`, models };
  expect(await findServer(`${base}/llm`)).toEqual(found);
  expect(await findServer(`${base}/llm/v1`)).toEqual(found);
  expect(requests).toHaveLength(3);

  await expect(findServer(`${base}/x`)).rejects.toThrow("/x/models");
  await expect(findServer(`${base}/x/v1`)).rejects.toThrow("/x/v1/models");
  expect(requests).toHaveLength(6);

  answer = ({ url }, response) =>
    send(response, {}, url === "/v1/models" ? 401 : 404);
  await expect(findServer(base)).rejects.toThrow("needs an API key");
});

test("prefers /v1 if a server refuses every address without a key", async () => {
  answer = (_, response) => send(response, {}, 401);
  await expect(findServer(base)).rejects.toMatchObject({
    code: "needs-key",
    baseUrl: `${base}/v1`,
  });
});
