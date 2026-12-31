import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { demoData, type FakeRho, mcpServer } from "../rho/fake.ts";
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
/** Read again now, as when the user comes back from the terminal. */
const comeBack = () => window.dispatchEvent(new Event("focus"));
const settle = () => new Promise((done) => setTimeout(done, 50));

describe("Services", () => {
  test("says what is ready, and who uses it", async () => {
    const { user, called } = await showApp({ screen: "services" });
    const linear = await row(/^linear/);
    expect(linear.getByText("mcp.linear.app")).toBeTruthy();
    expect(linear.getByText("Ready")).toBeTruthy();
    expect(linear.getByText("coding")).toBeTruthy();
    const deepwiki = await row(/^deepwiki/);
    expect(deepwiki.getByText("No profile")).toBeTruthy();
    const github = await row(/^GITHUB_TOKEN/);
    expect(github.getByText("Key stored")).toBeTruthy();
    // The keys of models are in Models.
    expect(screen.queryByText("openai-api")).toBeNull();
    const sentry = await row(/^SENTRY_AUTH_TOKEN/);
    expect(sentry.getByText("No key yet")).toBeTruthy();
    expect(called("setKey")).toEqual([]);
    await user.click(await button("Enter SENTRY_AUTH_TOKEN"));
    await heading("Enter the key in Terminal");
    expect(called("setKey")).toEqual([["setKey", "SENTRY_AUTH_TOKEN"]]);
  });

  test("offers only to remove a server on this Mac", async () => {
    const { user } = await showApp(
      { screen: "services" },
      { mcpServers: [mcpServer("files", { host: null, onHost: true })] },
    );
    const files = await row(/^files/);
    expect(files.getByText("Runs on this Mac")).toBeTruthy();
    expect(files.getByText("Projects can’t use it")).toBeTruthy();
    await user.click(await button("More for files"));
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Remove server…"]);
  });

  test("shows names from sbx on one line", async () => {
    await showApp(
      { screen: "services" },
      { mcpServers: [mcpServer("a\u202Eb\nc", { host: "x\u202E.com" })] },
    );
    const table = await screen.findByRole("table", { name: "MCP servers" });
    expect(table.textContent).not.toMatch(/[\u202E\n]/);
  });

  test("explains both kinds while there is none", async () => {
    const { user } = await showApp(
      { screen: "services" },
      { mcpServers: [], serviceKeys: [] },
    );
    await screen.findByText(/^Give Pi tools from a service/);
    await user.click(await button("Add a key"));
    await heading("Add an API key");
  });

  test("shows the keys if sbx can't list its servers", async () => {
    await showApp({ screen: "services" }, {}, (rho) => {
      rho.mcpServers = () => Promise.reject(new Error("sbx is too old."));
    });
    await screen.findByText("sbx is too old.");
    await row(/^GITHUB_TOKEN/);
  });
});

