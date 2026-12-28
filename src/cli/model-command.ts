import type { Command } from "commander";
import { UserError } from "../core/errors.ts";
import {
  fetchModels,
  type ServerAccess,
  type ServerModel,
} from "../core/model-server.ts";
import {
  addModels,
  type ModelRef,
  type NewModels,
  type Provider,
  readProviders,
  removeModel,
} from "../core/models.ts";
import { chooseModel, modelTitle } from "./choose.ts";
import {
  type AddModelOptions,
  addModelOptions,
  modelsFromOptions,
} from "./model-options.ts";
import { askModels } from "./model-questions.ts";
import { confirmer, table, type Ui } from "./ui.ts";

/** Add `rho model`, which manages models.json. */
export function addModelCommand(
  program: Command,
  file: string,
  ui: Ui,
  access: ServerAccess = {},
): void {
  const model = program
    .command("model")
    .description("manage the models that Pi can use");

  const add = model
    .command("add")
    .description("connect to a model server, and choose which models to add")
    .argument("[id...]", "the models to add. Without any, rho asks.");
  addModelOptions(add).action(
    async (ids: string[], options: AddModelOptions) => {
      const { prompts, busy } = ui;
      const before = await readProviders(file);
      let answers: NewModels;
      if (ids.length > 0 || Object.keys(options).length > 0) {
        answers = await modelsFromOptions(before, ids, options, ui, access);
      } else if (prompts) {
        answers = await askModels(before, prompts, busy);
      } else {
        throw new UserError(
          "Choosing models from a list needs a terminal. Without one, give their IDs and the options that --help shows.",
        );
      }
      const { provider, models, start } = answers;
      const current = modelRefs(before)[0];
      const moved = start && !isSame(start, current);
      if (models.length === 0 && !moved) {
        ui.print("Nothing changed.");
        return;
      }
      await addModels(file, { ...answers, start: moved ? start : undefined });
      for (const { id } of models) {
        ui.print(`Added ${modelTitle({ provider, id })}`);
      }
      const first = modelRefs(await readProviders(file))[0];
      if (first) ui.print(`Pi starts with ${modelTitle(first)}`);
      ui.print(`Saved ${file}. This applies at the next launch.`);
    },
  );

  model
    .command("list")
    .description("list the models, and compare them with what servers offer")
    .option("--json", "print JSON")
    .action(async ({ json }: { json?: true }) => {
      const providers = await readProviders(file);
      const start = modelRefs(providers)[0];
      const compareAll = () =>
        Promise.all(
          providers.map((provider) => compare(provider, start, access)),
        );
      const compared = json
        ? await compareAll()
        : await ui.busy("Asking the servers for their models", compareAll);
      if (json) {
        ui.print(JSON.stringify(compared, null, 2));
        return;
      }
      if (providers.length === 0) {
        ui.print('No models yet. Add one with "rho model add".');
      }
      for (const { provider, baseUrl, error, models } of compared) {
        ui.print(`${provider}  ${baseUrl}`);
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

  model
    .command("remove")
    .description("remove a model from the file that rho gives to Pi")
    .argument(
      "[id]",
      "its ID, or <provider>/<id>. Without one, rho shows a list.",
    )
    .option("-y, --yes", "don't ask first")
    .action(async (id: string | undefined, { yes }: { yes?: true }) => {
      const providers = await readProviders(file);
      const chosen = await selectModel(modelRefs(providers), id, ui);
      const { question, unusedHost } = describeRemoval(providers, chosen);
      if (!(await confirmer(ui, yes)(question))) return;
      await removeModel(file, chosen);
      ui.print(`Removed ${modelTitle(chosen)}`);
      if (unusedHost) {
        ui.print(
          `Existing sandboxes can still reach ${unusedHost}. Run "rho sandbox reset" in a workspace to stop that.`,
        );
      }
    });
}

function modelRefs(providers: Provider[]): ModelRef[] {
  return providers.flatMap(({ name, models }) =>
    models.map((id) => ({ provider: name, id })),
  );
}

function isSame(a: ModelRef, b: ModelRef | undefined): boolean {
  return a.provider === b?.provider && a.id === b.id;
}

interface ListedModel {
  id: string;
  /** Whether Pi starts with it. */
  start: boolean;
  /** Whether it is in models.json. */
  added: boolean;
  /** Null if the server didn't say. */
  offered: boolean | null;
}

/** A provider's models in the file, then the others that its server offers. */
async function compare(
  { name, baseUrl, models }: Provider,
  start: ModelRef | undefined,
  access: ServerAccess,
): Promise<{
  provider: string;
  baseUrl: string;
  error?: string;
  models: ListedModel[];
}> {
  let offered: ServerModel[] | undefined;
  let error: string | undefined;
  try {
    offered = await fetchModels(baseUrl, access);
  } catch (caught) {
    if (!(caught instanceof UserError)) throw caught;
    error = caught.message;
  }
  const ids = offered?.map(({ id }) => id);
  const added = models.map((id) => ({
    id,
    start: isSame({ provider: name, id }, start),
    added: true,
    offered: ids?.includes(id) ?? null,
  }));
  const others = (ids ?? [])
    .filter((id) => !models.includes(id))
    .map((id) => ({ id, start: false, added: false, offered: true }));
  return {
    provider: name,
    baseUrl,
    ...(error !== undefined && { error }),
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

/** What to ask before removing a model, and an address that nothing needs. */
function describeRemoval(
  providers: Provider[],
  model: ModelRef,
): { question: string; unusedHost: string | undefined } {
  const all = modelRefs(providers);
  const left = all.filter((other) => !isSame(other, model));
  const owner = providers.find(({ name }) => name === model.provider);
  const ownerGoes = !left.some(({ provider }) => provider === model.provider);
  const next = left[0];
  const effects: string[] = [];
  if (ownerGoes) {
    effects.push(
      `${model.provider} has no other models, so the provider and its settings will go too.`,
    );
  }
  if (!next) {
    effects.push(
      "No models will be left, so Pi can't start until you add one.",
    );
  } else if (isSame(model, all[0])) {
    effects.push(`Pi will start with ${modelTitle(next)} instead.`);
  }
  const hostInUse = providers.some(
    ({ name, host }) => name !== model.provider && host === owner?.host,
  );
  return {
    question: [...effects, `Remove ${modelTitle(model)}?`].join("\n"),
    unusedHost: ownerGoes && !hostInUse ? owner?.host : undefined,
  };
}
