import type { Command } from "commander";
import { UserError } from "../core/errors.ts";
import { blockKeyServer } from "../core/manage-sandboxes.ts";
import {
  hasKey,
  keyArgs,
  keyCommand,
  keyName,
  plainHttpNote,
  removeKeyArgs,
  removeKeyCommand,
  type StoredKey,
} from "../core/model-keys.ts";
import type { ServerAccess } from "../core/model-server.ts";
import {
  modelName,
  modelRefs,
  networkHost,
  type Provider,
  readProviders,
} from "../core/models.ts";
import type { ListedKey } from "../core/output.ts";
import type { Sandboxes } from "../core/sandbox.ts";
import { rows } from "./choose.ts";
import type { Ui } from "./ui.ts";

export interface ModelContext extends ServerAccess {
  home: string;
  ui: Ui;
  /** Undefined in the wizard, where rho can't reach the user's sandboxes. */
  sandboxes?: Sandboxes | undefined;
}

/** Add `rho key`, which manages the API keys that `sbx` holds. */
export function addKeyCommand(
  program: Command,
  file: string,
  context: ModelContext & { sandboxes: Sandboxes },
): void {
  const { ui, sandboxes } = context;
  const key = program
    .command("key")
    .description("manage the API keys of model providers, which sbx holds");

  key
    .command("list")
    .description("list the keys, and the models that need them")
    .option("--json", "print JSON")
    .action(async ({ json }: { json?: true }) => {
      const providers = await readProviders(file);
      const { keys, others } = listKeys(
        providers,
        await sandboxes.storedKeys(),
      );
      if (json) {
        ui.print(JSON.stringify([...keys, ...others], null, 2));
        return;
      }
      if (keys.length === 0) {
        ui.print("No provider in the file needs an API key.");
      }
      for (const { provider, host, stored, models } of keys) {
        ui.print(`${provider}  ${host}`);
        ui.print(
          stored
            ? "  stored in sbx"
            : `  not stored yet. To store it: rho key set ${provider}`,
        );
        for (const id of models) ui.print(`  ${id}`);
      }
      if (others.length === 0) return;
      ui.print("");
      ui.print("Other keys in sbx, which no model in the file uses:");
      for (const { name, host } of others) {
        ui.print(`  ${name}${host ? `  ${host}` : ""}`);
      }
    });

  key
    .command("set")
    .description(
      "store or replace a key. sbx asks for it, and rho never sees it.",
    )
    .argument("[provider]", "the provider in the file. Without one, rho asks.")
    .action(async (name: string | undefined) => {
      const providers = await readProviders(file);
      const chosen = await selectKeyProvider(providers, name, ui);
      // Someone could have added the provider by hand, without blocking it.
      await blockBeforeKey(providers, chosen, [], context);
      await storeKey(chosen, context, true);
    });

  key
    .command("remove")
    .description("delete a key from sbx, which asks first")
    .argument("[provider]", "the provider in the file. Without one, rho asks.")
    .action(async (name: string | undefined) => {
      const providers = await readProviders(file);
      await deleteKey(await selectKeyProvider(providers, name, ui), context);
    });
}

/** The key of each provider that needs one, then what else `sbx` has. */
function listKeys(
  providers: Provider[],
  stored: StoredKey[],
): { keys: ListedKey[]; others: ListedKey[] } {
  const keyed = providers.filter(({ placeholder }) => placeholder);
  return {
    keys: keyed.map((provider) => ({
      name: keyName(provider) ?? "",
      provider: provider.name,
      host: provider.host,
      stored: hasKey(provider, stored),
      models: provider.models,
    })),
    others: stored
      .filter((item) => !keyed.some((provider) => hasKey(provider, [item])))
      .map(({ name, hosts }) => ({
        name,
        provider: null,
        host: hosts.join(", ") || null,
        stored: true,
        models: [],
      })),
  };
}

/**
 * Block a server that needs a key in the sandboxes that exist, before the user
 * stores the key.
 */
