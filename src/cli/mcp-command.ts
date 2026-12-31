import type { Command } from "commander";
import { UserError } from "../core/errors.ts";
import { sbxCommand } from "../core/model-keys.ts";
import type { ListedServer } from "../core/output.ts";
import { storagePaths } from "../core/paths.ts";
import { listProfiles } from "../core/profile.ts";
import {
  addServerArgs,
  assertUsableServers,
  loginArgs,
  loginCommand,
  removeServerArgs,
  serverKeyArgs,
  serverKeys,
  serverProblem,
} from "../core/remote-servers.ts";
import type { RegisteredServer, Sandboxes } from "../core/sandbox.ts";
import { serviceUsers } from "../core/service-keys.ts";
import {
  assertServerName,
  parseHeader,
  parseServerUrl,
} from "../core/service-names.ts";
import type { Ui } from "./ui.ts";

interface McpContext {
  home: string;
  sandboxes: Sandboxes;
  ui: Ui;
}

/** Add `rho mcp`, which manages the remote MCP servers that `sbx` has. */
export function addMcpCommand(program: Command, context: McpContext): void {
  const { home, sandboxes, ui } = context;
  const mcp = program
    .command("mcp")
    .description("manage remote MCP servers. sbx holds their keys and logins.");

  mcp
    .command("add")
    .description("add a remote MCP server. sbx asks for its key or login.")
    .argument("<name>", "what to call it, such as notion")
    .requiredOption("--url <address>", "its https:// address")
    .option(
      "--header <name>",
      "the request header with its key, such as Authorization",
    )
    .action((name: string, options: { url: string; header?: string }) =>
      addServer(
        name,
        parseServerUrl(options.url),
        options.header === undefined ? undefined : parseHeader(options.header),
        context,
      ),
    );

  mcp
    .command("list")
    .description("list the servers, and the profiles that use them")
    .option("--json", "print JSON")
    .action(async ({ json }: { json?: true }) => {
      const servers = await listServers(storagePaths(home).libraryDir, context);
      if (json) {
        ui.print(JSON.stringify(servers, null, 2));
        return;
      }
      if (servers.length === 0) {
        ui.print(
          'sbx has no MCP servers. Add one with "rho mcp add <name> --url <address>".',
        );
      }
      for (const server of servers) {
        ui.print([server.name, server.host].filter(Boolean).join("  "));
        ui.print(`  ${describeStatus(server)}`);
        ui.print(`  profiles: ${server.profiles.join(", ") || "none"}`);
      }
    });

  mcp
    .command("login")
    .description("sign in to a server again, or for the first time")
    .argument("<name>", "the server, as in the list")
    .action(async (name: string) => {
      assertUsableServers([name], await sandboxes.registeredServers());
      const args = loginArgs(name);
      if (!ui.prompts) {
        ui.print("Sign in with this command, in a terminal:");
        ui.print(`  ${sbxCommand(args)}`);
        return;
      }
      if (await sandboxes.runInTerminal(args)) {
        ui.print(`A sandbox uses the login of ${name} from its next launch.`);
      } else {
        ui.notify(`You aren't signed in. To try again: ${loginCommand(name)}`);
      }
    });

  mcp
    .command("remove")
    .description("remove a server, its login and its key. sbx asks first.")
    .argument("<name>", "the server, as in the list")
    .action((name: string) => removeServer(name, context));
}

async function listServers(
  libraryDir: string,
  { sandboxes }: McpContext,
): Promise<ListedServer[]> {
  const registered = await sandboxes.registeredServers();
  const profiles = await listProfiles(libraryDir);
  return Promise.all(
    registered.map(async (server) => ({
      ...server,
      host: (await sandboxes.serverHost(server.name)) ?? null,
      profiles: profiles
        .filter(({ mcpServers }) => mcpServers?.includes(server.name))
        .map(({ name }) => name),
    })),
  );
}

