import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  fakeSandboxes,
  git,
  tempHome,
  write,
  writeUseCase,
} from "../core/test-helpers.ts";
import { type Answer, ENTER, fakeUi } from "./fake-prompts.ts";
import { type Actions, createProgram } from "./program.ts";

let home: string;
let libraryDir: string;

beforeEach(() => {
  home = tempHome();
  libraryDir = join(home, ".config", "rho", "library");
  writeUseCase(home);
  write(home, "shared/skills/think/SKILL.md");
});
afterEach(() => rmSync(home, { recursive: true }));

/** Runs a command. Without any answers, there is no terminal. */
async function rho(command: string, ...answers: Answer[]) {
  return run(command, answers.length > 0 ? answers : undefined);
}
async function run(command: string, answers: Answer[] | undefined) {
  const { ui, asked, said, printed, notified } = fakeUi(answers);
  const program = createProgram("1.2.3", [], {} as Actions, {
    cwd: home,
    home,
    sandboxes: fakeSandboxes().sandboxes,
    ui,
  });
  await program.parseAsync(command.split(" "), { from: "user" });
  return { out: [...notified, ...printed].join("\n"), asked, said };
}
const profile = (name: string) =>
  JSON.parse(readFileSync(profilePath(name), "utf8"));
const profilePath = (name: string) =>
  join(libraryDir, "profiles", `${name}.json`);
const picks = (name: string) =>
  profile(name).resources.map((item: { resource: string }) => item.resource);

const COMMIT_AND_PACKAGE = [
  "skills/commit",
  "packages/@tintinweb/pi-subagents",
];

test("adds, lists and removes resources", async () => {
  const added = await rho("resource add coding shared");
  expect(added.out).toContain("Added:\n  coding/skills/commit");
  expect(added.out).toContain("Skipped:\n  coding/claudecode");

  const { out } = await rho("resource list");
  expect(out.split("\n")).toEqual(
    [
      "RESOURCE  DETAILS",
      "coding/skills/commit",
      "coding/skills/init-workflows              repo-level",
      "coding/prompts/sprint.md",
      "coding/agents/triage.md                   repo-level",
      "coding/workflows/sprint.js",
      "coding/bin/test-slot",
      "coding/packages/@tintinweb/pi-subagents  0.27.0",
      "shared/skills/think",
    ].map((line) =>
      line.replace(/^(\S+)\s+(\S+)$/, (_, a, b) => `${a.padEnd(39)}  ${b}`),
    ),
  );
  const json = JSON.parse((await rho("resource list --json")).out);
  expect(json[0]).toEqual({
    id: "coding/skills/commit",
    useCase: "coding",
    type: "skill",
    name: "commit",
    scope: "user",
    path: join(libraryDir, "use-cases/coding/skills/commit"),
    profiles: [],
  });

  await rho("resource remove coding/skills/commit", false);
  expect((await rho("resource list")).out).toContain("coding/skills/commit");
  await expect(rho("resource remove coding/skills/commit")).rejects.toThrow(
    "--yes",
  );
  await rho("resource remove coding/skills/commit -y");
  await rho("resource remove coding/packages/@tintinweb/pi-subagents", true);
  const left = (await rho("resource list")).out;
  expect(left).not.toContain("coding/skills/commit");
  expect(left).not.toContain("pi-subagents");
  await expect(rho("resource remove nope -y")).rejects.toThrow("no resource");
});

test("says how to start when there is nothing yet", async () => {
  expect((await rho("resource list")).out).toContain("rho resource add");
  expect((await rho("resource list --json")).out).toBe("[]");
  expect((await rho("profile list")).out).toContain("rho profile create");
  expect((await rho("profile list --json")).out).toBe("[]");
  const { asked, out } = await rho("profile create coding", ENTER);
  expect(asked).toEqual([]);
  expect(out).toContain("add resources later");
});

