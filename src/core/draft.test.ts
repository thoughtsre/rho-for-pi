import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  type Review,
  readSettings,
  reviewDraft,
  writeSettings,
} from "./draft.ts";
import type { FileTree } from "./files.ts";
import { addResources } from "./library.ts";
import { git, tempHome, write } from "./test-helpers.ts";
import { showHidden } from "./text.ts";

const SKILL = "library/use-cases/coding/skills/commit/SKILL.md";
const PROFILE = "library/profiles/research.json";

let home: string;
let draftHome: string;
let before: FileTree;
/** Below these, a path is as `readSettings` has it. */
let settings: string;
let draft: string;

beforeEach(async () => {
  home = tempHome();
  settings = join(home, ".config", "rho");
  write(home, "in/skills/commit/SKILL.md", "Commit.\n");
  write(home, "in/skills/commit/notes.md", "Notes.\n");
  write(home, "in/bin/tool", "#!/bin/sh\n");
  chmodSync(join(home, "in/bin/tool"), 0o755);
  await addResources({
    libraryDir: join(settings, "library"),
    sources: ["in", "npm:pi-search@1.0.0"],
    cwd: home,
    useCase: "coding",
    confirm: async () => true,
  });
  write(settings, PROFILE, profile("research", ["coding/skills/commit"]));
  before = await readSettings(home);
  draftHome = join(home, "draft");
  draft = join(draftHome, ".config", "rho");
  await writeSettings(draftHome, before);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true });
});

function profile(name: string, resources: string[], more: object = {}) {
  return JSON.stringify({
    schemaVersion: 1,
    name,
    resources: resources.map((resource) => ({ resource, scope: "user" })),
    ...more,
  });
}

const review = <T>(use: (review: Review) => Promise<T>) =>
  reviewDraft({ home, draftHome, sandboxes }, before, use);
const sandboxes = {
  registeredServers: async () => [
    { name: "notion", status: "ready" as const, onHost: false },
    { name: "files", status: "ready" as const, onHost: true },
  ],
};
const changes = () => review(async ({ changes }) => changes);
const save = () => review(({ save }) => save());
const read = (root: string, path: string) =>
  readFileSync(join(root, path), "utf8");
const log = () => git(join(settings, "library"), "log", "--format=%s");
interface Provider {
  baseUrl: string;
  apiKey?: string;
  models: { id: string; baseUrl?: string; contextWindow?: number }[];
}
const models = (
  change: (providers: Record<string, Provider> & { local: Provider }) => void,
) => {
  const data = JSON.parse(read(draft, "models.json"));
  change(data.providers);
  write(draft, "models.json", JSON.stringify(data));
};
const useCase = (packages: string[], repoLevel: string[] = []) =>
  write(
    draft,
    "library/use-cases/coding/use-case.json",
    JSON.stringify({ schemaVersion: 1, packages, repoLevel }),
  );

test("a draft without edits has no changes, and leaves no copies", async () => {
  const temporary = join(home, "tmp");
  mkdirSync(temporary);
  vi.stubEnv("TMPDIR", temporary);
  // Git history, and files that rho never keeps, aren't changes.
  git(join(draft, "library"), "init", "-q");
  write(draft, "library/.gitignore", "*");
  write(draft, "library/use-cases/coding/skills/commit/auth.json", "{}");
  await review(async ({ changes, diff }) => {
    expect(readdirSync(temporary)).toHaveLength(1);
    expect(changes).toEqual([]);
    expect(await diff()).toBe("");
  });
  expect(readdirSync(temporary)).toEqual([]);
});

test("lists every kind of change, with the risky ones first", async () => {
  write(draft, SKILL, "Commit well.\n");
  rmSync(join(draft, "library/use-cases/coding/bin/tool"));
  write(draft, "library/use-cases/web/extensions/fetch.ts", "export {};\n");
  write(draft, "library/use-cases/web/prompts/ask.md", "Ask.\n");
  useCase(["npm:pi-search@1.1.0"], ["skills/commit"]);
  write(
    draft,
    PROFILE,
    profile("research", ["web/prompts/ask.md"], {
      packages: ["npm:unknown@2.0.0"],
      settings: { defaultThinkingLevel: "high" },
    }),
  );
  models((providers) => {
    providers.local.baseUrl = "https://other.example/v1";
    providers.local.models = [{ id: "m", contextWindow: 9 }];
    providers.new = {
      baseUrl: "https://new.example/v1",
      models: [{ id: "n", baseUrl: "https://hidden.example" }],
    };
  });
  const found = await changes();
  expect(
    found.map(({ risk = "", action, name, details }) =>
      [risk, action, name, ...details].join(" | "),
    ),
  ).toEqual([
    "server | changed | server address of local | was https://models.example/v1 (models.example) | now https://other.example/v1 (other.example)",
    "server | added | server address of new | now https://new.example/v1 (new.example)",
    "server | added | server address of new / models / n | now https://hidden.example (hidden.example)",
    "code | changed | package coding/packages/pi-search | npm:pi-search@1.0.0 → npm:pi-search@1.1.0",
    "code | added | extension web/extensions/fetch.ts",
    "code | added | package npm:unknown@2.0.0 | only in profile research, not in the library",
    " | changed | skill coding/skills/commit | profiles now make it repo-level at first",
    " | removed | script coding/bin/tool",
    " | added | prompt web/prompts/ask.md",
    ' | changed | profile research | no longer picks coding/skills/commit | picks web/prompts/ask.md (user-level) | picks unknown (2.0.0) | sets defaultThinkingLevel to "high"',
    " | changed | model local/m",
    " | added | model new/n",
    " | added | provider new",
  ]);
});