/** Let `sbx` ask for a server's key, and register the server. */
async function addServer(
  name: string,
  url: URL,
  header: string | undefined,
  { sandboxes, ui }: McpContext,
): Promise<void> {
  assertServerName(name);
  const before = await sandboxes.registeredServers();
  // sbx would replace it without asking.
  if (before.some((server) => server.name === name)) {
    throw new UserError(
      `sbx has an MCP server ${name} already. Use another name, or remove that one with "rho mcp remove ${name}".`,
      "name-taken",
    );
  }
  const args = addServerArgs(name, url, header);
  if (!ui.prompts) {
    ui.print("Add the server with this, in a terminal:");
    // Storing the key first lets sbx connect to the server when it adds it.
    if (header) ui.print(`  ${sbxCommand(serverKeyArgs(name))}`);
    ui.print(`  ${sbxCommand(args)}`);
    return;
  }
  if (header) {
    ui.print(
      `Enter the key for ${name}. It goes to sbx, and rho never sees it.`,
    );
    if (!(await sandboxes.runInTerminal(serverKeyArgs(name)))) {
      ui.notify(`The key wasn't stored, so ${name} wasn't added.`);
      return;
    }
  }
  await sandboxes.runInTerminal(args);

  // sbx can fail to sign in, and still have added the server.
  const added = (await sandboxes.registeredServers()).find(
    (server) => server.name === name,
  );
  if (!added) {
    if (header) await removeKeys(name, sandboxes);
    ui.notify(`sbx didn't add ${name}.`);
    return;
  }
  const problem = await findProblem(added, url, sandboxes);
  if (problem) {
    await sandboxes.removeServer(name);
    if (header) await removeKeys(name, sandboxes);
    throw new UserError(
      `${problem.message} So rho removed it again.`,
      problem.code,
    );
  }
  ui.print(`Added ${name}, at ${url.host}`);
  if (added.status !== "ready") ui.notify(`It ${describeStatus(added)}`);
  if (before.length === 0) {
    ui.notify(
      'This is the first MCP server in sbx. A sandbox from rho 0.1.2 or earlier doesn\'t launch now, until you replace it with "rho sandbox reset".',
    );
  }
  ui.print(
    `A project can use it once its profile lists it: rho profile edit <profile> --mcp-servers ${name}`,
  );
}

/**
 * Why a server that was just added can't stay. An address can also lead to a
 * description of another server, or of one that runs on this Mac.
 */
async function findProblem(
  added: RegisteredServer,
  url: URL,
  sandboxes: Sandboxes,
): Promise<{ message: string; code?: string } | undefined> {
  const problem = serverProblem(added.name, [added]);
  if (problem) return problem;
  const host = await sandboxes.serverHost(added.name);
  if (host === url.host) return undefined;
  return {
    message: `The address describes a server at ${host ?? "an address that sbx doesn't show"}, and isn't the server itself. Use the server's own address.`,
  };
}

/** Let `sbx` remove a server, and then delete the keys that it keeps. */
async function removeServer(
  name: string,
  { home, sandboxes, ui }: McpContext,
): Promise<void> {
  const registered = await sandboxes.registeredServers();
  if (!registered.some((server) => server.name === name)) {
    throw new UserError(
      `sbx has no MCP server "${name}". See which there are with "rho mcp list".`,
      "unknown-server",
    );
  }
  const args = removeServerArgs(name);
  const keys = serverKeys(name, await sandboxes.storedKeys());
  if (!ui.prompts) {
    const commands = [args, ...keys.map((key) => ["secret", "rm", key])];
    throw new UserError(
      `Removing a server needs a terminal. Without one, use:\n${commands.map((command) => `  ${sbxCommand(command)} --force`).join("\n")}`,
    );
  }
  const { profiles, projects } = await serviceUsers(
    storagePaths(home),
    "mcpServers",
    name,
  );
  const users = [
    ...profiles.map((profile) => `profile ${profile}`),
    ...projects.map((id) => `project ${id}`),
  ];
  if (users.length > 0) {
    ui.notify(
      `These list ${name}, and a project can't launch while it lists a server that sbx doesn't have: ${users.join(", ")}.`,
    );
  }
  if (keys.length > 0) ui.notify("rho then deletes its key from sbx too.");
  if (!(await sandboxes.runInTerminal(args))) {
    ui.notify(`${name} wasn't removed.`);
    return;
  }
  await removeKeys(name, sandboxes);
  ui.print(
    `Removed ${name}${keys.length > 0 ? " and its key" : ""}. A sandbox that has it keeps it until its next launch.`,
  );
}

/** `sbx` would use them again for another server with this name. */
async function removeKeys(name: string, sandboxes: Sandboxes): Promise<void> {
  for (const key of serverKeys(name, await sandboxes.storedKeys())) {
    await sandboxes.removeKey(key);
  }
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
