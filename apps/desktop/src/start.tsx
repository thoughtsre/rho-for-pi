import { isTauri } from "@tauri-apps/api/core";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createRho, type Rho } from "./rho/client.ts";
import { RhoProvider } from "./rho/context.tsx";
import { tauriHost } from "./rho/host.ts";
import "./design/tokens.css";
import "./design/components.css";
import "./design/app.css";

/** Show one window's content. */
export async function start(render: () => ReactNode) {
  const root = document.getElementById("root");
  if (!root) throw new Error("The page has no root.");
  root.className = "rho";
  const rho = await connect();
  createRoot(root).render(
    <StrictMode>
      <RhoProvider rho={rho}>{render()}</RhoProvider>
    </StrictMode>,
  );
}

/** Outside the app, such as in a browser during development, use the fake. */
async function connect(): Promise<Rho> {
  if (import.meta.env.DEV && !isTauri()) {
    const { demoFor } = await import("./demo.ts");
    return demoFor(new URLSearchParams(location.search).get("demo"));
  }
  return createRho(tauriHost);
}
