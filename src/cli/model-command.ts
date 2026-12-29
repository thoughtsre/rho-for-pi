import type { Command } from "commander";
import { UserError } from "../core/errors.ts";
import {
  hasKey,
  keyCommand,
  plainHttpNote,
  removeKeyCommand,
  whyListed,
} from "../core/model-keys.ts";
import {
  fetchModels,
  NeedsKeyError,
  type ServerAccess,
  type ServerModel,
} from "../core/model-server.ts";
import {
  addModels,
  type ModelRef,
  type ModelSettings,
  modelName,
  modelRefs,
  type NewModels,
  needsList,
  networkHost,
  type Provider,
  readModelSettings,
  readProviders,
  removeModel,
  removeProvider,
  startModel,
} from "../core/models.ts";
import { parseNewModels, probeServer } from "../core/new-models.ts";
import type { ListedModel, ListedProvider } from "../core/output.ts";
import type { AffectedProfile, Plan } from "../core/plan.ts";
import { listProfiles, type Profile } from "../core/profile.ts";
import {
  type ApprovalOptions,
  addApprovalOptions,
  withApproval,
} from "./approval.ts";
import { chooseModel, modelTitle } from "./choose.ts";
import {
  blockBeforeKey,
  findStoredKeys,
  type ModelContext,
  storeKey,
} from "./key-command.ts";
import {
  type AddModelOptions,
  addModelOptions,
  modelsFromOptions,
} from "./model-options.ts";
import { askModels } from "./model-questions.ts";
import { table, type Ui } from "./ui.ts";

/** With more models than this, don't name each one. */
const MANY = 5;