test("creates a profile from picked resources and use-cases", async () => {
  await rho("resource add coding shared");
  const { out, asked } = await rho("profile create mine", [
    ...COMMIT_AND_PACKAGE,
    "skills/init-workflows",
    "shared",
  ]);
  expect(asked[0]?.choices).toEqual([
    "skills/commit",
    "skills/init-workflows  (repo-level)",
    "prompts/sprint.md",
    "agents/triage.md  (repo-level)",
    "workflows/sprint.js",
    "bin/test-slot",
    "packages/@tintinweb/pi-subagents  (0.27.0)",
    "skills/think",
  ]);
  expect(asked[0]?.initial).toEqual([]);
  expect(out).toContain("Saved profile mine: 4 resources");
  expect(profile("mine")).toEqual({
    schemaVersion: 1,
    name: "mine",
    resources: [
      { resource: "coding/skills/commit", scope: "user" },
      { resource: "coding/skills/init-workflows", scope: "repo" },
      { resource: "shared/skills/think", scope: "user" },
    ],
    packages: ["npm:@tintinweb/pi-subagents@0.27.0"],
    settings: {},
  });
  expect(git(libraryDir, "status", "--porcelain")).toBe("");
  await expect(rho("profile create mine", ["coding"])).rejects.toThrow(
    "exists",
  );
});

test("asks for a new profile's name, until it is a good one", async () => {
  await rho("resource add coding");
  await rho("profile create mine", ["coding"]);
  const { said } = await rho("profile create", "../x", "mine", "other", [
    "coding",
  ]);
  expect(said).toEqual([
    expect.stringContaining("can't be"),
    expect.stringContaining("already exists"),
  ]);
  expect(picks("other")).toEqual(picks("mine"));
  await expect(run("profile create", [])).rejects.toThrow("nothing was saved");
});

test("a new profile needs only a name", async () => {
  const empty = { resources: [], packages: [], settings: {} };
  await rho("profile create plain");
  expect(profile("plain")).toEqual({
    ...{ schemaVersion: 1, name: "plain" },
    ...empty,
  });
  await rho("profile create high --set defaultThinkingLevel=high");
  expect(profile("high").settings).toEqual({ defaultThinkingLevel: "high" });

  // In a terminal, the list can stay empty.
  await rho("resource add coding");
  const { asked, out } = await rho("profile create asked", []);
  expect(asked).toHaveLength(1);
  expect(out).toContain("Saved profile asked: 0 resources");
  expect(profile("asked")).toMatchObject(empty);
  await expect(rho("profile edit asked")).rejects.toThrow("terminal");
});

test("saves nothing if cancelled, or without a name", async () => {
  await rho("resource add coding");
  await expect(run("profile create mine", [])).rejects.toThrow("Cancelled");
  await expect(rho("profile create")).rejects.toThrow("a name");
  await expect(rho("profile create ../x", ["coding"])).rejects.toThrow(
    "can't be",
  );
  expect((await rho("profile list --json")).out).toBe("[]");
});

test("asks again when two picks have the same name, and keeps them", async () => {
  write(home, "other/skills/Commit/SKILL.md");
  await rho("resource add coding other");
  const { asked, said } = await rho(
    "profile create mine",
    ["skills/commit", "other"],
    ["skills/commit"],
  );
  expect(said).toEqual([
    expect.stringContaining("have the same name. Pick one."),
  ]);
  expect(asked[1]?.initial).toEqual(["skills/commit", "skills/Commit"]);
  expect(picks("mine")).toEqual(["coding/skills/commit"]);
});

test("edit marks the current picks, and keeps settings and scopes", async () => {
  await rho("resource add coding shared");
  const three = ["skills/commit", "skills/init-workflows", "prompts/sprint.md"];
  await rho("profile create mine", three);
  const edited = {
    ...profile("mine"),
    packages: ["npm:by-hand@1.0.0"],
    settings: { hideThinkingBlock: true },
  };
  edited.resources[0].scope = "repo";
  writeFileSync(profilePath("mine"), JSON.stringify(edited));

  const { asked } = await rho("profile edit mine", ["skills/commit", "shared"]);
  expect(asked[0]?.initial).toEqual([
    "skills/commit",
    "skills/init-workflows  (repo-level)",
    "prompts/sprint.md",
  ]);
  expect(profile("mine")).toEqual({
    ...edited,
    resources: [
      { resource: "coding/skills/commit", scope: "repo" },
      { resource: "shared/skills/think", scope: "user" },
    ],
  });
});