test("reports changes that have no better description", async () => {
  write(draft, "models.json", `${read(draft, "models.json")}\n`);
  write(
    draft,
    "library/use-cases/coding/use-case.json",
    `${read(draft, "library/use-cases/coding/use-case.json")} `,
  );
  expect((await changes()).map(({ name }) => name).sort()).toEqual([
    "library/use-cases/coding/use-case.json",
    "models.json",
  ]);
});

test("saves only what changed, with history and a copy of models.json", async () => {
  const old = read(settings, "models.json");
  write(draft, SKILL, "Commit well.\n");
  rmSync(join(draft, "library/use-cases/coding/bin/tool"));
  write(draft, "library/use-cases/web/bin/run", "#!/bin/sh\n");
  chmodSync(join(draft, "library/use-cases/web/bin/run"), 0o755);
  models((providers) => {
    providers.local.models.push({ id: "m2" });
  });
  // An edit elsewhere doesn't conflict, and must stay.
  write(settings, "library/profiles/mine.json", profile("mine", []));
  await save();
  expect(read(settings, SKILL)).toBe("Commit well.\n");
  expect(existsSync(join(settings, "library/use-cases/coding/bin"))).toBe(
    false,
  );
  expect(read(settings, "library/profiles/mine.json")).toContain("mine");
  expect(read(settings, "models.json")).toBe(read(draft, "models.json"));
  expect(read(settings, "models.json.bak")).toBe(old);
  expect(log().split("\n").slice(0, 2)).toEqual([
    "Save changes from the wizard",
    "Save changes made by hand",
  ]);
  const saved = await readSettings(home);
  expect(saved.get("library/use-cases/web/bin/run")?.executable).toBe(true);
  expect(git(join(settings, "library"), "status", "--porcelain")).toBe("");
});

test.each([
  ["the same file", SKILL],
  ["another file of the resource", SKILL.replace("SKILL.md", "notes.md")],
  ["models.json", "models.json"],
])("saves nothing if the user changed %s meanwhile", async (_what, path) => {
  write(draft, SKILL, "Commit well.\n");
  models((providers) => {
    providers.local.models.push({ id: "m2" });
  });
  write(settings, path, `${read(settings, path)}\n`);
  const [mine, commits] = [await readSettings(home), log()];
  await expect(save()).rejects.toThrow("while the wizard was open");
  expect(await readSettings(home)).toEqual(mine);
  expect(log()).toBe(commits);
});

test.each([
  ["library/notes.txt", "x", "doesn't belong"],
  ["library/profiles/notes.txt", "x", "doesn't belong"],
  ["library/profiles/.hidden.json", "{}", "doesn't belong"],
  ["library/use-cases/web/other/x.md", "x", "doesn't belong"],
  ["library/use-cases/web/prompts/x.txt", "x", "doesn't belong"],
  ["library/use-cases/Web/prompts/x.md", "x", "can't be a use-case name"],
  ["library/use-cases/web/prompts/a b.md", "x", "doesn't accept"],
  ["library/profiles/broken.json", "{", "draft/.config/rho/library/profiles"],
  ["library/profiles/other.json", profile("x", []), 'name must be "other"'],
  ["library/use-cases/web/use-case.json", "{}", "schemaVersion"],
  ["models.json", "{}", "no provider lists a model"],
  [
    "library/use-cases/web/extensions/x/package.json",
    '{"pi":{"extensions":[]},"dependencies":{"ms":"1.0.0"}}',
    "needs npm packages (ms)",
  ],
])("refuses a draft with a bad %s", async (path, text, message) => {
  write(draft, path, text);
  await expect(changes()).rejects.toThrow(message);
});

test("refuses a resource that lost what makes it one", async () => {
  rmSync(join(draft, SKILL));
  await expect(changes()).rejects.toThrow("no longer a skill");
});