/** Add `rho model`, which manages models.json. */
export function addModelCommand(
  program: Command,
  { libraryDir, modelsFile: file }: { libraryDir: string; modelsFile: string },
  context: ModelContext,
): void {
  const { ui, inSandbox } = context;
  const access: ServerAccess = { inSandbox };
  const model = program
    .command("model")
    .description("manage the models that Pi can use");

  const add = model
    .command("add")
    .description("connect to a model provider, and choose which models to add")
    .argument("[id...]", "the models to add. Without any, rho asks.");
  addModelOptions(add).action(
    async (ids: string[], options: AddModelOptions) => {
      const { prompts, busy } = ui;
      const before = await readProviders(file);
      let answers: NewModels;
      if (options.jsonInput) {
        if (ids.length > 0 || Object.keys(options).length > 1) {
          throw new UserError(
            "--json-input has everything, so leave out IDs and other options.",
          );
        }
        answers = parseNewModels(await ui.input(), before);
      } else if (ids.length > 0 || Object.keys(options).length > 0) {
        answers = await modelsFromOptions(before, ids, options, ui, access);
      } else if (prompts) {
        answers = await askModels(before, prompts, busy);
      } else {
        throw new UserError(
          "Choosing models from a list needs a terminal. Without one, give their IDs and the options that --help shows.",
        );
      }
      const { provider, models, start } = answers;
      if (start) assertCanStart(start, before, answers);
      const current = startModel(before);
      const moved = start && !isSame(start, current);
      if (models.length === 0 && !moved) {
        ui.print("Nothing changed.");
        const existing = before.find(({ name }) => name === provider);
        if (existing?.placeholder) {
          await blockBeforeKey(before, existing, [], context);
          await storeKey(existing, context);
        }
        return;
      }
      if (answers.needsKey && models.length > 0) {
        const added = models.map(({ id }) => modelName({ provider, id }));
        const server = { name: provider, baseUrl: answers.baseUrl };
        await blockBeforeKey(before, server, added, context);
      }
      await addModels(file, { ...answers, start: moved ? start : undefined });
      if (models.length > MANY) {
        ui.print(`Added ${models.length} models (${provider})`);
      } else {
        for (const { id } of models) {
          ui.print(`Added ${modelTitle({ provider, id })}`);
        }
      }
      const after = await readProviders(file);
      const first = startModel(after);
      if (first) ui.print(`Pi starts with ${modelTitle(first)}`);
      ui.print(`Saved ${file}. This applies at the next launch.`);
      const saved = after.find(({ name }) => name === provider);
      if (saved?.needsKey && models.length > 0) {
        if (saved.placeholder) await storeKey(saved, context);
        // A profile that rho can't read is still a profile.
        const isFirst = await listProfiles(libraryDir).then(
          (profiles) => profiles.length === 0,
          () => false,
        );
        ui.print("");
        ui.print(whyListed([saved], needsList(after)));
        explainList(saved, models, isFirst, ui);
      }
    },
  );

  model
    .command("probe")
    .description("show what a server offers, and change nothing")
    .argument("<url>", "the server's address, such as https://host/v1")
    .option("--json", "print JSON")
    .action(async (url: string, { json }: { json?: true }) => {
      const probe = async () =>
        probeServer(url, await readProviders(file), access);
      const found = json
        ? await probe()
        : await ui.busy("Asking the server for its models", probe);
      if (json) {
        ui.print(JSON.stringify(found, null, 2));
        return;
      }
      ui.print(
        `${found.baseUrl} ${found.models.length > 0 ? "offers:" : "offers no models."}`,
      );
      const rows = found.models.map((item) => [
        item.id,
        item.contextWindow ? `context ${item.contextWindow}` : "",
        item.added ? "added already" : "",
      ]);
      for (const line of table(rows)) ui.print(`  ${line}`);
    });

  model
    .command("list")
    .description("list the models, and compare them with what servers offer")
    .option("--json", "print JSON")
    .option("--no-check", "don't ask the servers")
    .action(async ({ json, check }: { json?: true; check: boolean }) => {
      const providers = await readProviders(file);
      const settings = await readModelSettings(file);
      const start = startModel(providers);
      const compareAll = () =>
        Promise.all(
          providers.map((provider) =>
            compare(provider, start, settings, check && access),
          ),
        );
      const compared = json
        ? await compareAll()
        : await ui.busy("Asking the servers for their models", compareAll);
      const stored = await findStoredKeys(providers, context);
      for (const [i, item] of compared.entries()) {
        const provider = providers[i];
        if (!stored || !provider?.placeholder) continue;
        item.keyStored = hasKey(provider, stored);
      }
      if (json) {
        ui.print(JSON.stringify(compared, null, 2));
        return;
      }
      if (providers.length === 0) {
        ui.print('No models yet. Add one with "rho model add".');
      }
      for (const item of compared) {
        const { provider, baseUrl, error, models } = item;
        ui.print(`${provider}  ${baseUrl}`);
        if (item.needsKey) {
          ui.print("  needs an API key, so a profile has to list its models");
        }
        if (item.keyStored) {
          ui.print("  sbx has the key");
        } else if (item.keyCommand) {
          ui.print(
            stored
              ? `  sbx has no key yet. To store it: rho key set ${provider}`
              : `  To store the key: ${item.keyCommand}`,
          );
        }
        if (error) ui.print(`  ${error}`);
        const added = models.filter((item) => item.added);
        const rows = added.map((item) => [item.id, notes(item)]);
        for (const line of table(rows)) ui.print(`  ${line}`);
        const others = models.filter((item) => !item.added);
        if (others.length === 0) continue;
        ui.print('\n  Not added yet (use "rho model add"):');
        for (const { id } of others) ui.print(`  ${id}`);
      }
    });

  const remove = model
    .command("remove")
    .description("remove a model from the file that rho gives to Pi")
    .argument(
      "[id]",
      "its ID, or <provider>/<id>. Without one, rho shows a list.",
    )
    .option("--provider <name>", "remove a provider, with all its models");
  addApprovalOptions(remove, "don't ask first").action(
    async (
      id: string | undefined,
      options: ApprovalOptions & { provider?: string },
    ) => {
      const providers = await readProviders(file);
      if (options.provider !== undefined && id !== undefined) {
        throw new UserError("Give a model or --provider, not both.");
      }
      const profiles = await listProfiles(libraryDir);
      const removal =
        options.provider === undefined
          ? describeRemoval(
              providers,
              await selectModel(modelRefs(providers), id, ui),
              profiles,
            )
          : describeProviderRemoval(providers, options.provider, profiles);
      const { question, plan } = removal;
      await withApproval(ui, options, async ({ confirm, approve }) => {
        if (!(await confirm(question))) return;
        await approve(plan);
        if (plan.kind === "removeProvider") {
          await removeProvider(file, plan.provider);
          ui.print(`Removed ${plan.provider} and its models`);
        } else {
          const chosen = { provider: plan.provider, id: plan.model };
          await removeModel(file, chosen);
          ui.print(`Removed ${modelTitle(chosen)}`);
        }
        if (plan.unusedHost) {
          ui.print(
            `Existing sandboxes can still reach ${plan.unusedHost}. Run "rho sandbox reset" in a workspace to stop that.`,
          );
        }
        if (plan.removeKeyCommand) {
          ui.print(
            `rho no longer blocks this provider, so delete its API key too: ${plan.removeKeyCommand}`,
          );
        }
      });
    },
  );
}

