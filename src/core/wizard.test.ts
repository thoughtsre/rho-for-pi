import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Change } from "./draft-changes.ts";
import { fakeSandboxes, tempHome, write } from "./test-helpers.ts";
import { type Decision, wizard } from "./wizard.ts";

const PROMPT = "library/use-cases/web/prompts/ask.md";

let home: string;
let settings: string;
let cache: string;
let draftHome: string;
let fake: ReturnType<typeof fakeSandboxes>;
/** The files that the sandbox gets, by their place there. */
let copied: Map<string, string>;

beforeEach(() => {
  home = tempHome();
  settings = join(home, ".config", "rho");
  cache = join(home, ".cache", "rho");
  draftHome = join(cache, "wizard");
  fake = fakeSandboxes();
  copied = new Map();
  const { replace } = fake.sandboxes;
  fake.sandboxes.replace = async (name, copies) => {
    for (const { from, to } of copies) {
      // Some are deleted again when Pi exits, so read them now.
      const isFile = statSync(from).isFile();
      copied.set(to, isFile ? readFileSync(from, "utf8") : from);
    }
    await replace(name, copies);
  };
});
afterEach(() => rmSync(home, { recursive: true }));

const draft = (path: string) => join(draftHome, ".config", "rho", path);
const editDraft = async () => {
  write(draftHome, `.config/rho/${PROMPT}`, "Ask.\n");
  return 0;
};

async function run(decision: Decision = "save", confirmed = true) {
  const seen: Change[][] = [];
  const questions: string[] = [];
  const notes: string[] = [];
  const result = await wizard({
    home,
    entry: fileURLToPath(new URL("../cli/wizard-rho.ts", import.meta.url)),
    help: "HELP",
    sandboxes: fake.sandboxes,
    notify: (message) => notes.push(message),
    confirm: async (question) => {
      questions.push(question);
      return confirmed;
    },
    decide: async ({ changes }) => {
      // Nothing can change the draft while the user reviews it.
      expect(fake.existing).toEqual([]);
      seen.push(changes);
      return decision;
    },
  }).catch((error: Error) => error.message);
  return { result, seen, questions, notes: notes.join("\n") };
}

test("gives Pi a draft, rho and one model server, and nothing else", async () => {
  write(settings, PROMPT, "Old.\n");
  let mounted: string[] = [];
  fake.pi.run = async () => {
    mounted = fake.existing.flatMap(({ mounts }) => mounts);
    expect(readFileSync(draft(PROMPT), "utf8")).toBe("Old.\n");
    return 3;
  };
  const { result, seen } = await run();
  expect(result).toEqual({ outcome: "unchanged", code: 3 });
  expect(seen).toEqual([]);
  expect(mounted).toEqual([draftHome]);
  expect([...copied.keys()].sort()).toEqual([
    "/home/agent/.local/bin/rho",
    "/home/agent/.pi/agent/models.json",
    "/home/agent/rho-prompt.txt",
    "/home/agent/rho/node_modules/@clack/core",
    "/home/agent/rho/node_modules/@clack/prompts",
    "/home/agent/rho/node_modules/commander",
    "/home/agent/rho/node_modules/fast-string-truncated-width",
    "/home/agent/rho/node_modules/fast-string-width",
    "/home/agent/rho/node_modules/fast-wrap-ansi",
    "/home/agent/rho/node_modules/sisteransi",
    "/home/agent/rho/package.json",
    "/home/agent/rho/src",
    "/home/agent/work",
  ]);
  expect(copied.get("/home/agent/.local/bin/rho")).toBe(
    `#!/bin/sh\nexec node /home/agent/rho/src/cli/wizard-rho.ts '${draftHome}' "$@"\n`,
  );
  const prompt = copied.get("/home/agent/rho-prompt.txt");
  expect(prompt).toContain(join(draftHome, ".config/rho/library/use-cases"));
  expect(prompt).toContain("HELP");
  expect(fake.calls.filter((call) => !call.startsWith("replace"))).toEqual([
    `create ${draftHome}`,
    "allow models.example:443",
    "pi --model local/m --append-system-prompt /home/agent/rho-prompt.txt",
    "remove rho-wizard",
  ]);
  expect(readdirSync(cache)).toEqual([]);
});