test("edit takes a package's new version, and drops missing resources", async () => {
  await rho("resource add coding");
  await rho("profile create mine", ["coding"]);
  await rho(
    "resource add npm:@tintinweb/pi-subagents@0.28.0 --use-case coding -y",
  );
  rmSync(join(libraryDir, "use-cases/coding/skills/commit"), {
    recursive: true,
  });
  expect((await rho("profile show mine")).out).toMatch(
    /coding\/skills\/commit +user-level, not in the library/,
  );
  const { out } = await rho("profile edit mine", ENTER);
  expect(out).toContain("Dropped coding/skills/commit");
  expect(out).toContain("changed from 0.27.0 to 0.28.0");
  expect(profile("mine").packages).toEqual([
    "npm:@tintinweb/pi-subagents@0.28.0",
  ]);
  expect(picks("mine")).not.toContain("coding/skills/commit");
});

test("a resource can't be removed while a profile uses it", async () => {
  await rho("resource add coding");
  await rho("profile create mine", COMMIT_AND_PACKAGE);
  for (const id of ["skills/commit", "packages/@tintinweb/pi-subagents"]) {
    await expect(rho(`resource remove coding/${id} -y`)).rejects.toThrow(
      "still used by: mine",
    );
  }
  await rho("resource remove coding/prompts/sprint.md -y");
  await rho("profile remove mine", true);
  await rho("resource remove coding/skills/commit -y");
  await expect(rho("profile show mine")).rejects.toThrow("no profile");
  await expect(rho("profile remove ../../models -y")).rejects.toThrow(
    "can't be a profile name",
  );
});

test("shows a profile, as text and JSON", async () => {
  await rho("resource add coding");
  await rho("profile create mine", COMMIT_AND_PACKAGE);
  expect((await rho("profile list")).out).toBe(
    "PROFILE  RESOURCES\nmine     2",
  );
  const { out } = await rho("profile show mine");
  expect(out).toContain(`File: ${profilePath("mine")}`);
  const json = JSON.parse((await rho("profile show mine --json")).out);
  expect(json).toEqual({
    name: "mine",
    file: profilePath("mine"),
    resources: [{ resource: "coding/skills/commit", scope: "user" }],
    packages: ["npm:@tintinweb/pi-subagents@0.27.0"],
    settings: {},
  });
});

test("lists the profiles when a name is missing", async () => {
  await expect(run("profile edit", [])).rejects.toThrow("no profiles yet");
  await rho("resource add coding");
  await rho("profile create a", ["coding"]);
  await rho("profile create b", ["coding"]);

  const { asked, out } = await rho("profile show", "b");
  expect(asked[0]?.choices).toEqual(["a", "b"]);
  expect(out).toContain(`File: ${profilePath("b")}`);
  await rho("profile edit", "b", ["skills/commit"]);
  expect(picks("b")).toEqual(["coding/skills/commit"]);
  await rho("profile remove", "a", true);
  expect((await rho("profile list")).out).toBe(
    "PROFILE  RESOURCES\nb        1",
  );

  for (const command of ["edit", "show", "remove"]) {
    await expect(run(`profile ${command}`, [])).rejects.toThrow(
      "No profile was chosen",
    );
    await expect(rho(`profile ${command}`)).rejects.toThrow("rho profile list");
  }
});

test("lists the resources when a name is missing", async () => {
  await expect(run("resource remove", [])).rejects.toThrow("library is empty");
  await rho("resource add coding");
  const { asked, out } = await rho(
    "resource remove",
    "coding/skills/commit",
    true,
  );
  expect(asked[0]?.choices).toHaveLength(7);
  expect(asked[1]?.message).toBe(
    "Remove coding/skills/commit from the library?",
  );
  expect(out).toBe("Removed coding/skills/commit");
  await expect(run("resource remove", [])).rejects.toThrow(
    "No resource was chosen",
  );
  await expect(rho("resource remove -y")).rejects.toThrow("rho resource list");
});

