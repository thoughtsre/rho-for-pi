import { screen, waitFor } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { type Check, RhoError } from "../rho/client.ts";
import { demoData, openAiServer } from "../rho/fake.ts";
import {
  button,
  dialog,
  disabled,
  enabled,
  heading,
  showApp,
} from "../test-app.tsx";

const ASK = { screen: "ask" } as const;
const { review } = demoData();
const waiting = { wizard: { state: "waiting", draft: review.draft } } as const;

describe("Sandboxes", () => {
  test("cleans up only what was left behind", async () => {
    const { user, called } = await showApp({ screen: "sandboxes" });
    await user.click(await button("Clean up 2 left behind"));
    const shown = await dialog("Delete 2 sandboxes that were left behind?");
    expect(
      shown.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(["~/code/my-app-spike", "~/code/old-prototype"]);
    await user.click(shown.getByRole("button", { name: "Delete 2 sandboxes" }));
    await waitFor(() =>
      expect(called("approve")).toEqual([
        ["approve", ["sandbox", "prune"], "preview-1"],
      ]),
    );
  });

  test("can't reset one whose folder is gone", async () => {
    const { user } = await showApp({ screen: "sandboxes" });
    await user.click(await button("More for ~/code/my-app-spike"));
    expect(
      (await screen.findAllByRole("menuitem")).map((item) => item.textContent),
    ).toEqual(["Delete sandbox…"]);
  });
});

describe("Check setup", () => {
  test("starts a sandbox only when asked", async () => {
    const { user, called } = await showApp({ screen: "check" });
    await screen.findByText("3 of 13 checks failed.");
    expect(called("doctor")).toEqual([
      ["doctor", { project: "my-app-7f3c2a", start: false }],
    ]);
    await user.click(await button("Check again"));
    await waitFor(() => expect(called("doctor")).toHaveLength(2));
    expect(called("doctor")[1]).toEqual([
      "doctor",
      { project: "my-app-7f3c2a", start: true },
    ]);
  });
});

describe("A check of a service", () => {
  const check = (type: "key" | "server", name: string): Check => ({
    ...{ name: "Project's services", group: "services", status: "warn" },
    ...{ message: `${name} isn't ready.`, service: { type, name } },
  });

  test("offers the fix that fits", async () => {
    const { user, called } = await showApp(
      { screen: "check" },
      {
        checks: [
          check("server", "notion"),
          check("server", "gone"),
          check("key", "SENTRY_AUTH_TOKEN"),
          check("key", "GONE_KEY"),
        ],
      },
    );
    await screen.findByText("notion isn't ready.");
    await button("Add server… for server gone");
    await button("Add key… for key GONE_KEY");
    await button("Enter key… for key SENTRY_AUTH_TOKEN");
    await user.click(await button("Sign in… for server notion"));
    await heading("Sign in to notion in your browser");
    expect(called("signInToMcp")).toEqual([["signInToMcp", "notion"]]);
    await user.click(await button("Later"));
    await heading("Check setup");
  });
});

describe("A key that a server refused", () => {
  test("can be replaced from the checks", async () => {
    const { user, called } = await showApp({ screen: "check" });
    expect(
      await screen.findByText(
        "Pi starts with gpt-6.3-astra in this project, and OpenAI refused the key.",
      ),
    ).toBeTruthy();
    await user.click(await button("Replace key…"));
    await heading("Enter the key in Terminal");
    expect(called("setKey")).toEqual([["setKey", "openai-api"]]);
    // sbx doesn't say when a key changed, so the user does.
    await user.click(await button("Done"));
    await heading("Models");
  });
});

describe("Ask Pi", () => {
  test("needs a model without a key", async () => {
    await showApp(ASK, { models: [openAiServer(true)] });
    await screen.findByText("Pi needs a model here that needs no API key.");
    disabled(await button("Open Pi in Terminal"));
  });

  test("opens Pi, and waits for it", async () => {
    const { user, called } = await showApp(ASK);
    await user.click(await button("Open Pi in Terminal"));
    await heading("Pi is open in Terminal");
    expect(called("openWizard")).toHaveLength(1);
  });

  test("saves once every risky change is checked", async () => {
    const { user, called } = await showApp(ASK, waiting);
    disabled(await button("Save, 3 left to check"));
    await user.click(
      screen.getByRole("checkbox", { name: "I’ve checked Profile research" }),
    );
    await user.click(
      screen.getByRole("checkbox", {
        name: "I’ve checked Server address of gpu-box",
      }),
    );
    disabled(await button("Save, 1 left to check"));
    await user.click(
      screen.getByRole("checkbox", {
        name: "I’ve checked Extension word-count",
      }),
    );
    expect(screen.getByText(/pi.registerCommand/)).toBeTruthy();
    await user.click(await button("Save 6 changes"));
    await heading("Saved");
    expect(called("saveWizard")).toEqual([["saveWizard", "review-1"]]);
  });

  test("shows files that no change speaks for, and lines that are left out", async () => {
    const files = [
      ...review.files,
      { path: "library/notes.txt", lines: ["+hello"], omitted: 12 },
    ];
    const { user } = await showApp(ASK, {
      ...waiting,
      review: { ...review, files },
    });
    await user.click(await button(/notes\.txt/));
    expect(screen.getByText("hello")).toBeTruthy();
    expect(screen.getByText(/12 more lines aren’t shown/)).toBeTruthy();
  });

  test("starts afresh from the sidebar after saving", async () => {
    const { user } = await showApp(ASK, waiting);
    for (const box of await screen.findAllByRole("checkbox"))
      await user.click(box);
    await user.click(await button(/^Save \d/));
    await heading("Saved");
    await user.click(await button("Ask Pi"));
    await button(/^Open Pi in/);
  });

  test("a review that changed is not saved", async () => {
    const { rho, user } = await showApp(ASK, {
      ...waiting,
      review: {
        ...review,
        changes: review.changes.filter(({ risk }) => !risk),
      },
    });
    rho.saveWizard = async () => {
      throw new RhoError(
        "The changes aren't the ones that you checked.",
        "changed",
      );
    };
    await user.click(await button(/^Save \d+ changes$/));
    await screen.findByText("The changes aren't the ones that you checked.");
    expect(screen.queryByRole("heading", { name: "Saved" })).toBeNull();
  });

  test("asks before it discards", async () => {
    const { user, called } = await showApp(ASK, waiting);
    await user.click(await button("Discard"));
    const shown = await dialog("Discard Pi’s changes?");
    expect(called("discardWizard")).toEqual([]);
    await user.click(shown.getByRole("button", { name: "Discard changes" }));
    await heading("Changes discarded");
  });

  test("keeps a draft that conflicts", async () => {
    const conflict = "library/profiles/research.json";
    const { user, called } = await showApp(ASK, {
      ...waiting,
      review: { ...review, conflict },
    });
    await screen.findByText(
      /You changed profiles\/research.json while Pi was working/,
    );
    await user.click(await button("Show in Finder"));
    expect(called("showInFinder")).toEqual([["showInFinder", review.draft]]);
    enabled(await button("Discard and start again"));
  });

  test("gets the changes from a terminal that was closed", async () => {
    const { user, called } = await showApp(ASK, {
      wizard: { state: "interrupted", draft: review.draft },
    });
    await user.click(await button("Check the changes"));
    await heading("Check Pi’s changes");
    expect(called("finishWizard")).toHaveLength(1);
  });
});