describe("An API key", () => {
  test("is added in the terminal, and then goes to profiles", async () => {
    const { rho, user, called } = await showApp({ screen: "add-service-key" });
    const add = await button("Add and enter key…");
    disabled(add);
    await user.type(screen.getByLabelText("Name"), "acme-key");
    await user.type(screen.getByLabelText("Send it only to"), "https://a.com");
    await user.tab();
    await screen.findByText(/can't be the host of a key/);
    disabled(add);
    await user.clear(screen.getByLabelText("Send it only to"));
    await user.type(screen.getByLabelText("Send it only to"), "api.acme.com");
    await user.click(await button("Another address"));
    await user.type(screen.getByLabelText("Address 2"), "*.acme.org");
    await user.click(
      screen.getByRole("checkbox", { name: /has its own header/ }),
    );
    await screen.findByText(
      "rho key add ACME_KEY --host api.acme.com '*.acme.org' --header X-Api-Key",
    );
    await user.click(add);
    await heading("Enter the key in Terminal");
    expect(called("addKey")).toEqual([
      [
        "addKey",
        {
          name: "ACME_KEY",
          hosts: ["api.acme.com", "*.acme.org"],
          header: "X-Api-Key",
        },
      ],
    ]);

    // rho knows the key now, but sbx doesn't have it yet.
    comeBack();
    await settle();
    await heading("Enter the key in Terminal");
    rho.answerService("key", "ACME_KEY", "ready");
    comeBack();
    await heading("Who can use ACME_KEY?");
    await screen.findByText(/^sbx has the key\. No project can use it/);
    const save = await button("Save");
    disabled(save);
    await user.click(screen.getByRole("checkbox", { name: /^research/ }));
    await user.click(save);
    await heading("Services");
    expect(called("saveProfile")).toEqual([
      [
        "saveProfile",
        "edit",
        "research",
        { keys: ["FIRECRAWL_API_KEY", "ACME_KEY"] },
      ],
    ]);
    expect(called("addKey")).toHaveLength(1);
  });

  test("can't have the name or the host of something else", async () => {
    const { user } = await showApp({ screen: "add-service-key" });
    const name = await screen.findByLabelText("Name");
    await user.type(name, "GITHUB_TOKEN");
    await user.tab();
    await screen.findByText("You have a key with this name already.");
    await user.type(screen.getByLabelText("Send it only to"), "api.openai.com");
    await user.tab();
    await screen.findByText(/is a model server/);
  });

  test("that is replaced leaves the user to say when it is done", async () => {
    const { user, called } = await showApp({ screen: "services" });
    await user.click(await button("More for GITHUB_TOKEN"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Replace key…" }),
    );
    await heading("Enter the key in Terminal");
    comeBack();
    await settle();
    await screen.findByText(/Come back here when it’s done\./);
    await user.click(await button("Done"));
    await heading("Services");
    expect(called("setKey")).toEqual([["setKey", "GITHUB_TOKEN"]]);
  });

  test("can be entered again if the terminal doesn't open", async () => {
    let fails = true;
    const { user, called } = await showApp(
      { screen: "services" },
      {},
      (rho) => {
        const { setKey } = rho;
        rho.setKey = (name) =>
          fails ? Promise.reject(new Error("Not allowed.")) : setKey(name);
      },
    );
    await user.click(await button("Enter SENTRY_AUTH_TOKEN"));
    await screen.findByText("rho couldn’t open Terminal");
    fails = false;
    await user.click(await button("Try again"));
    expect(called("setKey")).toHaveLength(1);
    await user.click(await button("Later"));
    await heading("Services");
  });
});

describe("A sign-in", () => {
  test("moves on once sbx has the login", async () => {
    const { rho, user, called } = await showApp({ screen: "services" });
    await user.click(await button("Sign in to notion"));
    await heading("Sign in to notion in your browser");
    expect(called("signInToMcp")).toEqual([["signInToMcp", "notion"]]);
    comeBack();
    await settle();
    await heading("Sign in to notion in your browser");
    rho.answerService("server", "notion", "ready");
    comeBack();
    await heading("Who can use notion?");
    await screen.findByText(/^You’re signed in\. Only projects/);
    await screen.findByText("Pi can act as you in notion");
    expect(screen.getByRole("checkbox", { name: /^research/ })).toHaveProperty(
      "checked",
      true,
    );
  });

  test("that is repeated has a Done button", async () => {
    const { user } = await showApp({ screen: "services" });
    await user.click(await button("More for linear"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Sign in again…" }),
    );
    await heading("Sign in to linear in your browser");
    await user.click(await button("Done"));
    await heading("Services");
  });
});

describe("A remote MCP server", () => {
  const fill = async (address: string) => {
    const app = await showApp({ screen: "services" });
    await app.user.click(await button("Add a server"));
    await heading("Add an MCP server");
    await app.user.type(screen.getByLabelText("Address"), address);
    await app.user.tab();
    return app;
  };

  test("is added with a login, and then goes to profiles", async () => {
    const { rho, user, called } = await fill("https://mcp.sentry.dev/mcp");
    expect(screen.getByLabelText("Name")).toHaveProperty("value", "sentry");
    await screen.findByText(/Pi can do whatever your login allows/);
    await screen.findByText(
      "rho mcp add sentry --url https://mcp.sentry.dev/mcp",
    );
    await user.click(await button("Add and sign in…"));
    await heading("Sign in to sentry in your browser");
    const server = { name: "sentry", url: "https://mcp.sentry.dev/mcp" };
    expect(called("addMcpServer")).toEqual([["addMcpServer", server]]);

    // sbx has the server, but the user closed the browser.
    rho.answerService("server", "sentry", "needs-login");
    comeBack();
    await screen.findByText("You aren’t signed in to sentry yet");
    await user.click(await button("Sign in…"));
    expect(called("signInToMcp")).toEqual([["signInToMcp", "sentry"]]);
    rho.answerService("server", "sentry", "ready");
    comeBack();
    await heading("Who can use sentry?");
    await screen.findByText(/^You’re signed in\./);
  });

  test("can take a key in a header, which the app never asks for", async () => {
    const { rho, user, called } = await fill("https://api.acme.com/mcp?v=1&b");
    await user.click(screen.getByRole("radio", { name: /With an API key/ }));
    const header = screen.getByLabelText("The key goes in this header");
    expect(header).toHaveProperty("value", "Authorization");
    await user.clear(header);
    await user.type(header, "X-Api-Key");
    await screen.findByText(
      "rho mcp add acme --url 'https://api.acme.com/mcp?v=1&b' --header X-Api-Key",
    );
    await user.click(await button("Add and enter key…"));
    await heading("Enter the key in Terminal");
    expect(called("addMcpServer")[0]?.[1]).toMatchObject({
      header: "X-Api-Key",
    });
    expect(screen.queryByRole("textbox")).toBeNull();
    rho.answerService("server", "acme", "ready");
    comeBack();
    await heading("Who can use acme?");
    expect(screen.queryByText(/You’re signed in/)).toBeNull();
  });

  test("needs an address without a key, and a free name", async () => {
    const { user } = await fill("https://mcp.linear.app/mcp?api_key=abc");
    await screen.findByText(/The address can't have a key in it/);
    await screen.findByText("You have a server with this name already.");
    disabled(await button("Add and sign in…"));
    await user.clear(screen.getByLabelText("Address"));
    await user.type(screen.getByLabelText("Address"), "http://mcp.linear.app");
    await user.tab();
    await screen.findByText(/has to start with https/);
  });

  test("changes nothing if the user cancels in the terminal", async () => {
    const { user } = await fill("https://mcp.sentry.dev/mcp");
    await user.click(await button("Add and sign in…"));
    await heading("Sign in to sentry in your browser");
    comeBack();
    await settle();
    await heading("Sign in to sentry in your browser");
    await user.click(await button("Later"));
    await heading("Services");
    expect(screen.queryByRole("row", { name: /^sentry/ })).toBeNull();
  });

  test("warns about old sandboxes only for the first one", async () => {
    await showApp({ screen: "add-mcp" }, { mcpServers: [] });
    await screen.findByText("This is your first MCP server");
  });

  test("that runs in the sandbox goes in the library", async () => {
    const { user } = await showApp({ screen: "add-mcp" });
    await heading("Add an MCP server");
    expect(screen.queryByText("This is your first MCP server")).toBeNull();
    await user.click(await button("In the sandbox"));
    await heading("Add to library");
    await screen.findByLabelText("Package and version");
  });
});

describe("Who can use a service", () => {
  test("drops names from a list that rho would refuse", async () => {
    const { user, called } = await showApp(
      {
        screen: "service-users",
        service: { type: "server", name: "deepwiki" },
      },
      {
        profiles: demoData().profiles.map((profile) => ({
          ...profile,
          mcpServers: ["gone", "linear"],
        })),
      },
    );
    await screen.findByText(/^sbx has this server\. No project can use it/);
    expect(screen.queryByText(/You’re signed in/)).toBeNull();
    const coding = screen.getByRole("checkbox", { name: /^coding/ });
    await waitFor(() => enabled(coding));
    await user.click(coding);
    await user.click(await button("Save"));
    await heading("Services");
    expect(called("saveProfile")[0]?.[3]).toEqual({
      mcpServers: ["linear", "deepwiki"],
    });
  });

  test("leads to a profile if there is none", async () => {
    const { user } = await showApp(
      {
        screen: "service-users",
        service: { type: "key", name: "GITHUB_TOKEN" },
      },
      { profiles: [] },
    );
    await user.click(await button("Create a profile"));
    const shown = await dialog("Services for the new profile");
    await user.click(
      await shown.findByRole("checkbox", { name: /^GITHUB_TOKEN/ }),
    );
    await user.click(shown.getByRole("button", { name: "Use this service" }));
    await user.type(screen.getByLabelText("Name"), "plain");
    await user.click(await button("Save profile"));
    await heading("Who can use GITHUB_TOKEN?");
  });
});

describe("Removing", () => {
  const openMenu = async (
    { user }: Awaited<ReturnType<typeof showApp>>,
    name: string,
    item: string,
  ) => {
    await user.click(await button(`More for ${name}`));
    await user.click(await screen.findByRole("menuitem", { name: item }));
    return dialog(`Remove ${name}?`);
  };

  test("a server changes profiles only once it is gone", async () => {
    const app = await showApp({ screen: "services" });
    const { rho, user, called } = app;
    const shown = await openMenu(app, "linear", "Remove server…");
    const drop = await shown.findByRole("checkbox", { name: /coding profile/ });
    expect(drop).toHaveProperty("checked", true);
    await shown.findByText(/^A sandbox that has it keeps it/);
    await shown.findByText(/can’t launch until you apply a profile without it/);
    const remove = shown.getByRole("button", { name: "Remove server" });
    await waitFor(() => enabled(remove));
    await user.click(remove);
    await shown.findByText(/^sbx is asking in Terminal whether to remove/);
    expect(called("removeMcpServer")).toEqual([["removeMcpServer", "linear"]]);
    comeBack();
    await settle();
    expect(called("saveProfile")).toEqual([]);

    rho.answerService("server", "linear", null);
    comeBack();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(called("saveProfile")).toEqual([
      ["saveProfile", "edit", "coding", { mcpServers: [] }],
    ]);
  });

  test("a key can leave the profiles as they are", async () => {
    const app = await showApp({ screen: "services" });
    const { rho, user, called } = app;
    const shown = await openMenu(app, "GITHUB_TOKEN", "Remove key…");
    await user.click(
      await shown.findByRole("checkbox", { name: /coding profile/ }),
    );
    expect(shown.queryByText(/^A sandbox that has it/)).toBeNull();
    await user.click(shown.getByRole("button", { name: "Remove key" }));
    rho.answerService("key", "GITHUB_TOKEN", null);
    comeBack();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(called("removeKey")).toEqual([["removeKey", "GITHUB_TOKEN"]]);
    expect(called("saveProfile")).toEqual([]);
  });

  test("changes nothing if the user says no in the terminal", async () => {
    const app = await showApp({ screen: "services" });
    const { user, called } = app;
    const shown = await openMenu(app, "linear", "Remove server…");
    const remove = shown.getByRole("button", { name: "Remove server" });
    await waitFor(() => enabled(remove));
    await user.click(remove);
    await shown.findByText(/If you say no there, choose Keep it here/);
    await user.click(shown.getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    comeBack();
    await settle();
    expect(called("saveProfile")).toEqual([]);
    await row(/^linear/);
  });

  test("says if a profile couldn't be changed", async () => {
    const app = await showApp({ screen: "services" }, {}, (rho: FakeRho) => {
      rho.saveProfile = () => Promise.reject(new Error("It is read-only."));
    });
    const { rho, user } = app;
    const shown = await openMenu(app, "linear", "Remove server…");
    const remove = shown.getByRole("button", { name: "Remove server" });
    await waitFor(() => enabled(remove));
    await user.click(remove);
    rho.answerService("server", "linear", null);
    comeBack();
    await shown.findByText(/linear is gone, but rho couldn’t change every/);
    await user.click(await shown.findByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("A profile's services", () => {
  test("are chosen in a dialog", async () => {
    const { user, called } = await showApp({
      screen: "profile",
      name: "coding",
    });
    await user.click(await button("Choose services…"));
    const shown = await dialog("Services for coding");
    await user.click(await shown.findByRole("checkbox", { name: /^notion/ }));
    await user.click(shown.getByRole("checkbox", { name: /^GITHUB_TOKEN/ }));
    await shown.findByText(/Pi can do whatever .* in linear and notion\./);
    await user.click(
      shown.getByRole("button", { name: "Use these 2 services" }),
    );
    await user.click(await button("Save profile"));
    await heading("Profiles");
    expect(called("saveProfile")[0]?.[3]).toMatchObject({
      keys: [],
      mcpServers: ["linear", "notion"],
    });
  });

  test("that are gone are named, and dropped", async () => {
    const { user, called } = await showApp(
      { screen: "profile", name: "coding" },
      { mcpServers: [mcpServer("deepwiki")] },
    );
    await screen.findByText("No longer in Services");
    await user.click(await button("Choose services…"));
    const shown = await dialog("Services for coding");
    await shown.findByText(/^Projects can’t use linear any more, so it goes/);
    await user.click(shown.getByRole("button", { name: "Use this service" }));
    await user.click(await button("Save profile"));
    await heading("Profiles");
    expect(called("saveProfile")[0]?.[3]).toMatchObject({ mcpServers: [] });
    expect(called("saveProfile")[0]?.[3]).not.toHaveProperty("keys");
  });

  test("include plain variables", async () => {
    const { user, called } = await showApp({
      screen: "profile",
      name: "coding",
    });
    await user.click(await button("Remove LOG_LEVEL"));
    await user.click(await button("Add a variable"));
    const shown = await dialog("Add a variable to coding");
    await user.type(shown.getByLabelText("Name"), "REGION");
    await user.type(shown.getByLabelText("Value"), "eu west");
    await user.click(shown.getByRole("button", { name: "Add variable" }));
    await user.click(await button("Save profile"));
    await heading("Profiles");
    expect(called("saveProfile")[0]?.[3]).toMatchObject({
      env: { REGION: "eu west" },
      unsetEnv: ["LOG_LEVEL"],
    });
  });

  test("a variable that looks like a key becomes one, and nothing is lost", async () => {
    const { rho, user, called } = await showApp({
      screen: "profile",
      name: "coding",
    });
    await user.click(await button("Remove LOG_LEVEL"));
    await user.click(await button("Add a variable"));
    const shown = await dialog("Add a variable to coding");
    await user.type(shown.getByLabelText("Name"), "ACME_TOKEN");
    await shown.findByText("This looks like a key");
    // There is no place to type the key itself.
    expect(shown.queryByLabelText("Value")).toBeNull();
    await user.click(
      shown.getByRole("button", { name: "Add an API key instead" }),
    );
    await heading("Add an API key");
    expect(screen.getByLabelText("Name")).toHaveProperty("value", "ACME_TOKEN");
    await user.type(screen.getByLabelText("Send it only to"), "api.acme.com");
    await user.click(await button("Add and enter key…"));
    await heading("Enter the key in Terminal");
    rho.answerService("key", "ACME_TOKEN", "ready");
    comeBack();

    const services = await dialog("Services for coding");
    await user.click(
      await services.findByRole("checkbox", { name: /^ACME_TOKEN/ }),
    );
    await user.click(
      services.getByRole("button", { name: "Use these 3 services" }),
    );
    await user.click(await button("Save profile"));
    await heading("Profiles");
    expect(called("saveProfile")[0]?.[3]).toMatchObject({
      keys: ["GITHUB_TOKEN", "ACME_TOKEN"],
      unsetEnv: ["LOG_LEVEL"],
    });
  });

  test("a variable with the name of a key that rho has uses that one", async () => {
    const { user } = await showApp({ screen: "profile", name: "coding" });
    await user.click(await button("Add a variable"));
    const shown = await dialog("Add a variable to coding");
    await user.type(shown.getByLabelText("Name"), "FIRECRAWL_API_KEY");
    await user.click(
      await shown.findByRole("button", { name: "Use your API key" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    await screen.findByText("FIRECRAWL_API_KEY");
  });

  test("a local server says which key it needs", async () => {
    const { user } = await showApp({ screen: "profile", name: "coding" });
    await user.click(
      await screen.findByRole("checkbox", { name: /^firecrawl/ }),
    );
    await screen.findByText(/firecrawl doesn’t start without/);
    // rho refuses a copy of it in the project's folder.
    expect(screen.queryByRole("group", { name: /firecrawl/ })).toBeNull();
    await user.click(await button("Add FIRECRAWL_API_KEY"));
    expect(screen.queryByText(/firecrawl doesn’t start without/)).toBeNull();
  });
});