/** Refuse to start with a model that needs a key. */
function assertCanStart(
  start: ModelRef,
  before: Provider[],
  { provider, baseUrl, needsKey }: NewModels,
): void {
  const host =
    before.find(({ name }) => name === start.provider)?.host ??
    networkHost(provider, baseUrl);
  const isNew = start.provider === provider && needsKey;
  if (!isNew && !before.some((item) => item.needsKey && item.host === host)) {
    return;
  }
  throw new UserError(
    `${modelTitle(start)} needs an API key, so Pi can start with it only in projects that list it. Put it first in a profile's list, with "rho profile edit <name> --models".`,
  );
}

/** Say how a project gets models that need a key. */
function explainList(
  { name: provider }: Provider,
  models: { id: string }[],
  /** There is no profile yet to change. */
  isFirst: boolean,
  { print, prompts }: Ui,
): void {
  const names =
    models.length > MANY
      ? [`${provider}/<id>`]
      : models.map(({ id }) => modelName({ provider, id }));
  // With a terminal, the profile's own questions show a list.
  const list = prompts ? "" : ` --models ${names.join(" ")}`;
  print(isFirst ? "To make your first profile:" : "To change a profile:");
  print(`  rho profile ${isFirst ? "create" : "edit"} <name>${list}`);
  print(`  rho init --profile <name>${isFirst ? "" : " --update"}`);
}

function isSame(a: ModelRef, b: ModelRef | undefined): boolean {
  return a.provider === b?.provider && a.id === b.id;
}

/** A provider's models in the file, then the others that its server offers. */
async function compare(
  provider: Provider,
  start: ModelRef | undefined,
  settings: Map<string, ModelSettings>,
  /** False to not ask the server. */
  access: ServerAccess | false,
): Promise<ListedProvider> {
  const { name, baseUrl, host, models, needsKey } = provider;
  const command = keyCommand(provider);
  const note = plainHttpNote(provider);
  let offered: ServerModel[] | undefined;
  let error: string | undefined;
  try {
    if (access) offered = await fetchModels(baseUrl, access);
  } catch (caught) {
    if (!(caught instanceof UserError)) throw caught;
    // Without the key, this is what the server should do.
    const expected = needsKey && caught instanceof NeedsKeyError;
    if (!expected) error = caught.message;
  }
  const ids = offered?.map(({ id }) => id);
  const added = models.map((id) => ({
    id,
    start: isSame({ provider: name, id }, start),
    added: true,
    offered: ids?.includes(id) ?? null,
    images: false,
    ...settings.get(`${name}/${id}`),
  }));
  const others = (offered ?? [])
    .filter(({ id }) => !models.includes(id))
    .map((item) => ({ ...item, start: false, added: false, offered: true }));
  return {
    provider: name,
    baseUrl,
    host,
    ...(error !== undefined && { error }),
    ...(needsKey && { needsKey }),
    ...(command !== undefined && { keyCommand: command }),
    ...(note !== undefined && { keyNote: note }),
    models: [...added, ...others],
  };
}

function notes({ start, offered }: ListedModel): string {
  return [start && "starts with Pi", offered === false && "no longer offered"]
    .filter(Boolean)
    .join(", ");
}

/** Find the model that `text` names, and ask if that isn't clear. */
async function selectModel(
  models: ModelRef[],
  text: string | undefined,
  { prompts }: Ui,
): Promise<ModelRef> {
  if (models.length === 0)
    throw new UserError("There are no models to remove.");
  const found = text === undefined ? models : findModels(models, text);
  const [first] = found;
  if (!first) {
    throw new UserError(
      `There is no model "${text}". Run "rho model list" to see them.`,
    );
  }
  if (text !== undefined && found.length === 1) return first;
  if (!prompts) {
    const names = found.map(({ provider, id }) => `${provider}/${id}`);
    throw new UserError(
      text === undefined
        ? 'Choosing a model needs a terminal. Give an ID from "rho model list" instead.'
        : `Several providers have "${text}". Use one of: ${names.join(", ")}`,
    );
  }
  const chosen = await chooseModel(
    "Which model do you want to remove?",
    found,
    prompts,
  );
  if (!chosen) throw new UserError("No model was chosen.");
  return chosen;
}

