import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { type ListedProvider, RhoError } from "../rho/client.ts";
import { demoData, officeServer, openAiServer } from "../rho/fake.ts";
import {
  button,
  dialog,
  disabled,
  enabled,
  heading,
  showApp,
} from "../test-app.tsx";

const row = async (name: RegExp) =>
  within(await screen.findByRole("row", { name }));

/** The names in all the tables. */
const rows = () =>
  screen.getAllByRole("rowheader").map((cell) => cell.textContent);

describe("Library", () => {
  test("has a card for each use-case, which opens its page", async () => {
    const { user } = await showApp({ screen: "library" });
    const cards = within(
      await screen.findByRole("list", { name: "Use-cases" }),
    );
    expect(cards.getAllByRole("listitem")).toHaveLength(2);
    expect(
      cards.getByRole("button", {
        name: "coding 3 skills 2 agents 1 workflow 1 package",
      }),
    ).toBeTruthy();
    await user.click(
      cards.getByRole("button", {
        name: "research 1 skill 1 prompt 1 extension 1 MCP server",
      }),
    );
    await heading("research");
    expect(screen.getByText("4 resources")).toBeTruthy();
    expect(rows()).toEqual([
      ...["web-search", "read-paper", "summarise", "firecrawl"],
    ]);
    expect(screen.getByRole("cell", { name: "MCP server" })).toBeTruthy();
    await user.click(within(screen.getByRole("main")).getByText("Library"));
    await screen.findByRole("list", { name: "Use-cases" });
  });

  test("finds resources in every use-case", async () => {
    const { user } = await showApp({ screen: "library" });
    await screen.findByRole("list", { name: "Use-cases" });
    const search = screen.getByRole("searchbox", { name: "Find a resource" });
    await user.type(search, "re");
    expect(screen.queryByRole("list", { name: "Use-cases" })).toBeNull();
    // It finds everything in research, by the name of the use-case.
    expect(screen.getByRole("status").textContent).toBe(
      "6 resources in 2 use-cases",
    );
    expect(rows()).toEqual([
      ...["review", "reviewer"],
      ...["web-search", "read-paper", "summarise", "firecrawl"],
    ]);
    await user.type(search, "xyz");
    expect(screen.getByRole("status").textContent).toBe(
      "Nothing matches. Try a shorter name.",
    );
    await user.clear(search);
    await screen.findByRole("list", { name: "Use-cases" });
  });

  test("finds only what is in the use-case that is open", async () => {
    const { user } = await showApp({ screen: "library", useCase: "research" });
    const search = await screen.findByRole("searchbox", {
      name: "Find in research",
    });
    await user.type(search, "re");
    expect(screen.getByRole("status").textContent).toBe("2 resources");
    expect(rows()).toEqual(["read-paper", "firecrawl"]);
    await user.clear(search);
    await user.type(search, "commit");
    expect(screen.getByRole("status").textContent).toMatch(/^Nothing matches/);
    expect(screen.queryByRole("table")).toBeNull();
  });

  test("asks before it removes something", async () => {
    const { user, called } = await showApp({
      screen: "library",
      useCase: "coding",
    });
    await user.click(await button("More for commit"));
    await user.click(await screen.findByRole("menuitem", { name: "Remove…" }));
    const shown = await dialog("Remove commit from the library?");
    const remove = shown.getByRole("button", { name: "Remove from library" });
    await waitFor(() => enabled(remove));
    await user.click(remove);
    await waitFor(() =>
      expect(called("approve")).toEqual([
        [
          "approve",
          ["resource", "remove", "coding/skills/commit"],
          "preview-1",
        ],
      ]),
    );
  });

  test("opens the cards after removing the last resource", async () => {
    const { rho, user } = await showApp({
      screen: "library",
      useCase: "research",
    });
    await user.click(await button("More for read-paper"));
    await user.click(await screen.findByRole("menuitem", { name: "Remove…" }));
    const shown = await dialog("Remove read-paper from the library?");
    const remove = shown.getByRole("button", { name: "Remove from library" });
    await waitFor(() => enabled(remove));
    rho.data.resources = rho.data.resources.filter(
      ({ useCase }) => useCase !== "research",
    );
    await user.click(remove);
    const cards = await screen.findByRole("list", { name: "Use-cases" });
    expect(within(cards).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("takes nothing that is dropped on it", async () => {
    const { rho } = await showApp({ screen: "library", useCase: "coding" });
    await button("More for commit");
    rho.emit("tauri://drag-drop", { paths: ["/Users/ada/plan-mode.ts"] });
    await expect(screen.findByRole("dialog")).rejects.toThrow();
  });
});

describe("Add to library", () => {
  test("starts on the use-case that the user came from, and returns to it", async () => {
    const { user } = await showApp({ screen: "library", useCase: "research" });
    await heading("research");
    await user.click(await button("Add to library"));
    await screen.findByRole("option", { name: "research" });
    expect(screen.getByLabelText("Use-case")).toHaveProperty(
      "value",
      "research",
    );
    await user.click(await button("Cancel"));
    await heading("research");
    await user.click(await button("Add to library"));
    await user.type(await screen.findByLabelText("Path"), "~/skills/cite");
    await user.click(await button("Add to library"));
    const shown = await dialog("Add to the library?");
    const add = shown.getByRole("button", { name: "Add to library" });
    await waitFor(() => enabled(add));
    await user.click(add);
    await heading("research");
  });

  test("shows what a dropped folder has before it adds it", async () => {
    const { rho, user, called } = await showApp({ screen: "add-resource" });
    await screen.findByRole("option", { name: "coding" });
    rho.emit("tauri://drag-drop", {
      paths: ["/Users/ada/skills/release-notes"],
    });
    const shown = await dialog("Add to the library?");
    expect(await shown.findByText("release-notes")).toBeTruthy();
    expect(called("approve")).toEqual([]);
    await user.click(shown.getByRole("button", { name: "Add to library" }));
    await waitFor(() =>
      expect(called("approve")).toEqual([
        [
          "approve",
          ["resource", "add", "/Users/ada/skills/release-notes"],
          "preview-1",
        ],
      ]),
    );
  });

  test("adds a package to a new use-case", async () => {
    const { user, called } = await showApp({ screen: "add-resource" });
    await screen.findByRole("option", { name: "coding" });
    await user.selectOptions(
      screen.getByLabelText("Use-case"),
      "New use-case…",
    );
    await user.type(
      screen.getByLabelText("Name of the new use-case"),
      "writing",
    );
    await user.click(screen.getByRole("radio", { name: /^Package/ }));
    await user.type(screen.getByLabelText("Package"), "@scope/name@1.2.3");
    await user.click(await button("Add to library"));
    const shown = await dialog("Add to the library?");
    const add = shown.getByRole("button", { name: "Add to library" });
    await waitFor(() => enabled(add));
    await user.click(add);
    await waitFor(() =>
      expect(called("approve")).toEqual([
        [
          "approve",
          ["resource", "add", "npm:@scope/name@1.2.3", "--use-case", "writing"],
          "preview-1",
        ],
      ]),
    );
  });

  test("takes a package for an extension, and shows its version", async () => {
    const { user, called } = await showApp({ screen: "add-resource" });
    await screen.findByRole("option", { name: "coding" });
    await user.click(screen.getByRole("radio", { name: /^Extension/ }));
    await user.type(screen.getByLabelText("Package, or path"), "@scope/name");
    await user.click(await button("Add to library"));
    const shown = await dialog("Add to the library?");
    expect(await shown.findByText("@scope/name 0.27.0")).toBeTruthy();
    expect(shown.getByText(/^Pi installs these in the sandbox/)).toBeTruthy();
    await user.click(shown.getByRole("button", { name: "Add to library" }));
    await waitFor(() => expect(called("approve")).toHaveLength(1));
    expect(called("approve")[0]?.[1]).toEqual([
      ...["resource", "add", "@scope/name"],
      ...["--use-case", "coding", "--type", "extension"],
    ]);
  });

  describe("an MCP server", () => {
    const pickServer = async () => {
      const app = await showApp({ screen: "add-resource" });
      await screen.findByRole("option", { name: "coding" });
      await app.user.click(screen.getByRole("radio", { name: /^MCP server/ }));
      return app;
    };

    test("comes from a package with an exact version", async () => {
      const { user, called } = await pickServer();
      const add = await button("Add to library");
      const source = screen.getByLabelText("Package and version");
      await user.type(source, "@acme/firecrawl-mcp");
      await screen.findByText(/^Add an exact version/);
      disabled(add);
      await user.type(source, "@3.2.1");
      const name = screen.getByLabelText("Name");
      expect(name).toHaveProperty("value", "firecrawl");
      await user.clear(name);
      await user.type(name, "mcp-gateway");
      await screen.findByText(/is the sandbox's own server/);
      disabled(add);
      await user.clear(name);
      await user.type(name, "crawler");
      await user.click(
        await screen.findByRole("checkbox", { name: /^FIRECRAWL_API_KEY/ }),
      );
      await user.click(add);
      const shown = await dialog("Add to the library?");
      await shown.findByText(/^Pi starts it inside the sandbox/);
      await user.click(shown.getByRole("button", { name: "Add to library" }));
      await waitFor(() => expect(called("approve")).toHaveLength(1));
      expect(called("approve")[0]?.[1]).toEqual([
        ...["resource", "add", "npm:@acme/firecrawl-mcp@3.2.1"],
        ...["--use-case", "coding", "--type", "mcp", "--name", "crawler"],
        ...["--keys", "FIRECRAWL_API_KEY"],
      ]);
    });

    test("comes from a file, which has its own name and keys", async () => {
      const { user, called } = await pickServer();
      await user.click(await button("Choose a file…"));
      await waitFor(() =>
        expect(screen.queryByText("API keys it needs")).toBeNull(),
      );
      await user.click(await button("Add to library"));
      const shown = await dialog("Add to the library?");
      const add = shown.getByRole("button", { name: "Add to library" });
      await waitFor(() => enabled(add));
      await user.click(add);
      await waitFor(() => expect(called("approve")).toHaveLength(1));
      expect(called("approve")[0]?.[1]).toEqual([
        ...["resource", "add", "/Users/ada/skills/release-notes"],
        ...["--use-case", "coding", "--type", "mcp"],
      ]);
    });

    test("keeps the form while the user adds a key", async () => {
      const { rho, user } = await pickServer();
      await user.selectOptions(screen.getByLabelText("Use-case"), "research");
      await user.type(
        screen.getByLabelText("Package and version"),
        "acme-mcp@1.0.0",
      );
      await user.click(await button("Add a key"));
      await heading("Add an API key");
      await user.type(screen.getByLabelText("Name"), "ACME_KEY");
      await user.type(screen.getByLabelText("Send it only to"), "acme.com");
      await user.click(await button("Add and enter key…"));
      await heading("Enter the key in Terminal");
      rho.answerService("key", "ACME_KEY", "ready");
      window.dispatchEvent(new Event("focus"));
      await heading("Add to library");
      expect(screen.getByLabelText("Package and version")).toHaveProperty(
        "value",
        "acme-mcp@1.0.0",
      );
      expect(screen.getByLabelText("Use-case")).toHaveProperty(
        "value",
        "research",
      );
      await screen.findByRole("checkbox", { name: /^ACME_KEY/ });
    });
  });

  test("keeps what was typed when the type changes", async () => {
    const { user } = await showApp({ screen: "add-resource" });
    await user.type(screen.getByLabelText("Path"), "~/plan-mode");
    await user.click(screen.getByRole("radio", { name: /^Extension/ }));
    expect(screen.getByLabelText("Package, or path")).toHaveProperty(
      "value",
      "~/plan-mode",
    );
  });

  test("chooses a file or a folder for an extension", async () => {
    const { user, called } = await showApp({ screen: "add-resource" });
    await user.click(screen.getByRole("radio", { name: /^Extension/ }));
    const field = screen.getByLabelText("Package, or path");
    await user.click(await button("Choose folder…"));
    await waitFor(() =>
      expect(field).toHaveProperty("value", "~/code/shop-api"),
    );
    await user.click(await button("Choose file…"));
    await waitFor(() =>
      expect(field).toHaveProperty("value", "~/skills/release-notes"),
    );
    expect(called("choose")).toEqual([
      ["choose", "folder"],
      ["choose", "file"],
    ]);
  });

  test("asks what a dropped file is if rho can't tell", async () => {
    const { plan } = demoData();
    const { rho, user, called } = await showApp(
      { screen: "add-resource" },
      {
        plan: (operation) => {
          if (operation.args.includes("--type")) return plan(operation);
          throw new RhoError("rho can't tell what this is.", "other");
        },
      },
    );
    await screen.findByRole("option", { name: "coding" });
    rho.emit("tauri://drag-drop", { paths: ["/Users/ada/plan-mode.ts"] });
    const failed = await dialog("rho can’t add this");
    await user.click(failed.getByRole("button", { name: "Say what it is" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText("Path")).toHaveProperty(
      "value",
      "~/plan-mode.ts",
    );
    await user.click(screen.getByRole("radio", { name: /^Extension/ }));
    await user.click(await button("Add to library"));
    const shown = await dialog("Add to the library?");
    const add = shown.getByRole("button", { name: "Add to library" });
    await waitFor(() => enabled(add));
    await user.click(add);
    await waitFor(() => expect(called("approve")).toHaveLength(1));
    expect(called("approve")[0]?.[1]).toEqual([
      ...["resource", "add", "/Users/ada/plan-mode.ts"],
      ...["--use-case", "coding", "--type", "extension"],
    ]);
  });
});

describe("Profiles", () => {
  test("saves only what changed", async () => {
    const { user, called } = await showApp({
      screen: "profile",
      name: "coding",
    });
    disabled(await button("Save profile"));
    await user.click(screen.getByRole("checkbox", { name: /^commit/ }));
    await user.click(screen.getByRole("checkbox", { name: /^web-search/ }));
    const where = within(
      screen.getByRole("group", { name: "Where review goes" }),
    );
    await user.click(where.getByRole("button", { name: "Folder" }));
    await user.selectOptions(screen.getByLabelText("Thinking"), "Low");
    await user.click(await button("Remove compaction"));
    await user.click(await button("Save profile"));
    await heading("Profiles");
    expect(called("saveProfile")).toEqual([
      [
        "saveProfile",
        "edit",
        "coding",
        {
          add: ["research/extensions/web-search.ts"],
          remove: ["coding/skills/commit"],
          repoLevel: ["coding/skills/review"],
          userLevel: [],
          set: { defaultThinkingLevel: "low" },
          unset: ["compaction"],
        },
      ],
    ]);
  });

  test("a new one can have resources and settings", async () => {
    const { user, called } = await showApp({ screen: "profile" });
    await user.type(await screen.findByLabelText("Name"), "writing");
    await user.click(screen.getByRole("checkbox", { name: "research" }));
    await user.click(await button("Add a setting"));
    await user.type(screen.getByLabelText("Setting"), "compaction");
    await user.type(screen.getByLabelText("Value"), '{{"enabled": false}');
    await user.click(await button("Add"));
    await user.click(await button("Save profile"));
    await waitFor(() => expect(called("saveProfile")).toHaveLength(1));
    expect(called("saveProfile")[0]).toMatchObject([
      "saveProfile",
      "create",
      "writing",
      {
        add: [
          "research/extensions/web-search.ts",
          "research/skills/read-paper",
          "research/prompts/summarise.md",
          "research/mcp/firecrawl.json",
        ],
        set: { compaction: { enabled: false } },
      },
    ]);
  });

  test("a new one needs only a name", async () => {
    const { user, called } = await showApp({ screen: "profile" });
    await screen.findByText(/^This is plain Pi/);
    disabled(await button("Save profile"));
    await user.type(await screen.findByLabelText("Name"), "plain");
    await user.click(await button("Save profile"));
    await heading("Profiles");
    expect(called("saveProfile")[0]).toMatchObject([
      "saveProfile",
      "create",
      "plain",
      { add: [], set: {} },
    ]);
  });

  test("says why one without models can't start Pi", async () => {
    const { user } = await showApp(
      { screen: "profiles" },
      { models: [openAiServer(true)], profiles: [] },
    );
    await screen.findByText(/OpenAI gets your prompts and code/);
    await user.click(await button("New profile"));
    const shown = await dialog("Models for the new profile");
    await user.click(shown.getByRole("button", { name: "Cancel" }));
    await screen.findByText("Pi has no model in this profile");
    await user.type(screen.getByLabelText("Name"), "plain");
    enabled(await button("Save profile"));
  });

  test("doesn't ask for models if one needs no key", async () => {
    const { user } = await showApp({ screen: "profiles" }, { profiles: [] });
    await heading("No profiles yet");
    expect(screen.queryByText(/need an API key/)).toBeNull();
    await user.click(await button("New profile"));
    await screen.findByLabelText("Name");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("Pi has no model in this profile")).toBeNull();
  });

  test("lists the models that the user chose, with the first one to start", async () => {
    const { user, called } = await showApp({
      screen: "profile",
      name: "research",
    });
    await user.click(await button("Choose models…"));
    const shown = await dialog("Models for research");
    await user.click(
      shown.getByRole("radio", { name: /^Only the ones you choose/ }),
    );
    disabled(shown.getByRole("button", { name: "Use this model" }));
    await user.click(shown.getByRole("checkbox", { name: "gemma-3-12b" }));
    await user.type(shown.getByRole("searchbox"), "6.3-astra");
    await user.click(shown.getByRole("checkbox", { name: "gpt-6.3-astra" }));
    expect(shown.getByText(/spend money with your API key/)).toBeTruthy();
    await user.selectOptions(
      shown.getByLabelText("Pi starts with"),
      "gpt-6.3-astra",
    );
    await user.click(shown.getByRole("button", { name: "Use these 2 models" }));
    expect(
      screen.getByText(
        /The first one sends prompts and code to OpenAI, with your API key/,
      ),
    ).toBeTruthy();
    await user.click(await button("Save profile"));
    await waitFor(() => expect(called("saveProfile")).toHaveLength(1));
    expect(called("saveProfile")[0]?.[3]).toEqual({
      add: [],
      remove: [],
      repoLevel: [],
      userLevel: [],
      set: {},
      unset: [],
      models: ["openai-api/gpt-6.3-astra", "this-mac/gemma-3-12b"],
    });
  });

  test("can go back to every model that needs no key", async () => {
    const { user, called } = await showApp({
      screen: "profile",
      name: "coding",
      choose: true,
    });
    const shown = await dialog("Models for coding");
    await user.click(
      shown.getByRole("radio", { name: /^Every model that needs no API key/ }),
    );
    await user.click(shown.getByRole("button", { name: "Use them all" }));
    await user.click(await button("Save profile"));
    await waitFor(() =>
      expect(called("saveProfile")[0]?.[3]).toMatchObject({
        defaultModels: true,
      }),
    );
  });

  test("keeps the profile's own models first, and in their place", async () => {
    const { user } = await showApp({
      screen: "profile",
      name: "coding",
      choose: true,
    });
    const shown = await dialog("Models for coding");
    const names = () =>
      shown
        .getAllByRole("checkbox")
        .map((box) => box.closest("label")?.textContent?.trim());
    const own = [
      "gpt-6.3-astra openai-api",
      "gpt-6.2-sol openai-api",
      "qwen3-coder-30b workstation",
    ];
    expect(shown.getByText("In this profile")).toBeTruthy();
    const before = names();
    expect(before.slice(0, 3)).toEqual(own);
    await user.click(shown.getByRole("checkbox", { name: /^gpt-6.3-astra / }));
    expect(names()).toEqual(before);
    expect(
      shown.getByRole("checkbox", { name: /^gpt-6.3-astra / }),
    ).toHaveProperty("checked", false);
    // Neither is in the group of its server as well.
    await user.type(shown.getByRole("searchbox"), "6.3-astra");
    expect(names()).toEqual([own[0], "gpt-6.3-astra-healthcare"]);
  });

  test("says if the key of one of the profile's models is missing", async () => {
    const { profiles } = demoData();
    await showApp(
      { screen: "profile", name: "coding", choose: true },
      {
        models: [officeServer(false)],
        profiles: profiles.map((profile) => ({
          ...profile,
          models: ["office/qwen3-235b"],
        })),
      },
    );
    const shown = await dialog("Models for coding");
    expect(shown.getByText("office, key missing")).toBeTruthy();
    expect(shown.queryByRole("heading", { name: "office" })).toBeNull();
  });

  test("leaves out a model that is gone", async () => {
    const { user, called } = await showApp(
      { screen: "profile", name: "coding", choose: true },
      { models: demoData().models.slice(0, 1) },
    );
    const shown = await dialog("Models for coding");
    expect(shown.getByText(/^Models no longer has/)).toBeTruthy();
    await user.click(shown.getByRole("button", { name: "Use this model" }));
    await user.click(await button("Save profile"));
    await waitFor(() =>
      expect(called("saveProfile")[0]?.[3]).toMatchObject({
        models: ["workstation/qwen3-coder-30b"],
      }),
    );
  });

  test("a new one can have only models", async () => {
    const { user, called } = await showApp(
      { screen: "profile" },
      { resources: [] },
    );
    await heading("Your library is empty");
    await user.type(await screen.findByLabelText("Name"), "writing");
    await user.click(await button("Choose models…"));
    const shown = await dialog("Models for writing");
    await user.click(
      shown.getByRole("radio", { name: /^Only the ones you choose/ }),
    );
    await user.click(shown.getByRole("checkbox", { name: "gemma-3-12b" }));
    await user.click(shown.getByRole("button", { name: "Use this model" }));
    await user.click(await button("Save profile"));
    await waitFor(() =>
      expect(called("saveProfile")[0]).toMatchObject([
        "saveProfile",
        "create",
        "writing",
        { add: [], models: ["this-mac/gemma-3-12b"] },
      ]),
    );
  });

  test("shows a pick that the library no longer has", async () => {
    const { resources } = demoData();
    const { user, called } = await showApp(
      { screen: "profile", name: "coding" },
      { resources: resources.filter(({ name }) => name !== "commit") },
    );
    await screen.findByText("No longer in the library");
    await user.click(screen.getByRole("checkbox", { name: "commit" }));
    await user.click(await button("Save profile"));
    await waitFor(() =>
      expect(called("saveProfile")[0]?.[3]).toMatchObject({
        add: [],
        remove: ["coding/skills/commit"],
      }),
    );
  });
});

/** What the table of a server's models has in its first column. */
const modelsOf = (provider: string) =>
  within(screen.getByRole("table", { name: `Models of ${provider}` }))
    .getAllByRole("rowheader")
    .map((cell) => cell.textContent);

/** Pi starts with its last model, and the one before that is gone from it. */
function ownServer(total: number): ListedProvider {
  return {
    provider: "workstation",
    baseUrl: "https://workstation:8000/v1",
    host: "workstation:8000",
    models: Array.from({ length: total }, (_, index) => ({
      id: `model-${index + 1}`,
      start: index === total - 1,
      added: true,
      offered: index !== total - 2,
      images: false,
    })),
  };
}

describe("Models", () => {
  test("shows each server, and the address as the user knows it", async () => {
    const { user, called } = await showApp({ screen: "models" });
    expect(await screen.findByText("http://localhost:1234/v1")).toBeTruthy();
    expect(
      (await row(/qwen2.5-coder-7b/)).getByText("No longer on this server"),
    ).toBeTruthy();
    await user.click(await button("More for devstral-24b"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Start Pi with this" }),
    );
    await waitFor(() =>
      expect(called("startWith")).toEqual([
        ["startWith", { provider: "workstation", id: "devstral-24b" }],
      ]),
    );
  });

  test("shows who uses the models of a server with a key", async () => {
    const { user } = await showApp({ screen: "models" });
    const models = await screen.findByRole("table", {
      name: "Models of openai-api",
    });
    expect(await within(models).findAllByText("Used by coding")).toHaveLength(
      2,
    );
    expect(modelsOf("openai-api")).toHaveLength(2);
    await user.click(await button("All 39 models"));
    await heading("openai-api");
    expect(modelsOf("openai-api")).toHaveLength(39);
  });

  test("shows only some models of a server without a key", async () => {
    const { user } = await showApp(
      { screen: "models" },
      { models: [ownServer(6)] },
    );
    await button("All 6 models");
    expect(modelsOf("workstation")).toEqual([
      "model-6Pi starts with this",
      "model-5No longer on this server",
      "model-1",
      "model-2",
      "model-3",
    ]);
    await user.click(await button("All 6 models"));
    await screen.findByRole("searchbox");
    expect(modelsOf("workstation")).toHaveLength(6);
    // A profile without a list uses all of them.
    expect(screen.queryByRole("button", { name: /^In use/ })).toBeNull();
  });

  test("offers a few more models, and the rest on another screen", async () => {
    const { user, called } = await showApp({ screen: "models" });
    await button("Add glm-4.5-air");
    expect(screen.getAllByRole("button", { name: /^Add (?!a )/ })).toHaveLength(
      3,
    );
    const asked = () => called("models").filter(([, check]) => check).length;
    const before = asked();
    await user.click(await button("12 more…"));
    await heading("Add models from workstation");
    expect(screen.getByText(/^15 models that you haven’t added/)).toBeTruthy();
    for (const name of ["glm-4.5-air", "gemma-3-27b", "phi-4-mini"])
      expect(screen.getByRole("checkbox", { name })).toHaveProperty(
        "checked",
        false,
      );
    disabled(await button("Add models"));
    expect(called("probeServer")).toEqual([]);
    expect(asked()).toBe(before);
  });

  test("offers to add models in the way that the provider allows", async () => {
    const { user } = await showApp(
      { screen: "models" },
      { models: [...demoData().models, { ...ownServer(2), provider: "all" }] },
    );
    const first = async (provider: string) => {
      await user.click(await button(`More for ${provider}`));
      const [item] = await screen.findAllByRole("menuitem");
      await user.keyboard("{Escape}");
      return item?.textContent;
    };
    expect(await first("workstation")).toBe("Add models…");
    // One needs a key, and the other doesn't answer.
    expect(await first("openai-api")).toBe("Add a model…");
    expect(await first("this-mac")).toBe("Add a model…");
    // The user has all that this one offers.
    expect(await first("all")).toBe("Remove provider…");
  });

  test("says if a key is missing, and which other keys sbx has", async () => {
    const { user, called } = await showApp(
      { screen: "models" },
      { models: [officeServer(false)], otherKeys: ["anthropic", "github"] },
    );
    await screen.findByText("This provider’s API key is missing");
    await screen.findByText("No profile uses this");
    expect(
      (await screen.findByText(/^sbx also has keys for/)).textContent,
    ).toBe(
      "sbx also has keys for anthropic and github. No model here uses them.",
    );
    await user.click(await button("Enter key…"));
    await heading("Enter the key in Terminal");
    expect(called("setKey")).toEqual([["setKey", "office"]]);
  });

  test("removes a provider only once its key is gone", async () => {
    const { rho, user, called } = await showApp({ screen: "models" });
    await user.click(await button("More for openai-api"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Remove provider…" }),
    );
    const shown = await dialog("Remove openai-api and its 39 models?");
    expect(
      await shown.findByText(/The coding profile lists 2 of them/),
    ).toBeTruthy();
    expect(
      await shown.findByRole("checkbox", { name: /Delete its API key too/ }),
    ).toHaveProperty("checked", true);
    const remove = shown.getByRole("button", { name: "Remove provider" });
    await waitFor(() => enabled(remove));
    await user.click(remove);
    await shown.findByText(/^sbx is asking in Terminal/);
    expect(called("removeKey")).toEqual([["removeKey", "openai-api"]]);

    // The user comes back without an answer.
    window.dispatchEvent(new Event("focus"));
    await new Promise((done) => setTimeout(done, 50));
    expect(called("approve")).toEqual([]);

    rho.answerKey("openai-api", false);
    window.dispatchEvent(new Event("focus"));
    await waitFor(() =>
      expect(called("approve")).toEqual([
        [
          "approve",
          ["model", "remove", "--provider", "openai-api"],
          "preview-1",
        ],
      ]),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("doesn't remove a provider if the user cancels", async () => {
    const { rho, user, called } = await showApp({ screen: "models" });
    await user.click(await button("More for openai-api"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Remove provider…" }),
    );
    const shown = await dialog(/^Remove openai-api/);
    await shown.findByRole("checkbox");
    const remove = shown.getByRole("button", { name: "Remove provider" });
    await waitFor(() => enabled(remove));
    await user.click(remove);
    await shown.findByText(/^sbx is asking in Terminal/);
    await user.click(shown.getByRole("button", { name: "Keep it" }));
    rho.answerKey("openai-api", false);
    window.dispatchEvent(new Event("focus"));
    await new Promise((done) => setTimeout(done, 50));
    expect(called("approve")).toEqual([]);
  });

  test("shows a new plan instead of removing something else", async () => {
    const { rho, user, called } = await showApp({ screen: "models" });
    let id = 1;
    const { preview } = rho;
    rho.preview = (async (operation) => ({
      ...(await preview(operation)),
      id: `preview-${id}`,
    })) as typeof preview;
    await user.click(await button("More for openai-api"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Remove provider…" }),
    );
    const shown = await dialog(/^Remove openai-api/);
    await shown.findByRole("checkbox");
    const remove = shown.getByRole("button", { name: "Remove provider" });
    await waitFor(() => enabled(remove));
    await user.click(remove);
    await shown.findByText(/^sbx is asking in Terminal/);
    id = 2;
    rho.answerKey("openai-api", false);
    window.dispatchEvent(new Event("focus"));
    await shown.findByText(/^Something changed since you looked/);
    await waitFor(() =>
      enabled(shown.getByRole("button", { name: "Remove provider" })),
    );
    expect(called("approve")).toEqual([]);
  });

  test("warns about a key that stays", async () => {
    const { user, called } = await showApp({ screen: "models" });
    await user.click(await button("More for openai-api"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Remove provider…" }),
    );
    const shown = await dialog(/^Remove openai-api/);
    await user.click(await shown.findByRole("checkbox"));
    expect(shown.getByText(/^rho stops blocking OpenAI/)).toBeTruthy();
    const remove = shown.getByRole("button", { name: "Remove provider" });
    await waitFor(() => enabled(remove));
    await user.click(remove);
    await waitFor(() => expect(called("approve")).toHaveLength(1));
    expect(called("removeKey")).toEqual([]);
  });

  test("deletes only a key", async () => {
    const { rho, user, called } = await showApp({ screen: "models" });
    await user.click(await button("More for openai-api"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Delete key…" }),
    );
    const shown = await dialog("Delete the API key of openai-api?");
    await user.click(shown.getByRole("button", { name: "Delete key" }));
    await shown.findByText(/^sbx is asking in Terminal/);
    rho.answerKey("openai-api", false);
    window.dispatchEvent(new Event("focus"));
    await screen.findByText("This provider’s API key is missing");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(called("approve")).toEqual([]);
  });

  test("doesn't ask the servers when the window gets the focus", async () => {
    const { called } = await showApp({ screen: "models" });
    await screen.findByText("http://localhost:1234/v1");
    const asked = () => called("models").filter(([, check]) => check).length;
    const before = asked();
    window.dispatchEvent(new Event("focus"));
    await new Promise((done) => setTimeout(done, 50));
    expect(asked()).toBe(before);
  });
});

describe("One provider's models", () => {
  const route = { screen: "server-models", provider: "openai-api" } as const;

  test("finds a model, and shows the ones in use", async () => {
    const { user } = await showApp(route);
    await button("In use 2");
    expect(modelsOf("openai-api").slice(0, 3)).toEqual([
      "gpt-6.2-solUsed by coding",
      "gpt-6.3-astraUsed by coding",
      "chat-latest",
    ]);
    await user.type(screen.getByRole("searchbox"), "6.2-SOL");
    expect(modelsOf("openai-api")).toEqual([
      "gpt-6.2-solUsed by coding",
      "gpt-6.2-sol-healthcare",
    ]);
    await user.click(await button("In use 2"));
    expect(modelsOf("openai-api")).toEqual(["gpt-6.2-solUsed by coding"]);
    await user.type(screen.getByRole("searchbox"), "xyz");
    expect(
      screen.getByText("No model matches. Try a shorter name."),
    ).toBeTruthy();
    await user.clear(screen.getByRole("searchbox"));
    expect(modelsOf("openai-api")).toHaveLength(2);
    await user.click(await button("More for gpt-6.2-sol"));
    // The CLI refuses to start with a model that needs a key.
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Remove model…"]);
  });

  test("says if no profile uses them", async () => {
    const { user } = await showApp(route, { profiles: [] });
    await user.click(await button("In use 0"));
    expect(screen.getByText("No profile uses these yet.")).toBeTruthy();
  });

  test("doesn't ask the servers again when it opens", async () => {
    const { user, called } = await showApp({ screen: "models" });
    const asked = () => called("models").filter(([, check]) => check).length;
    const all = await button("All 39 models");
    const before = asked();
    await user.click(all);
    await button("In use 2");
    await new Promise((done) => setTimeout(done, 50));
    expect(asked()).toBe(before);
  });

  test("deletes the key", async () => {
    const { rho, user } = await showApp(route);
    await button("Replace key…");
    await user.click(await button("Delete key…"));
    const shown = await dialog("Delete the API key of openai-api?");
    await user.click(shown.getByRole("button", { name: "Delete key" }));
    await shown.findByText(/^sbx is asking in Terminal/);
    rho.answerKey("openai-api", false);
    window.dispatchEvent(new Event("focus"));
    await screen.findByText("This provider’s API key is missing");
    await button("Enter key…");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("goes back to Models once the provider is gone", async () => {
    const { rho, user } = await showApp(route);
    const { approve, models } = rho;
    let isGone = false;
    rho.approve = async (operation, id) => {
      isGone = true;
      return approve(operation, id);
    };
    rho.models = async (check) =>
      (await models(check)).filter(
        ({ provider }) => !isGone || provider !== "openai-api",
      );
    await user.click(await button("Remove provider…"));
    const shown = await dialog(/^Remove openai-api/);
    await user.click(await shown.findByRole("checkbox"));
    const remove = shown.getByRole("button", { name: "Remove provider" });
    await waitFor(() => enabled(remove));
    await user.click(remove);
    await heading("Models");
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "openai-api" })).toBeNull(),
    );
    await heading("workstation");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("says if the server doesn't answer", async () => {
    const { user, called } = await showApp(
      { screen: "server-models", provider: "workstation" },
      { models: [{ ...ownServer(6), error: "No answer." }] },
    );
    const check = await button("Check again");
    const asked = () => called("models").filter(([, asks]) => asks).length;
    const before = asked();
    await user.click(check);
    await waitFor(() => expect(asked()).toBe(before + 1));
  });
});

describe("Add models from a provider", () => {
  test("adds the ones that the user ticked, also if the search hides them", async () => {
    const { user, called } = await showApp({ screen: "models" });
    await user.click(await button("Add glm-4.5-air"));
    await heading("Add models from workstation");
    expect(
      screen.getByRole("checkbox", { name: "glm-4.5-air" }),
    ).toHaveProperty("checked", true);
    await user.type(screen.getByRole("searchbox"), "GEMMA");
    expect(screen.queryByRole("checkbox", { name: "glm-4.5-air" })).toBeNull();
    await user.click(screen.getByRole("checkbox", { name: "gemma-3-27b" }));
    await user.selectOptions(
      screen.getByLabelText("Pi usually starts with"),
      "gemma-3-27b",
    );
    await user.click(await button("Add 2 models"));
    await heading("Models");
    const sizes = { contextWindow: 131_072, maxTokens: 32_000 };
    expect(called("addModels")).toEqual([
      [
        "addModels",
        {
          provider: "workstation",
          baseUrl: "https://workstation:8000/v1",
          models: [
            { id: "glm-4.5-air", ...sizes, images: false, thinking: false },
            { id: "gemma-3-27b", ...sizes, images: true, thinking: false },
          ],
          start: { provider: "workstation", id: "gemma-3-27b" },
        },
      ],
    ]);
  });

  test("asks for a size that the server doesn't say", async () => {
    const own = ownServer(2);
    const { user, called } = await showApp(
      { screen: "add-models", provider: "workstation" },
      {
        models: [
          {
            ...own,
            models: [
              ...own.models,
              {
                id: "new",
                start: false,
                added: false,
                offered: true,
                images: false,
              },
            ],
          },
        ],
      },
    );
    // It is the only one, so it is ticked.
    await screen.findByText(/doesn’t say how much context new has/);
    disabled(await button("Add 1 model"));
    await user.type(screen.getByLabelText("Context of new"), "16,384");
    await user.click(await button("Add 1 model"));
    await waitFor(() => expect(called("addModels")).toHaveLength(1));
    const given = called("addModels")[0]?.[1];
    expect(given).toMatchObject({
      models: [{ id: "new", contextWindow: 16_384, maxTokens: 4096 }],
    });
    // Pi keeps the model that it starts with.
    expect(given).not.toHaveProperty("start");
  });

  test("adds one by its ID if rho has no list", async () => {
    const { user, called } = await showApp({
      screen: "server-models",
      provider: "openai-api",
    });
    await user.click(await button("Add a model…"));
    const shown = await dialog("Add a model to openai-api");
    expect(shown.getByText(/newer than rho’s list/)).toBeTruthy();
    const add = shown.getByRole("button", { name: "Add model" });
    await user.type(shown.getByLabelText("Model ID"), "gpt-4o");
    await user.type(shown.getByLabelText("Context, in tokens"), "272,000");
    expect(shown.getByText("You have this model already.")).toBeTruthy();
    disabled(add);
    await user.type(shown.getByLabelText("Model ID"), "-new");
    await user.click(shown.getByRole("checkbox", { name: "Accepts images" }));
    await user.click(add);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(called("addModels")).toEqual([
      [
        "addModels",
        {
          provider: "openai-api",
          baseUrl: "https://api.openai.com/v1",
          models: [
            {
              id: "gpt-4o-new",
              contextWindow: 272_000,
              maxTokens: 32_000,
              images: true,
              thinking: false,
            },
          ],
        },
      ],
    ]);
    // The page shows it at once.
    await button("All 40");
  });

  test("keeps the dialog open if rho refuses the model", async () => {
    const { user } = await showApp(
      { screen: "models" },
      { models: [officeServer(true)] },
      (rho) => {
        rho.addModels = async () => {
          throw new RhoError("It has more maxTokens than its context window.");
        };
      },
    );
    await user.click(await button("More for office"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Add a model…" }),
    );
    const shown = await dialog("Add a model to office");
    expect(shown.queryByText(/OpenAI/)).toBeNull();
    await user.type(shown.getByLabelText("Model ID"), "big");
    await user.type(shown.getByLabelText("Context, in tokens"), "1000");
    await user.click(shown.getByRole("button", { name: "Add model" }));
    await shown.findByText(/more maxTokens than its context window/);
    expect(shown.getByLabelText("Model ID")).toHaveProperty("value", "big");
  });
});

describe("Add a provider", () => {
  const route = {
    screen: "add-server",
    url: "http://gpu-box:8080/v1",
  } as const;

  test("saves the models that the user ticked", async () => {
    const { user, called } = await showApp(route);
    await user.click(
      await screen.findByRole("checkbox", { name: "phi-4-mini" }),
    );
    expect(
      screen.getByText(/doesn’t say how much context phi-4-mini has/),
    ).toBeTruthy();
    disabled(await button("Save models"));
    await user.type(screen.getByLabelText("Context of phi-4-mini"), "16,384");
    await user.click(screen.getByLabelText("phi-4-mini supports thinking"));
    await user.selectOptions(
      screen.getByLabelText("Pi starts with"),
      "phi-4-mini",
    );
    await user.click(await button("Save models"));
    await waitFor(() =>
      expect(called("addModels")).toEqual([
        [
          "addModels",
          {
            provider: "gpu-box",
            baseUrl: "http://gpu-box:8080/v1",
            models: [
              {
                id: "phi-4-mini",
                contextWindow: 16_384,
                maxTokens: 4096,
                images: false,
                thinking: true,
              },
            ],
            start: { provider: "gpu-box", id: "phi-4-mini" },
          },
        ],
      ]),
    );
  });

  test("can add a server that doesn't answer", async () => {
    const { user, called } = await showApp(route, { probed: null });
    await screen.findByText("This server doesn’t answer");
    disabled(await button("Add without checking"));
    await user.type(screen.getByLabelText("Model ID"), "glm-4.5-air");
    await user.type(screen.getByLabelText("Context of glm-4.5-air"), "131072");
    await user.click(await button("Add without checking"));
    await waitFor(() => expect(called("addModels")).toHaveLength(1));
    expect(called("addModels")[0]?.[1]).toMatchObject({
      provider: "gpu-box",
      models: [
        { id: "glm-4.5-air", contextWindow: 131_072, maxTokens: 32_000 },
      ],
    });
  });

  test("asks for a key if the server refuses", async () => {
    const { rho, user, called } = await showApp(
      { screen: "add-server", url: "https://llm.example.com/v1" },
      { probeError: new RhoError("It refused.", "needs-key") },
    );
    await screen.findByText("This server refused to answer");
    // A VPN could be the reason too, and then there is nothing to fill in.
    const needsKey = screen.getByRole("checkbox", {
      name: /This provider needs an API key/,
    });
    await user.click(needsKey);
    expect(screen.queryByLabelText("Model ID")).toBeNull();
    expect(screen.getByText(/^Check your VPN or network/)).toBeTruthy();
    enabled(await button("Try again"));
    await user.click(needsKey);
    await user.type(screen.getByLabelText("Model ID"), "qwen3-235b");
    await user.type(screen.getByLabelText("Context of qwen3-235b"), "131072");
    expect(screen.queryByLabelText("Pi starts with")).toBeNull();
    await user.click(await button("Add and enter key…"));

    await heading("Enter the key in Terminal");
    expect(called("addModels")[0]?.[1]).toMatchObject({
      provider: "llm",
      baseUrl: "https://llm.example.com/v1",
      needsKey: true,
      models: [{ id: "qwen3-235b", contextWindow: 131_072 }],
    });
    expect(called("setKey")).toEqual([["setKey", "llm"]]);
    rho.answerKey("llm", true);
    window.dispatchEvent(new Event("focus"));
    await heading("Who can use llm?");
  });
});

describe("OpenAI", () => {
  const others = demoData().models.filter(
    ({ provider }) => provider !== "openai-api",
  );

  test("is added, gets its key, and then a profile", async () => {
    const { rho, user, called } = await showApp(
      { screen: "add-server" },
      { models: others },
    );
    await user.click(await button("OpenAI’s API"));
    await screen.findByText("rho adds all 39 models");
    await user.click(await button("Add and enter key…"));
    await heading("Enter the key in Terminal");
    expect(called("addOpenAi")).toHaveLength(1);
    expect(called("setKey")).toEqual([["setKey", "openai-api"]]);

    window.dispatchEvent(new Event("focus"));
    await new Promise((done) => setTimeout(done, 50));
    await heading("Enter the key in Terminal");

    rho.answerKey("openai-api", true);
    window.dispatchEvent(new Event("focus"));
    await heading("Who can use OpenAI?");
    await user.click(await button("Choose models for research"));
    const shown = await dialog("Models for research");
    await user.click(shown.getByRole("checkbox", { name: "gpt-6.3-astra" }));
    await user.click(shown.getByRole("button", { name: "Use this model" }));
    await user.click(await button("Save profile"));
    await heading("Who can use OpenAI?");
    expect(called("saveProfile")[0]?.[3]).toMatchObject({
      models: ["openai-api/gpt-6.3-astra"],
    });
    // Only the click opened a terminal.
    expect(called("setKey")).toHaveLength(1);
  });

  test("alone, leads to a profile without resources, and then a project", async () => {
    const { rho, user, called } = await showApp(
      { screen: "add-server", openai: true },
      { ...{ projects: [], sandboxes: [], models: [] }, profiles: [] },
    );
    await user.click(await button("Add and enter key…"));
    await heading("Enter the key in Terminal");
    rho.answerKey("openai-api", true);
    window.dispatchEvent(new Event("focus"));

    await heading("Who can use OpenAI?");
    await screen.findByText(/^Your models need an API key\. They can spend/);
    await button("Later");
    await user.click(await button("Create a profile"));
    const shown = await dialog("Models for the new profile");
    await user.click(shown.getByRole("checkbox", { name: "gpt-6.3-astra" }));
    await user.click(shown.getByRole("button", { name: "Use this model" }));
    await user.type(screen.getByLabelText("Name"), "plain");
    await user.click(await button("Save profile"));

    await heading("Who can use OpenAI?");
    await screen.findByText(/^No project uses it yet. Lists 1 OpenAI model/);
    expect(screen.queryByText(/They can spend your money/)).toBeNull();
    await user.click(await button("Done"));
    await user.click(await button("Choose a folder…"));
    expect(await screen.findByRole("radio", { name: /^plain/ })).toHaveProperty(
      "checked",
      true,
    );
    const create = await button("Create project");
    await waitFor(() => enabled(create));
    await user.click(create);
    await waitFor(() =>
      expect(called("approve")).toEqual([
        ["approve", ["init", "--profile", "plain"], "preview-1"],
      ]),
    );
  });

  test("reminds in Models until a profile lists a model", async () => {
    const { user } = await showApp(
      { screen: "models" },
      { models: [openAiServer(true)], profiles: [] },
    );
    await screen.findByText("No profile uses these models yet");
    await user.click(await button("Choose who can use them…"));
    await user.click(await button("Create a profile"));
    const shown = await dialog("Models for the new profile");
    await user.click(shown.getByRole("checkbox", { name: "gpt-6.3-astra" }));
    await user.click(shown.getByRole("button", { name: "Use this model" }));
    await user.type(screen.getByLabelText("Name"), "plain");
    await user.click(await button("Save profile"));
    await user.click(await button("Done"));
    await screen.findByText("Used by plain");
    expect(screen.queryByText("No profile uses these models yet")).toBeNull();
  });

  test("offers another try if the terminal didn't open", async () => {
    const { user, called } = await showApp(
      { screen: "add-server", openai: true },
      { models: others },
      (rho) => {
        const { setKey } = rho;
        rho.setKey = async () => {
          rho.setKey = setKey;
          throw new RhoError("No terminal.");
        };
      },
    );
    await user.click(await button("Add and enter key…"));
    await screen.findByText("rho couldn’t open Terminal");
    await user.click(await button("Try again"));
    await waitFor(() => expect(called("setKey")).toHaveLength(1));
    expect(screen.queryByText("rho couldn’t open Terminal")).toBeNull();
  });

  test("has nothing to add if everything is there", async () => {
    await showApp({ screen: "add-server", openai: true });
    await screen.findByText("You have all of its models");
    await screen.findByText("sbx has your API key");
    await button("Open Models");
  });

  test("is enough to leave the first steps", async () => {
    const { user } = await showApp(
      { screen: "home" },
      { projects: [], sandboxes: [], models: [openAiServer(true)] },
    );
    await heading("No projects yet");
    expect(screen.getByText("What a profile lists")).toBeTruthy();
    await user.click(await button("Models"));
    await heading("openai-api");
  });

  test("can be the first provider", async () => {
    const { user } = await showApp(
      { screen: "welcome" },
      { projects: [], sandboxes: [], models: [] },
    );
    await user.click(await button("Use OpenAI’s API…"));
    await screen.findByText("rho adds all 39 models");
    await user.click(await button("Cancel"));
    await heading("Set up rho");
  });
});
