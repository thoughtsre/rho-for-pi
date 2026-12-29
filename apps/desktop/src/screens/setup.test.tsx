import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { demoData } from "../rho/fake.ts";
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
});