test.each([
  ["a file", "library/use-cases/coding/skills/commit/link"],
  ["models.json", "models.json"],
  ["the library", "library"],
  ["the folder around it", ""],
])("refuses a symlink in place of %s", async (_what, path) => {
  const at = join(draft, path);
  const secret = join(home, "secret");
  mkdirSync(secret);
  rmSync(at, { recursive: true, force: true });
  symlinkSync(secret, at);
  await expect(changes()).rejects.toThrow(/symlink|isn't a folder/);
});

test("refuses a draft that grew too much", async () => {
  const file = join(draft, "library/use-cases/coding/skills/commit/big");
  writeFileSync(file, "");
  // This takes no space on the disk, but would in memory.
  truncateSync(file, 10_000_000_000);
  await expect(changes()).rejects.toThrow("too much");
});

test("the diff shows what a file tries to hide", async () => {
  const skill = "library/use-cases/coding/skills/commit";
  write(draft, `${skill}/.gitattributes`, "* -diff\n");
  write(draft, SKILL, "Commit.\nsafe\r\u001b[2Kevil \u202e\u200b\u{e0041}\n");
  write(draft, `${skill}/binary`, "\0hidden text\n");
  await review(async ({ diff }) => {
    const text = await diff();
    expect(text).toContain(
      "+safe<U+000D><U+001B>[2Kevil <U+202E><U+200B><U+E0041>",
    );
    expect(text).toContain("+<U+0000>hidden text");
    expect(text).toContain(`--- old/${SKILL}`);
    expect(text).not.toContain("coding/bin/tool");
  });
});

test("leaves ordinary text as it is", () => {
  const text = "Tab\tline\nÜber 漢字 → 😀";
  expect(showHidden(text)).toBe(text);
});

test("shows what changed in each file, by its place in the settings", async () => {
  const skill = "library/use-cases/coding/skills/commit";
  write(draft, SKILL, "Commit well.\n");
  write(draft, `${skill}/a\nb.md`, "diff --git x\rdiff --git y\u2028z\n");
  chmodSync(join(draft, `${skill}/notes.md`), 0o755);
  rmSync(join(draft, "library/use-cases/coding/bin/tool"));
  await review(async ({ files, changes }) => {
    expect(await files()).toEqual([
      {
        path: "library/use-cases/coding/bin/tool",
        lines: ["@@ -1 +0,0 @@", "-#!/bin/sh"],
        omitted: 0,
      },
      {
        path: SKILL,
        lines: ["@@ -1 +1 @@", "-Commit.", "+Commit well."],
        omitted: 0,
      },
      {
        path: `${skill}/a<U+000A>b.md`,
        lines: ["@@ -0,0 +1 @@", "+diff --git x<U+000D>diff --git y<U+2028>z"],
        omitted: 0,
      },
      {
        path: `${skill}/notes.md`,
        lines: [],
        omitted: 0,
        executable: true,
      },
    ]);
    expect(changes.map(({ path }) => path).sort()).toEqual([
      "library/use-cases/coding/bin/tool",
      skill,
    ]);
  });
});

test("says how much of a long file it leaves out", async () => {
  write(draft, SKILL, "x\n".repeat(6000));
  const [file] = await review(({ files }) => files());
  expect(file?.lines).toHaveLength(5000);
  expect(file?.omitted).toBe(6002 - 5000);
});

test("a review's ID changes with anything that would be saved", async () => {
  const id = () => review(async ({ id }) => id);
  const ids = [await id()];
  write(draft, SKILL, "Commit well.\n");
  ids.push(await id());
  expect(await id()).toBe(ids[1]);
  chmodSync(join(draft, SKILL), 0o755);
  ids.push(await id());
  // Nothing describes this change, but it would be saved.
  write(draft, PROFILE, `${read(draft, PROFILE)} `);
  ids.push(await id());
  expect(new Set(ids).size).toBe(4);
});

test("finds a conflict before the user tries to save", async () => {
  write(draft, SKILL, "Commit well.\n");
  const conflict = () => review(({ conflict }) => conflict());
  expect(await conflict()).toBeUndefined();
  write(settings, SKILL, "Mine.\n");
  expect(await conflict()).toBe("library/use-cases/coding/skills/commit");
  rmSync(join(settings, "models.json"));
  expect(await conflict()).toBe("models.json");
});

/** Starts the draft again, from settings that have a server with a key. */
async function withKeyServer() {
  const data = JSON.parse(read(settings, "models.json"));
  data.providers.paid = {
    baseUrl: "https://paid.example/v1",
    apiKey: "sbx-paid",
    models: [{ id: "p" }],
  };
  write(settings, "models.json", JSON.stringify(data));
  before = await readSettings(home);
  await writeSettings(draftHome, before);
}
const risky = async () =>
  (await changes())
    .filter(({ risk }) => risk === "server")
    .map(({ action, name, details }) => [action, name, ...details].join(" | "));

test("shows first that a profile gets a model with a key", async () => {
  await withKeyServer();
  write(
    draft,
    PROFILE,
    profile("research", ["coding/skills/commit"], {
      models: ["paid/p", "local/m"],
    }),
  );
  expect(await risky()).toEqual([
    "changed | profile research | sends prompts and code to paid.example:443, with your API key | may use only paid/p, local/m",
  ]);

  write(
    draft,
    PROFILE,
    profile("research", ["coding/skills/commit"], { models: ["local/m"] }),
  );
  expect(await risky()).toEqual([]);
  expect((await changes())[0]?.details).toEqual(["may use only local/m"]);
});

test("shows first that a server would no longer be blocked", async () => {
  await withKeyServer();
  models((providers) => {
    if (providers.paid) providers.paid.apiKey = "not-needed";
  });
  expect(await risky()).toEqual([
    "removed | API key of paid | was sbx-paid | rho would no longer block paid.example:443, so every project could use the key that sbx has for it. To delete the key: sbx secret rm --placeholder sbx-paid",
  ]);
  models((providers) => {
    if (providers.paid) providers.paid.apiKey = "sbx-other";
  });
  expect(await risky()).toEqual([
    "changed | API key of paid | was sbx-paid | now sbx-other",
  ]);
  models((providers) => {
    delete providers.paid;
  });
  expect((await risky()).join()).toContain("removed | API key of paid");
});

test("refuses a draft with another server that needs a key", async () => {
  await withKeyServer();
  models((providers) => {
    providers.local.apiKey = "sbx-local";
  });
  await expect(changes()).rejects.toThrow("rho model add --key");
  models((providers) => {
    delete providers.local.apiKey;
    if (providers.paid) providers.paid.baseUrl = "https://elsewhere.example";
  });
  await expect(changes()).rejects.toThrow("elsewhere.example:443");
});

const PLACEHOLDER = `sbx-rho-${"0".repeat(32)}`;
const draftProfile = (more: object) =>
  write(draft, PROFILE, profile("research", ["coding/skills/commit"], more));

/** Gives the user a key that the draft doesn't have. */
function addKey(name: string) {
  const key = { name, placeholder: PLACEHOLDER, hosts: ["api.search.example"] };
  const keys = JSON.stringify({ schemaVersion: 1, keys: [key] });
  write(settings, "keys.json", keys);
}

test("shows first that a profile gets a key or a server", async () => {
  addKey("SEARCH_API_KEY");
  expect([...(await readSettings(home)).keys()]).not.toContain("keys.json");
  draftProfile({
    keys: ["SEARCH_API_KEY"],
    env: { LOG_LEVEL: "debug" },
    mcpServers: ["notion"],
  });
  expect(await risky()).toEqual([
    [
      "changed | profile research",
      "may use your key SEARCH_API_KEY at api.search.example",
      "may use the MCP server notion, with your login or key for it",
      'sets the variable LOG_LEVEL to "debug"',
    ].join(" | "),
  ]);

  await save();
  before = await readSettings(home);
  draftProfile({});
  expect(await risky()).toEqual([]);
  expect((await changes())[0]?.details).toEqual([
    "no longer sets the variable LOG_LEVEL",
    "may no longer use the key SEARCH_API_KEY",
    "may no longer use the MCP server notion",
  ]);
});

test.each([
  [{ keys: ["NEW_API_KEY"] }, "rho key add NEW_API_KEY"],
  [{ mcpServers: ["nope"] }, 'sbx has no MCP server "nope"'],
  [{ mcpServers: ["files"] }, "on this Mac"],
])("refuses a draft with %j", async (more, message) => {
  addKey("SEARCH_API_KEY");
  draftProfile(more);
  await expect(changes()).rejects.toMatchObject({
    code: "bad-draft",
    message: expect.stringContaining(message),
  });
});

test("doesn't refuse a draft for a key that was gone before", async () => {
  write(settings, PROFILE, profile("research", [], { keys: ["GONE_KEY"] }));
  before = await readSettings(home);
  draftProfile({ keys: ["GONE_KEY"] });
  expect(await changes()).toHaveLength(1);
});

test("shows what a local MCP server runs, and checks it", async () => {
  const file = "library/use-cases/coding/mcp/search.json";
  const server = { command: "npx", args: ["-y", "search-mcp@1.2.3"] };
  write(draft, file, JSON.stringify(server));
  expect(await changes()).toEqual([
    {
      action: "added",
      name: "mcp coding/mcp/search.json",
      path: file,
      details: ['runs "npx" "-y" "search-mcp@1.2.3"'],
      risk: "code",
    },
  ]);
  write(draft, file, JSON.stringify({ ...server, args: ["search-mcp"] }));
  await expect(changes()).rejects.toThrow("exact version");
});