test("creates and edits a profile with options, and asks nothing", async () => {
  await rho("resource add coding shared");
  const created = await rho(
    "profile create mine --add coding shared/skills/think --remove coding/skills/commit --set defaultThinkingLevel=high",
  );
  expect(created.out).toContain("Saved profile mine: 7 resources");
  expect(picks("mine")).not.toContain("coding/skills/commit");
  expect(profile("mine").settings).toEqual({ defaultThinkingLevel: "high" });

  await rho(
    "resource add npm:@tintinweb/pi-subagents@0.28.0 --use-case coding -y",
  );
  const { out, asked } = await run(
    "profile edit mine --remove coding --add coding/skills/commit --add coding/packages/@tintinweb/pi-subagents --repo-level shared --unset defaultThinkingLevel --set hideThinkingBlock=true",
    [],
  );
  expect(asked).toEqual([]);
  expect(out).toContain("Saved profile mine: 3 resources");
  expect(out).toContain("changed from 0.27.0 to 0.28.0");
  expect(profile("mine")).toEqual({
    schemaVersion: 1,
    name: "mine",
    resources: [
      { resource: "shared/skills/think", scope: "repo" },
      { resource: "coding/skills/commit", scope: "user" },
    ],
    packages: ["npm:@tintinweb/pi-subagents@0.28.0"],
    settings: { hideThinkingBlock: true },
  });
  expect(git(libraryDir, "status", "--porcelain")).toBe("");
});

test("options save the same file as the checkboxes", async () => {
  await rho("resource add coding shared");
  await rho("profile create mine", ["coding", "skills/think"]);
  const picked = readFileSync(profilePath("mine"), "utf8");
  await rho("profile remove mine -y");
  await rho("profile create mine --add shared/skills/think coding");
  expect(readFileSync(profilePath("mine"), "utf8")).toBe(picked);
});

test("saves nothing if an option is wrong", async () => {
  await rho("resource add coding");
  await rho("profile create mine --add coding");
  const before = readFileSync(profilePath("mine"), "utf8");
  for (const [options, message] of [
    ["--add nope", "library has no"],
    ["--set theme=dark --repo-level nope", "doesn't pick"],
    ["--set theme", "needs a setting"],
    ["--set sessionDir=/tmp", "sessionDir"],
  ] as const) {
    await expect(rho(`profile edit mine ${options}`)).rejects.toThrow(message);
  }
  await expect(rho("profile create new --add nope")).rejects.toThrow("nope");
  await expect(rho("profile create --add coding")).rejects.toThrow("a name");
  await expect(rho("profile edit mine")).rejects.toThrow("terminal");
  expect(readFileSync(profilePath("mine"), "utf8")).toBe(before);
  expect(JSON.parse((await rho("profile list --json")).out)).toHaveLength(1);
  expect(git(libraryDir, "status", "--porcelain")).toBe("");
});

/** Adds a server that needs a key to models.json, or leaves only that one. */
const addKeyServer = (keepsLocal = true) =>
  write(
    home,
    ".config/rho/models.json",
    JSON.stringify({
      providers: {
        ...(keepsLocal && {
          local: { baseUrl: "https://a.example/v1", models: [{ id: "m" }] },
        }),
        paid: {
          baseUrl: "https://paid.example/v1",
          apiKey: "sbx-paid",
          models: [{ id: "p" }, { id: "q" }],
        },
      },
    }),
  );

