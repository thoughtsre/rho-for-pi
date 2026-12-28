import { Command } from "commander";
import { expect, test } from "vitest";
import type { Session } from "../core/sessions.ts";
import { type Answer, fakeUi } from "./fake-prompts.ts";
import { addSessionCommands } from "./session-commands.ts";

const sessions: Session[] = [
  { id: "id-1", name: "Fix login", modified: new Date(2026, 0, 31, 9, 5) },
  { id: "id-2", firstMessage: "hello", modified: new Date(2026, 0, 2, 13, 0) },
  { id: "id-3", modified: new Date(2026, 0, 1, 0, 0) },
];

async function run(command: string, answers?: Answer[], found = sessions) {
  const { ui, asked, printed, busy } = fakeUi(answers);
  const calls: string[] = [];
  const program = new Command();
  const actions = {
    listSessions: async () => {
      calls.push("list");
      return found;
    },
    resume: async (id: string) => {
      calls.push(`resume ${id}`);
    },
  };
  addSessionCommands(program, actions, ui);
  const done = program.parseAsync(command.split(" "), { from: "user" });
  const error = await done.then(
    () => undefined,
    (error: Error) => error.message,
  );
  return { out: printed.join("\n"), asked, calls, error, busy };
}

test("resume lists the sessions and opens the chosen one", async () => {
  const { asked, calls } = await run("resume", ["2026-01-02 13:00"]);
  expect(asked[0]?.choices).toEqual([
    "2026-01-31 09:05  Fix login",
    "2026-01-02 13:00  hello",
    "2026-01-01 00:00  (no messages)",
  ]);
  expect(calls).toEqual(["list", "resume id-2"]);
});

test("resume takes an ID without listing, even without a terminal", async () => {
  expect((await run("resume id")).calls).toEqual(["resume id"]);
});

test("resume opens nothing if it can't ask or the user cancels", async () => {
  expect(await run("resume")).toMatchObject({
    calls: [],
    error: expect.stringContaining("rho sessions"),
  });
  expect(await run("resume", [])).toMatchObject({
    calls: ["list"],
    error: "No session was chosen.",
  });
  expect(await run("resume", ["Fix login"], [])).toMatchObject({
    calls: ["list"],
    error: expect.stringContaining("no sessions"),
  });
});

test("sessions prints full IDs, and JSON on request", async () => {
  const { out } = await run("sessions");
  expect(out.split("\n").slice(0, 2)).toEqual([
    "SESSION  LAST CHANGED      NAME OR FIRST MESSAGE",
    "id-1     2026-01-31 09:05  Fix login",
  ]);
  const json = JSON.parse((await run("sessions --json")).out);
  expect(json[1]).toEqual({
    id: "id-2",
    firstMessage: "hello",
    modified: sessions[1]?.modified.toISOString(),
  });
  expect((await run("sessions", undefined, [])).out).toContain("no sessions");
  expect((await run("sessions --json", undefined, [])).out).toBe("[]");
});

test("shows progress while it lists sessions, except with --json", async () => {
  expect((await run("sessions")).busy).toEqual(["Looking for sessions"]);
  expect((await run("resume", [])).busy).toEqual(["Looking for sessions"]);
  expect((await run("sessions --json")).busy).toEqual([]);
});