test("saves the changes, or discards them", async () => {
  fake.pi.run = editDraft;
  const discarded = await run("discard");
  expect(discarded.result).toEqual({ outcome: "discarded", code: 0 });
  expect(existsSync(join(settings, PROMPT))).toBe(false);
  expect(existsSync(draftHome)).toBe(false);

  const saved = await run("save");
  expect(saved.result).toEqual({ outcome: "saved", code: 0 });
  expect(saved.seen[0]).toMatchObject([
    { action: "added", name: "prompt web/prompts/ask.md" },
  ]);
  expect(readFileSync(join(settings, PROMPT), "utf8")).toBe("Ask.\n");
  expect(readdirSync(cache)).toEqual([]);
});

test("keeps the draft if the user doesn't decide, and asks next time", async () => {
  fake.pi.run = editDraft;
  const first = await run("keep");
  expect(first.result).toBe("Nothing was saved.");
  expect(first.notes).toContain(`still in ${draftHome}`);
  expect(existsSync(draft(PROMPT))).toBe(true);

  const refused = await run("save", false);
  expect(refused.questions[0]).toContain("Discard it?");
  expect(refused.result).toContain("earlier draft is still in");
  expect(existsSync(draft(PROMPT))).toBe(true);

  fake.pi.run = async () => 0;
  expect((await run()).result).toMatchObject({ outcome: "unchanged" });
  expect(existsSync(join(settings, PROMPT))).toBe(false);
});

test("reviews what Pi did even if it then failed", async () => {
  fake.pi.run = async () => {
    await editDraft();
    return 1;
  };
  expect((await run()).result).toEqual({ outcome: "saved", code: 1 });
});

test("deletes the sandbox if Pi can't run, and keeps the draft", async () => {
  fake.pi.run = async () => {
    await editDraft();
    throw new Error("broken");
  };
  const { result, seen, notes } = await run();
  expect({ result, seen }).toEqual({ result: "broken", seen: [] });
  expect(notes).toContain("The draft is still in");
  expect(fake.existing).toEqual([]);
  expect(existsSync(draft(PROMPT))).toBe(true);
});

test("leaves nothing behind if the sandbox can't be set up", async () => {
  fake.sandboxes.allowNetwork = async () => {
    throw new Error("no policy");
  };
  expect((await run()).result).toBe("no policy");
  expect(fake.existing).toEqual([]);
  expect(readdirSync(cache)).toEqual([]);
});

test("never reads the draft if its sandbox can't be deleted", async () => {
  fake.pi.run = editDraft;
  fake.sandboxes.remove = async () => {
    throw new Error("can't delete");
  };
  const { result, seen } = await run();
  expect({ result, seen }).toEqual({ result: "can't delete", seen: [] });
  expect(existsSync(join(settings, PROMPT))).toBe(false);
});

test("saves nothing from a draft that Pi broke", async () => {
  fake.pi.run = async () => {
    rmSync(draft("library"), { recursive: true });
    symlinkSync(settings, draft("library"));
    return 0;
  };
  const { result, seen, notes } = await run();
  expect(result).toContain("symlink");
  expect(seen).toEqual([]);
  expect(notes).toContain("The draft is still in");
});

test("stops while another wizard is open", async () => {
  mkdirSync(cache, { recursive: true });
  const pid = join(cache, "wizard.pid");
  writeFileSync(pid, String(process.pid));
  expect((await run()).result).toContain('Another "rho wizard" is open');
  expect(fake.calls).toEqual([]);

  // This process can't exist, so its wizard was cut off.
  writeFileSync(pid, "99999999");
  fake.existing.push({ name: "rho-wizard", mounts: [], running: true });
  fake.attached.add("rho-wizard");
  expect((await run()).result).toContain("Pi is still open");
  fake.attached.clear();
  expect((await run()).result).toMatchObject({ outcome: "unchanged" });
  expect(fake.existing).toEqual([]);
});

test("needs a model, and settings that rho can read", async () => {
  write(settings, "library/profiles/bad.json", "{}");
  expect((await run()).result).toContain("schemaVersion");
  rmSync(join(settings, "models.json"));
  expect((await run()).result).toContain("rho model add");
  expect(fake.calls).toEqual([]);
});
