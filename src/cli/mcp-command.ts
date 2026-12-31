import type { Command } from "commander";
import type { ListedServer } from "../core/output.ts";
import { listProfiles } from "../core/profile.ts";
import { loginCommand } from "../core/remote-servers.ts";
import type { RegisteredServer, Sandboxes } from "../core/sandbox.ts";
import type { Ui } from "./ui.ts";

/** Add `rho mcp`, which shows the remote MCP servers that `sbx` has. */
export function addMcpCommand(
  program: Command,
  {
    libraryDir,
    sandboxes,
    ui,
  }: { libraryDir: string; sandboxes: Sandboxes; ui: Ui },
): void {
  program
    .command("mcp")
    .description("see the remote MCP servers, which you register with sbx")
    .command("list")
    .description("list the servers, and the profiles that use them")
    .option("--json", "print JSON")
    .action(async ({ json }: { json?: true }) => {
      const registered = await sandboxes.registeredServers();
      const profiles = await listProfiles(libraryDir);
      const servers: ListedServer[] = registered.map((server) => ({
        ...server,
        profiles: profiles
          .filter(({ mcpServers }) => mcpServers?.includes(server.name))
          .map(({ name }) => name),
      }));
      if (json) {
        ui.print(JSON.stringify(servers, null, 2));
        return;
      }
      if (servers.length === 0) {
        ui.print(
          'sbx has no MCP servers. Register one with "sbx mcp add <name> --url <address>".',
        );
      }
      for (const server of servers) {
        ui.print(server.name);
        ui.print(`  ${describeStatus(server)}`);
        ui.print(`  profiles: ${server.profiles.join(", ") || "none"}`);
      }
    });
}

function describeStatus({ name, status, onHost }: RegisteredServer): string {
  if (onHost) return "runs on this Mac, so projects can't use it";
  switch (status) {
    case "ready":
      return "ready";
    case "needs-login":
      return `needs you to sign in: ${loginCommand(name)}`;
    case "needs-key":
      return 'needs a key. "sbx mcp ls" shows how to store it.';
    case "unknown":
      return 'may not be ready. "sbx mcp ls" says more.';
  }
}