/** A full `provider/id` wins, because an ID can contain slashes too. */
function findModels(models: ModelRef[], text: string): ModelRef[] {
  const full = models.find(({ provider, id }) => `${provider}/${id}` === text);
  return full ? [full] : models.filter(({ id }) => id === text);
}

type Removal = Extract<Plan, { kind: "removeModel" | "removeProvider" }>;

/** What to ask before removing a model, and what the removal does. */
function describeRemoval(
  providers: Provider[],
  model: ModelRef,
  profiles: Profile[],
): { question: string; plan: Removal } {
  const left = modelRefs(providers).filter((other) => !isSame(other, model));
  const ownerGoes = !left.some(({ provider }) => provider === model.provider);
  const { effects, ...rest } = effectsOf(
    providers,
    left,
    ownerGoes ? model.provider : undefined,
    profiles,
  );
  if (ownerGoes) {
    effects.unshift(
      `${model.provider} has no other models, so the provider and its settings will go too.`,
    );
  }
  return {
    question: [...effects, `Remove ${modelTitle(model)}?`].join("\n"),
    plan: {
      kind: "removeModel",
      provider: model.provider,
      model: model.id,
      removesProvider: ownerGoes,
      ...rest,
    },
  };
}

function describeProviderRemoval(
  providers: Provider[],
  name: string,
  profiles: Profile[],
): { question: string; plan: Removal } {
  const owner = providers.find((item) => item.name === name);
  if (!owner) {
    throw new UserError(
      `There is no provider "${name}". Run "rho model list" to see them.`,
    );
  }
  const left = modelRefs(providers).filter(({ provider }) => provider !== name);
  const { effects, ...rest } = effectsOf(providers, left, name, profiles);
  const { models } = owner;
  const what =
    models.length > MANY ? `${models.length} models` : models.join(", ");
  return {
    question: [...effects, `Remove ${name}, with ${what || "no models"}?`].join(
      "\n",
    ),
    plan: { kind: "removeProvider", provider: name, models, ...rest },
  };
}

/** What changes if only the models in `left` stay, and `gone` goes. */
function effectsOf(
  providers: Provider[],
  left: ModelRef[],
  gone: string | undefined,
  profiles: Profile[],
) {
  const start = startModel(providers);
  const next = startModel(
    providers.map((item) => ({
      ...item,
      models: left
        .filter(({ provider }) => provider === item.name)
        .map(({ id }) => id),
    })),
  );
  const effects: string[] = [];
  if (left.length === 0) {
    effects.push(
      "No models will be left, so Pi can't start until you add one.",
    );
  } else if (start && !(next && isSame(next, start))) {
    effects.push(
      next
        ? `Pi will start with ${modelTitle(next)} instead.`
        : "Every model that is left needs an API key, so Pi will start only in projects that list one.",
    );
  }
  const affected = affectedProfiles(providers, left, profiles);
  const removed = modelRefs(providers).length - left.length;
  for (const { name, lists, start } of affected) {
    const what = removed === 1 ? "it" : `${lists} of these ${removed} models`;
    effects.push(
      `Profile "${name}" lists ${what}. ${
        start
          ? `Projects with its list will start with ${modelTitle(start)}.`
          : "Projects with its list will have no model left, so Pi can't start in them."
      }`,
    );
  }
  const owner = providers.find(({ name }) => name === gone);
  const others = providers.filter(({ name }) => name !== gone);
  const hostInUse = others.some(({ host }) => host === owner?.host);
  const command = owner && removeKeyCommand(owner);
  const keyInUse = others.some((other) => removeKeyCommand(other) === command);
  return {
    effects,
    modelsLeft: left.length,
    start: next ?? null,
    profiles: affected,
    unusedHost: hostInUse ? undefined : owner?.host,
    removeKeyCommand: keyInUse ? undefined : command,
  };
}

/** The profiles that list a model that isn't in `left`. */
function affectedProfiles(
  providers: Provider[],
  left: ModelRef[],
  profiles: Profile[],
): AffectedProfile[] {
  const kept = new Map(left.map((model) => [modelName(model), model]));
  const removed = modelRefs(providers)
    .map(modelName)
    .filter((name) => !kept.has(name));
  return profiles.flatMap(({ name, models = [] }) => {
    const lists = models.filter((item) => removed.includes(item)).length;
    if (lists === 0) return [];
    const first = models.find((item) => kept.has(item));
    return [{ name, lists, start: kept.get(first ?? "") ?? null }];
  });
}
