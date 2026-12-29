import type { LaunchTarget, Rho } from "./rho/client.ts";
import type { Route } from "./screens/route.tsx";

/** What the menu bar panel asks the main window to do. */
export interface PanelEvents {
  /** Launch Pi. The main window shows itself only if that fails. */
  launch: { target: LaunchTarget; folder: string; latest: boolean };
  open: Route;
  /** Whether the server of the model that Pi starts with answers. */
  server: { answers: boolean };
}

export function tellMain<Name extends keyof PanelEvents>(
  { host }: Rho,
  name: Name,
  payload: PanelEvents[Name],
) {
  return host.send("main", name, payload);
}

/** Returns a function that stops listening. */
export function onPanel<Name extends keyof PanelEvents>(
  { host }: Rho,
  name: Name,
  handle: (payload: PanelEvents[Name]) => void,
): () => void {
  const listening = host.on(name, (payload) =>
    handle(payload as PanelEvents[Name]),
  );
  return () => void listening.then((stop) => stop(), console.error);
}