export async function blockBeforeKey(
  before: Provider[],
  { name, baseUrl }: Pick<Provider, "name" | "baseUrl">,
  added: string[],
  { home, sandboxes, ui }: ModelContext,
): Promise<void> {
  const existing = before.find((item) => item.name === name);
  if (!sandboxes) {
    // For a provider that has a key already, rho did this earlier.
    if (existing) return;
    throw new UserError(
      "A provider that needs an API key can't be added in the wizard. Tell the user to run this command after they exit Pi.",
    );
  }
  const host = networkHost(name, baseUrl);
  const sameHost = before.filter((item) => item.host === host);
  await ui.busy("Blocking the provider in existing sandboxes", () =>
    blockKeyServer({ home, sandboxes }, host, [
      ...modelRefs(sameHost).map(modelName),
      ...added,
    ]),
  );
  const affected = sameHost.filter(({ needsKey }) => !needsKey);
  if (affected.length > 0) {
    ui.notify(
      `${affected.map(({ name }) => name).join(", ")} has the same address, so projects now have to list its models too.`,
    );
  }
}

/** The keys that `sbx` has. Undefined if none is needed, or it didn't say. */
export async function findStoredKeys(
  providers: Provider[],
  { sandboxes }: ModelContext,
): Promise<StoredKey[] | undefined> {
  if (!providers.some(({ placeholder }) => placeholder)) return undefined;
  try {
    return await sandboxes?.storedKeys();
  } catch (error) {
    if (error instanceof UserError) return undefined;
    throw error;
  }
}

/**
 * Let `sbx` ask for a provider's key, or print the command without a terminal.
 * Keeps a key that is there already, unless `replace` is set.
 */
export async function storeKey(
  provider: Provider,
  context: ModelContext,
  replace = false,
): Promise<void> {
  const { sandboxes, ui } = context;
  const args = keyArgs(provider);
  if (!sandboxes || !args) return;
  const stored = await findStoredKeys([provider], context);
  const note = plainHttpNote(provider);
  ui.print("");
  if (!replace && stored && hasKey(provider, stored)) {
    ui.print(
      `sbx has an API key for ${provider.name} already. To replace it: rho key set ${provider.name}`,
    );
    return;
  }
  if (!ui.prompts) {
    ui.print("Store its API key with this command. sbx asks for the key:");
    ui.print(`  ${keyCommand(provider)}`);
  } else {
    ui.print(
      `Enter the API key for ${provider.name}. It goes to sbx, and rho never sees it.`,
    );
    if (!(await sandboxes.changeKey(args))) {
      ui.notify(
        `The key wasn't changed. To try again: rho key set ${provider.name}`,
      );
    }
  }
  if (note) ui.print(note);
}

/** Let `sbx` delete a provider's key. It asks first. */
async function deleteKey(
  provider: Provider,
  { sandboxes, ui }: ModelContext,
): Promise<void> {
  const args = removeKeyArgs(provider);
  if (!sandboxes || !args) return;
  if (!ui.prompts) {
    throw new UserError(
      `Deleting a key needs a terminal. Without one, use: ${removeKeyCommand(provider)} --force`,
    );
  }
  if (!(await sandboxes.changeKey(args))) ui.notify("The key wasn't deleted.");
}

/** Find a provider that has a key, and ask if that isn't clear. */
async function selectKeyProvider(
  providers: Provider[],
  name: string | undefined,
  { prompts }: Ui,
): Promise<Provider> {
  const keyed = providers.filter(({ placeholder }) => placeholder);
  const names = keyed.map((item) => item.name).join(", ");
  if (keyed.length === 0) {
    throw new UserError(
      'No provider in the file needs an API key. Add one with "rho model add".',
    );
  }
  if (name !== undefined) {
    const found = keyed.find((item) => item.name === name);
    if (found) return found;
    throw new UserError(
      `The file has no provider "${name}" that needs an API key. Use one of: ${names}.`,
    );
  }
  const [only] = keyed;
  if (only && keyed.length === 1) return only;
  if (!prompts) throw new UserError(`Say which provider: ${names}.`);
  const chosen = await prompts.select({
    message: "Which provider's key?",
    choices: rows(keyed, (item) => [item.name, item.host]),
  });
  if (!chosen) throw new UserError("No provider was chosen.");
  return chosen;
}