test("a profile can list models, even with an empty library", async () => {
  addKeyServer();
  const { out } = await rho("profile create mine --models paid/p local/m");
  expect(out).toContain("prompts and code to paid.example:443");
  expect(profile("mine").models).toEqual(["paid/p", "local/m"]);
  expect((await rho("profile list")).out).toContain("paid/p, local/m");
  expect((await rho("profile show mine")).out).toContain(
    "Models: paid/p, local/m",
  );
  expect(JSON.parse((await rho("profile list --json")).out)[0].models).toEqual([
    "paid/p",
    "local/m",
  ]);

  // Only a new model with a key is worth a warning.
  const edited = await rho("profile edit mine --models local/m paid/p");
  expect(edited.out).not.toContain("prompts and code");
  expect(profile("mine").models).toEqual(["local/m", "paid/p"]);

  for (const [options, message] of [
    ["--models nope/x", "Use one of: local/m, paid/p, paid/q"],
    ["--models paid/p paid/p", "listed twice"],
  ] as const) {
    await expect(rho(`profile edit mine ${options}`)).rejects.toThrow(message);
  }
  expect(profile("mine").models).toEqual(["local/m", "paid/p"]);

  await rho("profile edit mine --default-models");
  expect(profile("mine")).not.toHaveProperty("models");
});

test("says why a profile should list models, only if every model needs a key", async () => {
  addKeyServer();
  const reason = "Your models need an API key";
  expect((await rho("profile create a")).out).not.toContain(reason);

  addKeyServer(false);
  const { out } = await rho("profile create b");
  expect(out).toContain(`${reason}, and paid gets your prompts and code.`);
  expect(out).toContain("rho profile edit b --models <provider/id>");
  const listed = await rho("profile create c --models paid/p");
  expect(listed.out).not.toContain(reason);
});

test("goes back to the default models", async () => {
  addKeyServer();
  await rho("resource add coding");
  await rho("profile create mine --add coding --models paid/p");
  await rho("profile edit mine --default-models");
  expect(profile("mine")).not.toHaveProperty("models");
  expect((await rho("profile show mine")).out).toContain(
    "Models: every model that needs no API key",
  );
});

test("asks for models only if one needs a key, or the profile has some", async () => {
  await rho("resource add coding");
  const plain = await rho("profile create plain", ["skills/commit"]);
  expect(plain.asked).toHaveLength(1);

  addKeyServer();
  const { asked } = await rho(
    "profile create mine",
    ["skills/commit"],
    ["m (local)", "q (paid)"],
    "q (paid)",
  );
  expect(asked[1]?.choices).toEqual([
    "m (local)",
    "p (paid)   needs an API key",
    "q (paid)   needs an API key",
  ]);
  expect(profile("mine").models).toEqual(["paid/q", "local/m"]);

  // Enter keeps everything, with the same model first.
  const again = await rho("profile edit mine", ENTER, ENTER, ENTER);
  expect(again.asked[2]?.initial).toBe("q (paid)");
  expect(profile("mine").models).toEqual(["paid/q", "local/m"]);
  await rho("profile edit mine", ENTER, []);
  expect(profile("mine")).not.toHaveProperty("models");
});

test("asks only for models if the library is empty", async () => {
  addKeyServer();
  await rho("profile create mine", ["p (paid)"]);
  expect(profile("mine")).toMatchObject({ resources: [], models: ["paid/p"] });
  await rho("profile create other", []);
  expect(profile("other")).not.toHaveProperty("models");
});

test("chooses keys and variables with options, or from a list", async () => {
  await rho("key add SEARCH_API_KEY --host api.search.example");
  await rho("key add OTHER_TOKEN --host other.example");
  const { out } = await rho(
    "profile create web --keys SEARCH_API_KEY --env LOG_LEVEL=debug A=b=c",
  );
  expect(out).toContain("can use SEARCH_API_KEY at api.search.example");
  expect(profile("web")).toMatchObject({
    keys: ["SEARCH_API_KEY"],
    env: { LOG_LEVEL: "debug", A: "b=c" },
  });
  const shown = (await rho("profile show web")).out;
  expect(shown).toContain("Keys: SEARCH_API_KEY\n");
  expect(shown).toContain("Variables: LOG_LEVEL=debug, A=b=c\n");
  expect(JSON.parse((await rho("profile list --json")).out)[0]).toMatchObject({
    keys: ["SEARCH_API_KEY"],
  });

  await rho("profile edit web", ["OTHER_TOKEN"]);
  expect(profile("web").keys).toEqual(["OTHER_TOKEN"]);
  await rho("profile edit web --no-keys --env A=2 --unset-env LOG_LEVEL");
  expect(profile("web").env).toEqual({ A: "2" });
  expect(profile("web")).not.toHaveProperty("keys");

  await expect(rho("profile edit web --keys NOPE_KEY")).rejects.toThrow(
    "rho key add NOPE_KEY",
  );
  await expect(rho("profile edit web --env X_TOKEN=1")).rejects.toThrow(
    "looks like a key",
  );
  await expect(rho("profile edit web --unset-env NOPE")).rejects.toThrow(
    'no variable "NOPE"',
  );
});

