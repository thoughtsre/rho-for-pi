import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, symlinkSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { init } from "./init.ts";
import {
  listSessions,
  parseSessions,
  resume,
  SESSIONS_SCRIPT,
  sessionFolder,
} from "./sessions.ts";
import { fakeSandboxes, tempHome, write } from "./test-helpers.ts";

let home: string;
let work: string;
beforeEach(() => {
  home = tempHome();
  work = join(home, "work");
  mkdirSync(work);
});
afterEach(() => rmSync(home, { recursive: true }));

const user = (content: unknown) => ({
  type: "message",
  message: { role: "user", content },
});
const named = (name: string) => ({ type: "session_info", name });

/** Write a session file, last changed `minute` minutes into 2026. */
function save(id: string, minute: number, entries: unknown[]) {
  const lines = [{ type: "session", version: 3, id }, ...entries];
  saveText(id, minute, lines.map((line) => JSON.stringify(line)).join("\n"));
}
function saveText(name: string, minute: number, text: string) {
  write(work, `${name}.jsonl`, text);
  const time = new Date(Date.UTC(2026, 0, 1, 0, minute));
  utimesSync(join(work, `${name}.jsonl`), time, time);
}

/** Runs the script as the sandbox does, but on this machine. */
function run(limit = 20, folder = work) {
  const args = ["-e", SESSIONS_SCRIPT, folder, String(limit)];
  const json = execFileSync(process.execPath, args, { encoding: "utf8" });
  return parseSessions(json, limit);
}

test("the script lists the newest sessions first, up to the limit", () => {
  save("old", 1, [user("first")]);
  save("new", 3, [user([{ type: "image" }, { type: "text", text: "third" }])]);
  save("middle", 2, [user("second"), user("later")]);
  expect(run()).toEqual([
    {
      id: "new",
      firstMessage: "third",
      modified: new Date("2026-01-01T00:03:00Z"),
    },
    {
      id: "middle",
      firstMessage: "second",
      modified: new Date("2026-01-01T00:02:00Z"),
    },
    {
      id: "old",
      firstMessage: "first",
      modified: new Date("2026-01-01T00:01:00Z"),
    },
  ]);
  expect(run(2).map(({ id }) => id)).toEqual(["new", "middle"]);
});

test("the script takes the latest name, and an empty one clears it", () => {
  save("renamed", 2, [named("a"), user("x"), named("b")]);
  save("cleared", 1, [named("a"), user("x"), named("")]);
  expect(run().map(({ name }) => name)).toEqual(["b", undefined]);
});

test("the script skips what it can't read, without counting it", () => {
  save("good", 1, []);
  saveText("half", 2, '{"type":"session","id":"half"}\n{"type":"mess\nnull\n');
  saveText("empty", 3, "");
  saveText("broken", 4, "{");
  saveText("other", 5, '{"type":"message"}');
  saveText("odd", 6, '{"type":"session","id":"odd"}\n{"type":"message"}');
  save("locked", 7, []);
  chmodSync(join(work, "locked.jsonl"), 0);
  symlinkSync(join(work, "good.jsonl"), join(work, "link.jsonl"));
  mkdirSync(join(work, "folder.jsonl"));
  write(work, "notes.txt", "{}");
  expect(run(3).map(({ id }) => id)).toEqual(["odd", "half", "good"]);
  expect(run(20, join(work, "missing"))).toEqual([]);
});

test("names the folder as Pi does", () => {
  expect(sessionFolder("/Users/me/my.app")).toBe("--Users-me-my.app--");
});

const parse = (...items: unknown[]) => parseSessions(JSON.stringify(items), 20);

test("cleans text before it reaches the terminal", () => {
  const [session] = parse({
    id: "a",
    modified: 0,
    name: "\u001b]0;title\u0007 one\n\ttwo\u202e\u009b31m\u200b \ud800",
    firstMessage: "🙂".repeat(200),
  });
  expect(session?.name).toBe("]0;title one two31m");
  expect(session?.firstMessage).toBe(`${"🙂".repeat(79)}…`);
});

test("skips entries with a bad ID or time", () => {
  const ids = ["", "-a", "--model", "a/b", "a b", "a\n", "a.jsonl", 5, null];
  expect(parse(...ids.map((id) => ({ id, modified: 0 })))).toEqual([]);
  expect(parse({ id: "a" }, { id: "a", modified: 1e300 }, null, [])).toEqual(
    [],
  );
  expect(parse({ id: "a.b_c-1", modified: 0, name: 5 })).toEqual([
    { id: "a.b_c-1", modified: new Date(0) },
  ]);
});

test.each(["", "{", "null", '{"id":"a"}'])("refuses %j as a list", (json) => {
  expect(() => parseSessions(json, 20)).toThrow("list of sessions");
});

async function setUp() {
  const fake = fakeSandboxes();
  const messages: string[] = [];
  const options = {
    cwd: work,
    home,
    sandboxes: fake.sandboxes,
    notify: (message: string) => messages.push(message),
  };
  await init({ ...options, confirm: async () => false });
  fake.calls.length = 0;
  messages.length = 0;
  return { fake, options, messages };
}

test("lists the current workspace's sessions, and says if it starts it", async () => {
  const { fake, options, messages } = await setUp();
  fake.sessions.json = '[{"id":"a","modified":0}]';
  expect(await listSessions(options)).toEqual([
    { id: "a", modified: new Date(0) },
  ]);
  expect(fake.calls).toEqual([`sessions ${work} 20`]);
  expect(messages.join()).not.toContain("Starting");

  fake.existing.forEach((sandbox) => {
    sandbox.running = false;
  });
  await listSessions(options);
  expect(messages.at(-1)).toContain("Starting");
});

test("doesn't start a sandbox that has anything else mounted", async () => {
  const { fake, options } = await setUp();
  fake.existing[0]?.mounts.push("/other");
  await expect(listSessions(options)).rejects.toThrow("rho sandbox reset");
  expect(fake.calls).toEqual([]);
});

test("creates no sandbox to list or resume sessions", async () => {
  const { fake, options } = await setUp();
  fake.existing.length = 0;
  expect(await listSessions(options)).toEqual([]);
  await expect(resume({ ...options, sessionId: "a" })).rejects.toThrow(
    "no sandbox",
  );
  expect(fake.calls).toEqual([]);
});

test("resumes by ID, and refuses anything that Pi could read otherwise", async () => {
  const { fake, options } = await setUp();
  for (const sessionId of ["--model", "../a.jsonl", "a.jsonl", ""]) {
    await expect(resume({ ...options, sessionId })).rejects.toThrow(
      "isn't a session ID",
    );
  }
  expect(fake.calls).toEqual([]);
  expect(await resume({ ...options, sessionId: "01a2" })).toBe(7);
  expect(fake.calls.at(-1)).toBe("pi --model local/m --session 01a2");
});
