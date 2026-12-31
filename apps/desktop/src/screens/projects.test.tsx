import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { RhoError } from "../rho/client.ts";
import {
  demoData,
  type FakeData,
  mcpServer,
  openAiServer,
} from "../rho/fake.ts";
import {
  button,
  dialog,
  disabled,
  enabled,
  heading,
  showApp,
} from "../test-app.tsx";

const NOTHING = { projects: [], sandboxes: [] };
const MY_APP = { screen: "project", id: "my-app-7f3c2a" } as const;
const DOCS = { screen: "project", id: "docs-site-4b19e0" } as const;
const NOTES = { screen: "project", id: "reading-notes-c03d7e" } as const;
const OLD = { screen: "project", id: "old-prototype-5ad1f8" } as const;

describe("Welcome", () => {
  test("goes from a server to a folder", async () => {
    const { user } = await showApp(
      { screen: "home" },
      { ...NOTHING, models: [] },
    );
    await heading("This Mac is ready");
    disabled(await button("Connect"));
    expect(
      screen.queryByRole("button", { name: "Choose a folder…" }),
    ).toBeNull();
    await user.type(
      screen.getByLabelText("Server address"),
      "http://gpu-box:8080/v1{Enter}",
    );
    await heading("Add a model provider");
    expect(
      await screen.findByText("This server offers 4 models."),
    ).toBeTruthy();
  });

  test("says what is wrong with this Mac", async () => {
    const checks = [
      {
        name: "sbx",
        group: "machine",
        status: "fail",
        message: "It isn't installed.",
      } as const,
    ];
    await showApp({ screen: "home" }, { ...NOTHING, models: [], checks });
    await heading("This Mac isn’t ready");
    expect(screen.getByText(/It isn't installed/)).toBeTruthy();
    expect(screen.queryByLabelText("Server address")).toBeNull();
    enabled(await button("Check again"));
  });

  test("isn't shown when there is a model but no project", async () => {
    await showApp({ screen: "home" }, NOTHING);
    await heading("No projects yet");
  });
});

describe("New project", () => {
  test("creates exactly what the preview said", async () => {
    const { rho, user, called } = await showApp({ screen: "new-project" });
    disabled(await button("Create project"));
    const folder = "/Users/ada/code/shop-api";
    rho.approve = async (operation, id) => {
      rho.calls.push(["approve", operation, id]);
      const [first] = rho.data.projects;
      if (first)
        rho.data.projects.push({
          ...first,
          id: "shop-api-1",
          folder,
          workspaces: [],
        });
      return { code: 0, stdout: "", stderr: "" };
    };
    await user.type(screen.getByLabelText("Folder"), "~/code/shop-api");
    expect(await screen.findByText("sprint")).toBeTruthy();
    await user.click(await button("Create project"));
    await heading("shop-api");
    expect(called("approve")).toEqual([
      [
        "approve",
        {
          kind: "applyProfile",
          args: ["init", "--profile", "coding"],
          cwd: folder,
        },
        "preview-1",
      ],
    ]);
  });

  test("asks before it replaces files in the folder", async () => {
    const { plan } = demoData();
    const { user, called } = await showApp(
      { screen: "new-project", folder: "/Users/ada/code/shop-api" },
      {
        plan: (operation) => {
          const made = plan(operation);
          const kept = operation.args.includes("--keep-existing");
          return made.kind === "applyProfile" && !kept
            ? { ...made, overwrites: ["/w/.pi/skills/commit/SKILL.md"] }
            : made;
        },
      },
    );
    await screen.findByText("/w/.pi/skills/commit/SKILL.md");
    disabled(await button("Create project"));
    await user.click(screen.getByRole("radio", { name: /Keep what is there/ }));
    await waitFor(async () => enabled(await button("Create project")));
    expect(screen.getByText("/w/.pi/skills/commit/SKILL.md")).toBeTruthy();
    await user.click(await button("Create project"));
    await waitFor(() =>
      expect(called("approve")).toEqual([
        [
          "approve",
          ["init", "--profile", "coding", "--keep-existing"],
          "preview-1",
        ],
      ]),
    );
  });

  test("makes a profile on the way, even with an empty library", async () => {
    const { rho, user } = await showApp(
      { screen: "new-project" },
      { profiles: [], resources: [] },
    );
    const { profiles, resources } = demoData();
    rho.approve = async () => {
      rho.data.resources = resources;
      return { code: 0, stdout: "", stderr: "" };
    };
    rho.saveProfile = async (_action, name) => {
      // Not the first one, which a new project starts with anyway.
      for (const [index, profile] of profiles.slice(0, 2).entries())
        rho.data.profiles.push(index === 1 ? { ...profile, name } : profile);
      return { code: 0, stdout: "", stderr: "" };
    };
    await user.type(await screen.findByLabelText("Folder"), "~/code/shop-api");
    await user.click(await button("Create a profile"));

    await heading("Your library is empty");
    await user.click(await button("Add to library"));
    await user.type(await screen.findByLabelText("Path"), "~/skills/commit");
    await user.type(
      screen.getByLabelText("Name of the new use-case"),
      "coding",
    );
    await user.click(await button("Add to library"));
    const shown = await dialog("Add to the library?");
    const add = shown.getByRole("button", { name: "Add to library" });
    await waitFor(() => enabled(add));
    await user.click(add);

    await user.type(await screen.findByLabelText("Name"), "writing");
    await user.click(screen.getByRole("checkbox", { name: "research" }));
    await user.click(await button("Save profile"));

    expect(await screen.findByLabelText("Folder")).toHaveProperty(
      "value",
      "~/code/shop-api",
    );
    expect(
      await screen.findByRole("radio", { name: /writing/ }),
    ).toHaveProperty("checked", true);
    await waitFor(async () => enabled(await button("Create project")));
  });

  test("starts from a profile with a model if every model needs a key", async () => {
    const plain = { file: "", resources: [], packages: [], settings: {} };
    const { user } = await showApp(
      { screen: "new-project", folder: "/Users/ada/code/shop-api" },
      {
        models: [openAiServer(true)],
        profiles: [{ ...plain, name: "bare" }, ...demoData().profiles],
      },
    );
    expect(
      await screen.findByRole("radio", { name: /^coding/ }),
    ).toHaveProperty("checked", true);
    await user.click(screen.getByRole("radio", { name: /^bare/ }));
    await screen.findByText(/^The bare profile gives it no model/);
    await waitFor(async () => enabled(await button("Create project")));
  });

  test("picks nothing if no profile has a model that can be used", async () => {
    const { user } = await showApp(
      { screen: "new-project", folder: "/Users/ada/code/shop-api" },
      { models: [openAiServer(true)], profiles: [] },
    );
    await screen.findByText(/OpenAI gets your prompts and code/);
    const none = await screen.findByRole("radio", { name: /^No profile/ });
    expect(none).toHaveProperty("checked", false);
    disabled(await button("Create project"));
    await user.click(none);
    await screen.findByText("Pi can’t start in this project yet");
    await waitFor(async () => enabled(await button("Create project")));
    await user.click(await button("Create a profile"));
    await dialog("Models for the new profile");
  });

  test("starts with no profile if a model needs no key", async () => {
    await showApp({ screen: "new-project" }, { profiles: [] });
    expect(
      await screen.findByRole("radio", { name: /^No profile/ }),
    ).toHaveProperty("checked", true);
    expect(screen.queryByText("Pi can’t start in this project yet")).toBeNull();
  });

  test("going back from a new profile keeps the folder and the pick", async () => {
    const { user } = await showApp({
      screen: "new-project",
      folder: "/Users/ada/code/shop-api",
    });
    for (const name of [/^research/, /^No profile/]) {
      await user.click(await screen.findByRole("radio", { name }));
      await user.click(await button("Create a profile"));
      await screen.findByLabelText("Name");
      const main = within(screen.getByRole("main"));
      await user.click(main.getByRole("button", { name: "New project" }));
      expect(await screen.findByLabelText("Folder")).toHaveProperty(
        "value",
        "~/code/shop-api",
      );
      expect(await screen.findByRole("radio", { name })).toHaveProperty(
        "checked",
        true,
      );
    }
  });

  test("offers to open a project that is there already", async () => {
    const { user } = await showApp({
      screen: "new-project",
      folder: "/Users/ada/code/docs-site",
    });
    await user.click(await button("Open it"));
    await heading("docs-site");
  });
});

describe("Project", () => {
  test("shows its workspaces and sessions", async () => {
    const { user, called } = await showApp(MY_APP);
    const rows = within(
      await screen.findByRole("table", { name: "Workspaces" }),
    ).getAllByRole("row");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("Folder"),
      expect.stringMatching(/my-app.*Main folder.*Running.*Attached/),
      expect.stringMatching(/my-app-checkout.*Worktree.*Stopped/),
      expect.stringMatching(/my-app-spike.*no longer exists.*Left behind/),
    ]);
    await user.click(
      await button("Resume Why does the cart total round twice?"),
    );
    expect(called("openSession")).toEqual([
      ["openSession", "/Users/ada/code/my-app", "7c2e8534-2222"],
    ]);
  });

  test("never starts a stopped sandbox by itself", async () => {
    const { user, called } = await showApp(NOTES);
    await heading("This sandbox is stopped");
    expect(screen.getByText(/isn’t in Git/)).toBeTruthy();
    window.dispatchEvent(new Event("focus"));
    await heading("This sandbox is stopped");
    expect(called("startSandbox")).toEqual([]);
    expect(screen.queryByRole("button", { name: "Resume latest" })).toBeNull();
    await user.click(await button("Start and show sessions"));
    await button("Resume Tidy the API error messages");
    expect(called("startSandbox")).toHaveLength(1);
  });

  test("can't resume if there are no sessions", async () => {
    await showApp(MY_APP, { sessions: [] });
    await screen.findByText("Pi has no sessions here yet.");
    expect(screen.queryByRole("button", { name: "Resume latest" })).toBeNull();
  });

  test("shows text from a sandbox as text", async () => {
    const name = "<img src=x>\u202Etxt\u001B[31m";
    await showApp(MY_APP, {
      sessions: [
        { id: "a41f09c2-1111", name, modified: new Date().toISOString() },
      ],
    });
    const row = (await screen.findByText(/<img src=x>/)).textContent;
    expect(row).not.toContain("\u202E");
    expect(row).not.toContain("\u001B");
  });

  test("applies a profile, and shows a new plan if something changed", async () => {
    const { rho, user, called } = await showApp(NOTES);
    let id = 1;
    const { preview, approve } = rho;
    rho.preview = (async (operation) => ({
      ...(await preview(operation)),
      id: `preview-${id}`,
    })) as typeof preview;
    rho.approve = async (operation, given) => {
      if (id === 1) {
        id = 2;
        throw new RhoError("Something changed.", "changed");
      }
      return approve(operation, given);
    };
    await user.click(await button("Apply a profile"));
    const shown = await dialog("Apply a profile to reading-notes");
    await user.click(shown.getByRole("radio", { name: /Reset/ }));
    const reset = await shown.findByRole("button", { name: "Reset project" });
    await waitFor(() => enabled(reset));
    await user.click(reset);
    await shown.findByText(/changed/i);
    expect(called("approve")).toEqual([]);
    await waitFor(() => enabled(reset));
    await user.click(reset);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(called("approve")).toEqual([
      ["approve", ["init", "--profile", "research", "--reset"], "preview-2"],
    ]);
  });

  test("shows its services, and what to do about them", async () => {
    const { user, called } = await showApp(DOCS, {
      mcpServers: [mcpServer("linear", { status: "needs-login" })],
      serviceKeys: demoData().serviceKeys.map((key) => ({
        ...key,
        stored: false,
      })),
    });
    await screen.findByText("Pi can’t use it until you sign in.");
    await button("Enter key… for key GITHUB_TOKEN");
    await screen.findByText("LOG_LEVEL");
    await user.click(await button("Sign in… for server linear"));
    await heading("Sign in to linear in your browser");
    expect(called("signInToMcp")).toEqual([["signInToMcp", "linear"]]);
    await user.click(await button("Later"));
    await heading("docs-site");
  });

  test("names services in a plan", async () => {
    const { plan } = demoData();
    const { user } = await showApp(DOCS, {
      plan: (operation) => ({
        ...plan(operation),
        adds: ["keys/GITHUB_TOKEN", "mcpServers/linear", "env/LOG_LEVEL"],
      }),
    });
    await user.click(await button("Apply a profile"));
    const shown = await dialog("Apply a profile to docs-site");
    await shown.findByText(
      "GITHUB_TOKEN key, linear MCP server, LOG_LEVEL variable",
    );
  });

  test("says what goes before it deletes a project", async () => {
    const { user, called } = await showApp(MY_APP);
    await user.click(await button("More for this project"));
    await user.click(
      await screen.findByRole("menuitem", { name: "Delete project…" }),
    );
    const shown = await dialog("Delete my-app from rho?");
    expect(
      await shown.findByText("In use now. Pi will be stopped."),
    ).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(called("approve")).toEqual([]);
  });

  test("says what it is doing while it makes a new sandbox", async () => {
    let finish = () => {};
    const { rho, user } = await showApp(DOCS);
    rho.approve = () =>
      new Promise((done) => {
        finish = () => done({} as never);
      });
    await user.click(await button("More for this project"));
    await user.click(screen.getByRole("menuitem", { name: "Reset sandbox…" }));
    const open = await dialog(/Reset the sandbox/);
    const reset = await open.findByRole("button", { name: "Reset sandbox" });
    await waitFor(() => enabled(reset));
    await user.click(reset);
    disabled(await open.findByRole("button", { name: "Making a new one…" }));
    finish();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("follows a folder that moved", async () => {
    const { user, called } = await showApp(OLD);
    await heading("rho can’t find this folder");
    await user.click(await button("Choose the new folder…"));
    await waitFor(() =>
      expect(called("moveProject")).toEqual([
        ["moveProject", "old-prototype-5ad1f8", "/Users/ada/code/shop-api"],
      ]),
    );
    await heading("shop-api");
  });
});

describe("Launching", () => {
  test("gets the sandbox ready, and opens Pi", async () => {
    const { user, called } = await showApp(DOCS);
    await user.click(await button("Launch in Terminal"));
    await heading("Launching Pi");
    expect(
      await screen.findByText("6 resources, 1 package and 2 settings"),
    ).toBeTruthy();
    expect(called("prepareLaunch")).toEqual([
      ["prepareLaunch", { project: "docs-site-4b19e0" }],
    ]);
    expect(called("openPi")).toEqual([
      ["openPi", { project: "docs-site-4b19e0" }, false],
    ]);
    // It goes back to the project by itself.
    await button("Launch in Terminal");
  });

  test("a worktree launches in its own folder", async () => {
    const { user, called } = await showApp(MY_APP);
    await user.click(await button("Launch my-app-checkout"));
    const target = {
      project: "my-app-7f3c2a",
      worktree: "/Users/ada/code/my-app-checkout",
    };
    await waitFor(() =>
      expect(called("openPi")).toEqual([["openPi", target, false]]),
    );
  });

  test("can be cancelled", async () => {
    const { user, called } = await showApp(DOCS, {
      launchWaits: true,
      launch: demoData().launch.slice(0, 4),
    });
    await user.click(await button("Launch in Terminal"));
    await user.click(await button("Cancel"));
    await button("Launch in Terminal");
    expect(called("cancel")).toHaveLength(1);
    expect(called("openPi")).toEqual([]);
  });

  test("won't use a sandbox with other folders", async () => {
    const { user, called } = await showApp(DOCS, {
      launch: demoData().launch.slice(0, 4),
      launchError: new RhoError("Other folders are mounted.", "wrong-mounts"),
    });
    await user.click(await button("Launch in Terminal"));
    await screen.findByText("rho won’t use this sandbox");
    expect(screen.getByText("Stopped here")).toBeTruthy();
    expect(called("openPi")).toEqual([]);
    await user.click(await button("Reset sandbox"));
    await dialog("Reset the sandbox of docs-site?");
  });

  test("says how a project gets a model that needs a key", async () => {
    const { profiles } = demoData();
    const { user, called } = await showApp(DOCS, {
      models: [openAiServer(true)],
      profiles: profiles.map(({ models: _, ...profile }) => profile),
      launch: [{ type: "started", step: "folder" }],
      launchError: new RhoError("No model.", "no-allowed-model"),
    });
    await user.click(await button("Launch in Terminal"));
    await screen.findByText("This project has no model to use");
    expect(called("openPi")).toEqual([]);
    await user.click(await button("Choose models…"));
    const shown = await dialog("Models for coding");
    await user.click(shown.getByRole("checkbox", { name: "gpt-6.3-astra" }));
    await user.click(shown.getByRole("button", { name: "Use this model" }));
    await user.click(await button("Save profile"));
    // Back at the same launch, for the second step.
    await screen.findByText("Apply coding to docs-site again");
    await user.click(await button("Apply a profile"));
    await dialog("Apply a profile to docs-site");
  });

  test("starts with a new profile if none lists a model", async () => {
    const { user } = await showApp(DOCS, {
      ...{ models: [openAiServer(true)], profiles: [] },
      launch: [{ type: "started", step: "folder" }],
      launchError: new RhoError("No model.", "no-allowed-model"),
    });
    await user.click(await button("Launch in Terminal"));
    await screen.findByText("Create a profile that lists models");
    await screen.findByText(/OpenAI gets your prompts and code/);
    await user.click(await button("Create a profile"));
    const shown = await dialog("Models for the new profile");
    await user.click(shown.getByRole("checkbox", { name: "gpt-6.3-astra" }));
    await user.click(shown.getByRole("button", { name: "Use this model" }));
    await user.type(screen.getByLabelText("Name"), "plain");
    await user.click(await button("Save profile"));
    await screen.findByText("Apply a profile that lists models to docs-site");
    await user.click(await button("Apply a profile"));
    const apply = await dialog("Apply a profile to docs-site");
    expect(apply.getByLabelText("Profile")).toHaveProperty("value", "plain");
  });

  describe("without a service that the project lists", () => {
    const LAUNCH = {
      launch: [{ type: "started", step: "folder" }],
      launchError: new RhoError("rho has no such key.", "unknown-key"),
    } satisfies Partial<FakeData>;

    test("lists everything that is missing, until it can launch", async () => {
      const { serviceKeys } = demoData();
      const { rho, user, called } = await showApp(DOCS, {
        ...LAUNCH,
        mcpServers: [],
        serviceKeys: serviceKeys.filter(
          ({ variable }) => variable !== "GITHUB_TOKEN",
        ),
      });
      await user.click(await button("Launch in Terminal"));
      await screen.findByText("docs-site lists something that Pi can’t use");
      // rho names only one of them.
      await button("Add server… for server linear");
      disabled(await button("Launch again"));
      await user.click(await button("Add key… for key GITHUB_TOKEN"));

      await heading("Add an API key");
      expect(screen.getByLabelText("Name")).toHaveProperty(
        "value",
        "GITHUB_TOKEN",
      );
      await user.type(
        screen.getByLabelText("Send it only to"),
        "api.github.com",
      );
      await user.click(await button("Add and enter key…"));
      rho.answerService("key", "GITHUB_TOKEN", "ready");
      window.dispatchEvent(new Event("focus"));

      // Back at the same launch, for the other one.
      await screen.findByText("docs-site lists something that Pi can’t use");
      expect(screen.queryByText("GITHUB_TOKEN")).toBeNull();
      await user.click(await button("Add server… for server linear"));
      await heading("Add an MCP server");
      expect(screen.getByLabelText("Name")).toHaveProperty("value", "linear");
      await user.type(
        screen.getByLabelText("Address"),
        "https://mcp.linear.app/mcp",
      );
      await user.click(await button("Add and sign in…"));
      rho.answerService("server", "linear", "ready");
      window.dispatchEvent(new Event("focus"));

      await screen.findByText("Everything is here now");
      expect(called("prepareLaunch")).toHaveLength(1);
      await user.click(await button("Launch again"));
      expect(called("prepareLaunch")).toHaveLength(2);
    });

    test("says so if a server runs on this Mac", async () => {
      const { user } = await showApp(DOCS, {
        ...LAUNCH,
        mcpServers: [mcpServer("linear", { host: null, onHost: true })],
      });
      await user.click(await button("Launch in Terminal"));
      await screen.findByText(/^It runs on this Mac, outside the sandbox/);
      disabled(await button("Launch again"));
      await screen.findByText(/with Reset\. An update keeps/);
      await user.click(await button("take them out of coding"));
      await dialog("Services for coding");
    });
  });

  test("an old sandbox can only be reset", async () => {
    const { user, called } = await showApp(DOCS, {
      launch: demoData().launch.slice(0, 4),
      launchError: new RhoError("It is from an older rho.", "open-sandbox"),
    });
    await user.click(await button("Launch in Terminal"));
    await screen.findByText("This sandbox is too open");
    await screen.findByText(/^Resetting deletes this sandbox’s sessions/);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await user.click(await button("Reset sandbox"));
    await dialog("Reset the sandbox of docs-site?");
    expect(called("openPi")).toEqual([]);
  });

  test("says which keys and servers Pi gets", async () => {
    const { user } = await showApp(DOCS, { launchWaits: true });
    await user.click(await button("Launch in Terminal"));
    await screen.findByText(/Pi also gets linear and GITHUB_TOKEN\./);
  });

  test("shows any other problem in rho's words", async () => {
    const { user } = await showApp(DOCS, {
      launch: [],
      launchError: new RhoError("sbx isn't running."),
    });
    await user.click(await button("Launch in Terminal"));
    await screen.findByText("sbx isn't running.");
    enabled(await button("Try again"));
  });
});