test("adds a local MCP server, which can only be user-level", async () => {
  const server = '{"command":"npx","args":["-y","search-mcp@1.2.3"]}';
  write(home, "web/mcp/search.json", server);
  write(home, "web/mcp/loose.json", '{"command":"npx","args":["x"]}');
  write(home, "web/mcp/team.json", server);
  write(home, "web/skills/find/SKILL.md");
  const repoLevel = { common: [], "": ["mcp/team.json"] };
  write(home, "web/repo-level.json", JSON.stringify({ repo_level: repoLevel }));
  const { out } = await rho("resource add web");
  expect(out).toContain("web/mcp/search.json");
  expect(out).toMatch(/Skipped:\n(.*\n)*.*loose.json: .*exact version/);
  expect(out).toMatch(/team.json: is a local MCP server/);
  await expect(
    rho("resource add web/mcp/loose.json --use-case web"),
  ).rejects.toThrow("exact version");
  await rho("resource add web/mcp/search.json --use-case web --type mcp");

  await rho("profile create web --add web --repo-level web");
  expect(profile("web").resources).toEqual([
    { resource: "web/skills/find", scope: "repo" },
    { resource: "web/mcp/search.json", scope: "user" },
  ]);
  await expect(
    rho("profile edit web --repo-level web/mcp/search.json"),
  ).rejects.toThrow("it can only be user-level");
});

test("adds a local MCP server from a package", async () => {
  const add = "resource add npm:@scope/search-mcp@1.2.3 --use-case web";
  await rho(`${add} --type mcp --name search --keys SEARCH_API_KEY`);
  const file = join(home, ".config/rho/library/use-cases/web/mcp/search.json");
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
    command: "npx",
    args: ["-y", "@scope/search-mcp@1.2.3"],
    env: { SEARCH_API_KEY: "\u0024{SEARCH_API_KEY}" },
  });
  const listed = async () =>
    JSON.parse((await rho("resource list --json")).out)[0];
  expect(await listed()).toMatchObject({
    id: "web/mcp/search.json",
    needs: ["SEARCH_API_KEY"],
  });
  await rho(`${add} --type mcp --name search --yes`);
  expect(JSON.parse(readFileSync(file, "utf8"))).not.toHaveProperty("env");
  expect((await listed()).needs).toEqual([]);
  // The list still works if the user breaks the file.
  writeFileSync(file, "{}");
  expect(await listed()).not.toHaveProperty("needs");
});

test.each([
  ["npm:a@1.2.3 --type mcp", "with --name"],
  ["npm:a --type mcp --name a", "needs an exact version"],
  ["npm:a@latest --type mcp --name a", "needs an exact version"],
  ["npm:a@1.2.3 --type mcp --name a.b", "only letters, digits"],
  ["npm:a@1.2.3 --type mcp --name mcp_gateway", "the sandbox's own server"],
  ["npm:a@1.2.3 --type mcp --name a --keys key", "can't be the name of a key"],
  ["npm:a@1.2.3 --name a", "only for a local MCP server"],
])("refuses the local MCP server %s", async (args, message) => {
  await expect(rho(`resource add ${args} --use-case web`)).rejects.toThrow(
    message,
  );
});

test("two local servers can't have names that Pi takes for one", async () => {
  const server = '{"command":"a"}';
  write(home, "one/mcp/my-server.json", server);
  write(home, "two/mcp/my_server.json", server);
  await rho("resource add one two");
  await expect(rho("profile create both --add one two")).rejects.toThrow(
    "have the same name",
  );
});
