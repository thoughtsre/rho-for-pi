import { UserError } from "./errors.ts";
import type { RegisteredServer, Sandboxes } from "./sandbox.ts";

/** The command that signs in to a server. */
export function loginCommand(name: string): string {
  return `sbx mcp auth ${name}`;
}

/** Why a project can't use a server. Undefined if it can. */
export function serverProblem(
  name: string,
  registered: RegisteredServer[],
): { message: string; code: string } | undefined {
  const server = registered.find((item) => item.name === name);
  if (!server) {
    return {
      message: `sbx has no MCP server "${name}". Register it with "sbx mcp add", and see which there are with "rho mcp list".`,
      code: "unknown-server",
    };
  }
  if (server.onHost) {
    return {
      message: `sbx runs the MCP server ${name} on this Mac, outside the sandbox, so rho doesn't let projects use it. Use a remote server, or add it to the library as a local one, which runs in the sandbox.`,
      code: "host-server",
    };
  }
  return undefined;
}

export function assertUsableServers(
  names: string[],
  registered: RegisteredServer[],
): void {
  for (const name of names) {
    const problem = serverProblem(name, registered);
    if (problem) throw new UserError(problem.message, problem.code);
  }
}

/**
 * Refuse a sandbox whose code could attach any registered server itself. Those
 * are the ones from rho 0.1.2 or earlier. Call this before starting it.
 */
export async function assertClosed(
  sandboxes: Sandboxes,
  name: string,
  registered: RegisteredServer[],
): Promise<void> {
  if (registered.length === 0) return;
  if (!(await sandboxes.mcpServers(name)).open) return;
  throw new UserError(
    `Sandbox ${name} is from an older rho, and code in it can use every MCP server that is registered with sbx (${registered.map((server) => server.name).join(", ")}). Run "rho sandbox reset" to replace it. That deletes its Pi sessions, and anything else that is only in the sandbox.`,
    "open-sandbox",
  );
}

/** Attach these servers to a sandbox and detach all others. */
export async function syncServers(
  sandboxes: Sandboxes,
  name: string,
  wanted: string[],
): Promise<void> {
  const { attached } = await sandboxes.mcpServers(name);
  for (const server of attached) {
    if (!wanted.includes(server)) await sandboxes.detachServer(name, server);
  }
  // Attaching a server again makes a changed key or login work.
  for (const server of wanted) await sandboxes.attachServer(name, server);

  if (attached.length === 0 && wanted.length === 0) return;
  const now = (await sandboxes.mcpServers(name)).attached;
  if (now.toSorted().join() === wanted.toSorted().join()) return;
  throw new UserError(
    `Sandbox ${name} should have these MCP servers: ${wanted.join(", ") || "none"}. But sbx says that it has: ${now.join(", ") || "none"}. So rho didn't start Pi.`,
  );
}
