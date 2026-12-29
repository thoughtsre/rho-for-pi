import { LaunchProvider } from "./rho/launches.tsx";
import { App } from "./screens/app.tsx";
import type { Route } from "./screens/route.tsx";
import { start } from "./start.tsx";

async function routeOf(demo: string | null): Promise<Route | undefined> {
  if (!import.meta.env.DEV || !demo) return undefined;
  const { DEMOS } = await import("./demo.ts");
  return DEMOS[demo]?.route;
}

const route = await routeOf(new URLSearchParams(location.search).get("demo"));
await start(() => (
  <LaunchProvider>
    <App {...(route && { start: route })} />
  </LaunchProvider>
));
