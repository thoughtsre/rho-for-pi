import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { RhoError } from "../rho/client.ts";
import { RhoProvider } from "../rho/context.tsx";
import { createFakeRho, demoData, type FakeData } from "../rho/fake.ts";
import { button, heading, showApp } from "../test-app.tsx";
import { Panel } from "./panel.tsx";

async function showPanel(changes: Partial<FakeData> = {}) {
  const rho = createFakeRho(changes);
  render(
    <RhoProvider rho={rho}>
      <Panel />
    </RhoProvider>,
  );
  await button("Open rho");
  return {
    rho,
    user: userEvent.setup(),
    called: (name: string) => rho.calls.filter(([call]) => call === name),
  };
}

const { sandboxes, models } = demoData();
const unreachable = {
  models: models.map((server) => ({ ...server, error: "No answer." })),
};

describe("The panel", () => {
  test("asks the main window to resume a sandbox without a terminal", async () => {
    const { user, called } = await showPanel();
    await user.click(await button("Resume agent-evals"));
    expect(screen.queryByRole("button", { name: "Resume my-app" })).toBeNull();
    const folder = "/Users/ada/code/agent-evals";
    expect(called("send")).toContainEqual([
      "send",
      "main",
      "launch",
      { target: { project: "agent-evals-91be04" }, folder, latest: true },
    ]);
    expect(called("hidePanel")).toHaveLength(1);
  });

  test("offers the project that was used last", async () => {
    const stopped = sandboxes.map((sandbox) => ({
      ...sandbox,
      running: false,
      lastUsed: sandbox.projectId.startsWith("docs")
        ? "2026-12-29T10:00:00Z"
        : "2026-12-01T10:00:00Z",
    }));
    await showPanel({ sandboxes: stopped });
    await screen.findByText("You last used docs-site.");
    await button("Launch docs-site");
  });

  test("says when the server doesn't answer", async () => {
    const { user, called } = await showPanel(unreachable);
    await screen.findByText("rho can’t reach workstation");
    expect(called("send")).toContainEqual([
      "send",
      "main",
      "server",
      { answers: false },
    ]);
    await user.click(await button("Check again"));
    await waitFor(() => expect(called("models")).toHaveLength(2));
  });
});

describe("The menu bar icon", () => {
  const last = (calls: unknown[][]) => calls.at(-1);

  test("counts the sandboxes that run", async () => {
    const { called } = await showApp({ screen: "home" });
    await waitFor(() =>
      expect(last(called("setTray"))).toEqual(["setTray", "running", 2]),
    );
  });

  test("asks for a look when the server doesn't answer", async () => {
    const { rho, called } = await showApp({ screen: "home" }, unreachable);
    await waitFor(() =>
      expect(last(called("setTray"))).toEqual(["setTray", "attention", 2]),
    );
    rho.emit("server", { answers: true });
    await waitFor(() =>
      expect(last(called("setTray"))).toEqual(["setTray", "running", 2]),
    );
  });

  test("the window shows itself only when a launch from the panel fails", async () => {
    const { rho, called } = await showApp({ screen: "library" });
    const event = {
      target: { project: "docs-site-4b19e0" },
      folder: "/Users/ada/code/docs-site",
      latest: false,
    };
    rho.emit("launch", event);
    await waitFor(() => expect(called("openPi")).toHaveLength(1));
    expect(called("showMain")).toEqual([]);
    rho.data.launchError = new RhoError("sbx isn't running.");
    rho.emit("launch", event);
    await waitFor(() => expect(called("showMain")).toHaveLength(1));
    await heading("docs-site");
    expect(last(called("setTray"))).toEqual(["setTray", "attention", 2]);
  });
});
