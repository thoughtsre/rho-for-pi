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
import {
  type Decision,
  discardWizard,
  finishWizard,
  reviewWizard,
  saveWizard,
  wizard,
  wizardStatus,
} from "./wizard.ts";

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

async function run(decision: Decision | "later" = "save", confirmed = true) {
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
    decide:
      decision === "later"
        ? undefined
        : async ({ changes }) => {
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

const after = () => ({ home, sandboxes: fake.sandboxes });
const state = async () => (await wizardStatus(after())).state;
const discard = () => discardWizard({ ...after(), confirm: async () => true });

test("leaves the changes for a review in another program", async () => {
  expect(await wizardStatus(after())).toEqual({ state: "none", draft: null });
  fake.pi.run = async () => {
    expect(await state()).toBe("open");
    await expect(reviewWizard(after())).rejects.toMatchObject({
      code: "wizard-open",
    });
    return editDraft();
  };
  expect((await run("later")).result).toEqual({ outcome: "waiting", code: 0 });
  expect(await wizardStatus(after())).toEqual({
    state: "waiting",
    draft: draftHome,
  });
  const review = await reviewWizard(after());
  expect(review).toMatchObject({
    changes: [{ action: "added", name: "prompt web/prompts/ask.md" }],
    files: [{ path: PROMPT, lines: ["@@ -0,0 +1 @@", "+Ask."], omitted: 0 }],
    conflict: null,
  });
  expect(existsSync(join(settings, PROMPT))).toBe(false);
  await saveWizard(after(), review.id);
  expect(readFileSync(join(settings, PROMPT), "utf8")).toBe("Ask.\n");
  expect(readdirSync(cache)).toEqual([]);
  await expect(reviewWizard(after())).rejects.toMatchObject({
    code: "no-draft",
  });
});

test("cleans up by itself if Pi changed nothing", async () => {
  fake.pi.run = async () => 3;
  expect((await run("later")).result).toEqual({
    outcome: "unchanged",
    code: 3,
  });
  expect(readdirSync(cache)).toEqual([]);
});

test("a review doesn't get in the way of a save or the status", async () => {
  fake.pi.run = editDraft;
  await run("later");
  const { id } = await reviewWizard(after());
  // The app does these at the same time when its window gets the focus.
  const results = await Promise.all([
    reviewWizard(after()),
    state(),
    reviewWizard(after()),
    state(),
  ]);
  expect(results).toMatchObject([{ id }, "waiting", { id }, "waiting"]);
  // If the save comes first, the review rightly finds no draft.
  const review = reviewWizard(after()).catch((error) => error.code);
  await saveWizard(after(), id);
  expect([id, "no-draft"]).toContain((await review).id ?? (await review));
  expect(readFileSync(join(settings, PROMPT), "utf8")).toBe("Ask.\n");
  expect(readdirSync(cache)).toEqual([]);
});

test("saves only the draft that was reviewed", async () => {
  fake.pi.run = editDraft;
  await run("later");
  const { id } = await reviewWizard(after());
  writeFileSync(draft(PROMPT), "Something else.\n");
  await expect(saveWizard(after(), id)).rejects.toMatchObject({
    code: "changed",
  });
  expect(existsSync(join(settings, PROMPT))).toBe(false);
  expect(await state()).toBe("waiting");
});

test("keeps the draft if the user changed the same thing meanwhile", async () => {
  fake.pi.run = editDraft;
  await run("later");
  write(settings, PROMPT, "Mine.\n");
  const { id, conflict } = await reviewWizard(after());
  expect(conflict).toBe(PROMPT);
  await expect(saveWizard(after(), id)).rejects.toMatchObject({
    code: "conflict",
  });
  expect(readFileSync(join(settings, PROMPT), "utf8")).toBe("Mine.\n");
  expect(await state()).toBe("waiting");
  expect(await discard()).toBe(true);
  expect(readdirSync(cache)).toEqual([]);
});

test("refuses a review while the sandbox exists, whoever left it", async () => {
  fake.pi.run = editDraft;
  await run("later");
  // As if the terminal had been closed while Pi was open.
  fake.existing.push({ name: "rho-wizard", mounts: [], running: true });
  for (const act of [reviewWizard, () => saveWizard(after(), "x")]) {
    await expect(act(after())).rejects.toMatchObject({ code: "wizard-open" });
  }
  expect(await state()).toBe("interrupted");

  fake.attached.add("rho-wizard");
  expect(await state()).toBe("open");
  for (const act of [finishWizard, discard]) {
    await expect(act(after())).rejects.toThrow("Pi is still open");
  }
  expect(fake.existing).toHaveLength(1);

  fake.attached.clear();
  await finishWizard(after());
  expect(fake.existing).toEqual([]);
  expect(await state()).toBe("waiting");
  expect((await reviewWizard(after())).changes).toHaveLength(1);
});

test("never offers a draft that rho didn't finish making", async () => {
  // Cut off while it copied the settings, so the rest would look removed.
  write(draftHome, ".config/rho/models.json", "{}");
  expect(await state()).toBe("unusable");
  await expect(reviewWizard(after())).rejects.toThrow("only be discarded");
  await discard();
  expect(await state()).toBe("none");
});

test("keeps the settings from before out of the sandbox", async () => {
  write(settings, PROMPT, "Old.\n");
  fake.pi.run = async () => {
    const before = join(cache, "wizard-before");
    expect(existsSync(before)).toBe(true);
    expect(statSync(before).mode & 0o777).toBe(0o700);
    expect(fake.existing.flatMap(({ mounts }) => mounts)).toEqual([draftHome]);
    return 0;
  };
  expect((await run()).result).toMatchObject({ outcome: "unchanged" });
  expect.assertions(4);
});

test("gives the wizard no model that needs a key, and blocks its server", async () => {
  const file = join(settings, "models.json");
  const data = JSON.parse(readFileSync(file, "utf8"));
  const paid = {
    baseUrl: "https://paid.example/v1",
    apiKey: "sbx-paid",
    models: [{ id: "p" }],
  };
  data.providers = { paid, ...data.providers };
  writeFileSync(file, JSON.stringify(data));
  fake.pi.run = async () => {
    // The draft still has it, so that profiles can list it.
    expect(readFileSync(draft("models.json"), "utf8")).toContain("paid");
    return 0;
  };
  expect((await run()).result).toMatchObject({ outcome: "unchanged" });
  expect(copied.get("/home/agent/.pi/agent/models.json")).not.toContain("paid");
  const network = fake.calls.filter((call) => /^(allow|block|pi)/.test(call));
  expect(network.map((call) => call.split(" --append")[0])).toEqual([
    "block paid.example:443",
    "allow models.example:443",
    "pi --model local/m",
  ]);

  fake.calls.length = 0;
  fake.sandboxes.blockNetwork = async () => {
    throw new Error("can still reach it");
  };
  expect((await run()).result).toBe("can still reach it");
  expect(fake.calls.some((call) => call.startsWith("pi"))).toBe(false);

  data.providers = { paid };
  writeFileSync(file, JSON.stringify(data));
  expect((await run()).result).toContain("needs an API key");
});
