import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { RhoError } from "../rho/client.ts";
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

describe("Library", () => {
  test("groups resources, and finds one", async () => {
    const { user } = await showApp({ screen: "library" });
    await heading("coding");
    await user.type(screen.getByRole("searchbox"), "paper");
    expect(
      screen.getAllByRole("rowheader").map((cell) => cell.textContent),
    ).toEqual(["read-paper"]);
    await user.type(screen.getByRole("searchbox"), "xyz");
    expect(screen.getByText(/Nothing in the library matches/)).toBeTruthy();
  });

  test("asks before it removes something", async () => {
    const { user, called } = await showApp({ screen: "library" });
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

  test("shows what a dropped folder has before it adds it", async () => {
    const { rho, user, called } = await showApp({ screen: "library" });
    await heading("coding");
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
});

describe("Add to library", () => {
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
    await user.type(
      screen.getByLabelText("Package and version"),
      "@scope/name@1.2.3",
    );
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

  test("a new one needs a name and a resource", async () => {
    const { user, called } = await showApp({ screen: "profile" });
    await user.type(await screen.findByLabelText("Name"), "writing");
    disabled(await button("Save profile"));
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
        ],
        set: { compaction: { enabled: false } },
      },
    ]);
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
    disabled(await button("Save profile"));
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
    const names = () =>
      within(
        screen.getByRole("table", { name: "Models of openai-api" }),
      ).getAllByRole("rowheader");
    expect(await within(models).findAllByText("Used by coding")).toHaveLength(
      2,
    );
    expect(names()).toHaveLength(2);
    await user.click(await button("Show all 39 models"));
    expect(names()).toHaveLength(39);
    await user.type(screen.getByRole("searchbox"), "6.2-sol");
    expect(names()[0]?.textContent).toContain("gpt-6.2-sol");
    await user.click(await button("More for gpt-6.2-sol"));
    // The CLI refuses to start with a model that needs a key.
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Remove model…"]);
  });

  test("says if a key is missing, and which other keys sbx has", async () => {
    const { user, called } = await showApp(
      { screen: "models" },
      { models: [officeServer(false)], otherKeys: ["anthropic", "github"] },
    );
    await screen.findByText("This server’s API key is missing");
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

  test("removes a server only once its key is gone", async () => {
    const { rho, user, called } = await showApp({ screen: "models" });
    await user.click(await button("More for openai-api"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Remove server…" }),
    );
    const shown = await dialog("Remove openai-api and its 39 models?");
    expect(
      await shown.findByText(/The coding profile lists 2 of them/),
    ).toBeTruthy();
    expect(
      await shown.findByRole("checkbox", { name: /Delete its API key too/ }),
    ).toHaveProperty("checked", true);
    const remove = shown.getByRole("button", { name: "Remove server" });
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

  test("doesn't remove a server if the user cancels", async () => {
    const { rho, user, called } = await showApp({ screen: "models" });
    await user.click(await button("More for openai-api"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Remove server…" }),
    );
    const shown = await dialog(/^Remove openai-api/);
    await shown.findByRole("checkbox");
    const remove = shown.getByRole("button", { name: "Remove server" });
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
      await screen.findByRole("menuitem", { name: "Remove server…" }),
    );
    const shown = await dialog(/^Remove openai-api/);
    await shown.findByRole("checkbox");
    const remove = shown.getByRole("button", { name: "Remove server" });
    await waitFor(() => enabled(remove));
    await user.click(remove);
    await shown.findByText(/^sbx is asking in Terminal/);
    id = 2;
    rho.answerKey("openai-api", false);
    window.dispatchEvent(new Event("focus"));
    await shown.findByText(/^Something changed since you looked/);
    await waitFor(() =>
      enabled(shown.getByRole("button", { name: "Remove server" })),
    );
    expect(called("approve")).toEqual([]);
  });

  test("warns about a key that stays", async () => {
    const { user, called } = await showApp({ screen: "models" });
    await user.click(await button("More for openai-api"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Remove server…" }),
    );
    const shown = await dialog(/^Remove openai-api/);
    await user.click(await shown.findByRole("checkbox"));
    expect(shown.getByText(/^rho stops blocking OpenAI/)).toBeTruthy();
    const remove = shown.getByRole("button", { name: "Remove server" });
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
    await screen.findByText("This server’s API key is missing");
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

describe("Add a server", () => {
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
      name: /This server needs an API key/,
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

  test("can be the first server", async () => {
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
