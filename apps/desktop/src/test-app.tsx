import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect } from "vitest";
import { RhoProvider } from "./rho/context.tsx";
import { createFakeRho, type FakeData, type FakeRho } from "./rho/fake.ts";
import { LaunchProvider } from "./rho/launches.tsx";
import { App } from "./screens/app.tsx";
import type { Route } from "./screens/route.tsx";

/** Show the app on one screen, with a rho that runs nothing. */
export async function showApp(
  route: Route,
  changes: Partial<FakeData> = {},
  prepare?: (rho: FakeRho) => void,
) {
  const rho = createFakeRho(changes);
  prepare?.(rho);
  const user = userEvent.setup();
  render(
    <RhoProvider rho={rho}>
      <LaunchProvider>
        <App start={route} />
      </LaunchProvider>
    </RhoProvider>,
  );
  await screen.findByRole("main");
  return {
    rho,
    user,
    called: (name: string) => rho.calls.filter(([call]) => call === name),
  };
}

export const button = (name: string | RegExp) =>
  screen.findByRole<HTMLButtonElement>("button", { name });
export const heading = (name: string | RegExp) =>
  screen.findByRole("heading", { name });

/** The dialog that is open, once rho has said what would happen. */
export async function dialog(title: string | RegExp) {
  await heading(title);
  return within(await screen.findByRole("dialog"));
}

export function enabled(element: HTMLElement) {
  expect(element).toHaveProperty("disabled", false);
}
export function disabled(element: HTMLElement) {
  expect(element).toHaveProperty("disabled", true);
}
