import { type Command, Option } from "commander";
import { UserError } from "../core/errors.ts";
import { entryKind } from "../core/files.ts";
import { type Resource, readLibrary } from "../core/library.ts";
import { whyListed } from "../core/model-keys.ts";
import {
  type ModelRef,
  modelName,
  modelRefs,
  needsList,
  type Provider,
  readProviders,
} from "../core/models.ts";
import type { ListedProfile } from "../core/output.ts";
import {
  assertProfileExists,
  changeProfile,
  currentPicks,
  findPickProblem,
  listProfiles,
  missingResources,
  type Profile,
  profileFile,
  readProfile,
  removeProfile,
  saveProfile,
  withPicks,
} from "../core/profile.ts";
import { assertUsableServers, serverProblem } from "../core/remote-servers.ts";
import { assertGroupName } from "../core/resources.ts";
import type { RegisteredServer, Sandboxes } from "../core/sandbox.ts";
import { readServiceKeys, type ServiceKey } from "../core/service-keys.ts";
import { parseEnvArgs, type Services, servicesOf } from "../core/services.ts";
import { parseSettingArgs } from "../core/settings.ts";
import {
  type ApprovalOptions,
  addApprovalOptions,
  withApproval,
} from "./approval.ts";
import { chooseModel, chooseResources, modelTitle, rows } from "./choose.ts";
import { type Prompts, problemOf } from "./prompts.ts";
import { titledTable, type Ui } from "./ui.ts";

const NAME = "its name. Without one, rho shows a list.";

/** The options that change a profile without the checkboxes. */
interface ChangeOptions {
  add?: string[];
  remove?: string[];
  repoLevel?: string[];
  userLevel?: string[];
  set?: string[];
  unset?: string[];
  models?: string[];
  defaultModels?: true;
  /** False for --no-keys. */
  keys?: string[] | false;
  env?: string[];
  unsetEnv?: string[];
  /** False for --no-mcp-servers. */
  mcpServers?: string[] | false;
  json?: true;
}

/** Where the settings are. */
interface Places {
  libraryDir: string;
  modelsFile: string;
  /** Undefined in the wizard, where Pi can't see which keys there are. */
  keysFile?: string | undefined;
  /** Undefined in the wizard too. */
  sandboxes?: Sandboxes | undefined;
}

/** Add `rho profile`, which manages profiles. */
export function addProfileCommand(
  program: Command,
  places: Places,
  ui: Ui,
): void {
  const { libraryDir } = places;
  const command = program
    .command("profile")
    .description("manage the sets of resources that projects start from");

  const create = command
    .command("create")
    .description("make a profile, and pick its resources and models")
    .argument("[name]", "such as coding. Without one, rho asks.");
  addChangeOptions(create).action(
    async (given: string | undefined, options: ChangeOptions) => {
      if (given !== undefined) await assertNewProfile(libraryDir, given);
      const library = await readLibrary(libraryDir);
      const name = given ?? (await askNewName(libraryDir, ui));
      const empty = { name, resources: [], packages: [], settings: {} };
      // A name is enough, so there is nothing to ask without a terminal.
      if (hasChanges(options) || !ui.prompts) {
        await changeAndSave(places, empty, options, library, ui);
      } else {
        await pickAndSave(places, empty, library, ui);
      }
    },
  );

  const edit = command
    .command("edit")
    .description("change a profile. Projects keep their copies.")
    .argument("[name]", NAME);
  addChangeOptions(edit)
    .option("--unset <setting...>", "remove Pi settings from the profile")
    .addOption(
      new Option(
        "--default-models",
        "remove the list of models, which allows every model that needs no API key",
      ).conflicts("models"),
    )
    .option("--no-keys", "remove the list of keys")
    .option("--unset-env <name...>", "remove variables from the profile")
    .option("--no-mcp-servers", "remove the list of remote MCP servers")
    .action(async (given: string | undefined, options: ChangeOptions) => {
      const name = await selectProfile(libraryDir, given, "change", ui);
      const profile = await readProfile(libraryDir, name);
      const library = await readLibrary(libraryDir);
      if (hasChanges(options)) {
        await changeAndSave(places, profile, options, library, ui);
      } else {
        await pickAndSave(places, profile, library, ui);
      }
    });

  command
    .command("list")
    .description("list profiles")
    .option("--json", "print JSON")
    .action(async (options: { json?: true }) => {
      const profiles = await listProfiles(libraryDir);
      if (options.json) {
        const data = profiles.map((item) => toJson(libraryDir, item));
        ui.print(JSON.stringify(data, null, 2));
        return;
      }
      if (profiles.length === 0) {
        ui.print('No profiles yet. Use "rho profile create" to add one.');
      }
      const rows = profiles.map(({ name, resources, packages, models }) => [
        name,
        String(resources.length + packages.length),
        models?.join(", ") ?? "",
      ]);
      const titles = ["PROFILE", "RESOURCES", "MODELS"];
      for (const line of titledTable(titles, rows)) {
        ui.print(line);
      }
    });

  command
    .command("show")
    .description("show a profile, and where its file is")
    .argument("[name]", NAME)
    .option("--json", "print JSON")
    .action(async (given: string | undefined, options: { json?: true }) => {
      const name = await selectProfile(libraryDir, given, "see", ui);
      const profile = await readProfile(libraryDir, name);
      if (options.json) {
        ui.print(JSON.stringify(toJson(libraryDir, profile), null, 2));
        return;
      }
      const missing = missingResources(profile, await readLibrary(libraryDir));
      const rows = [
        ...profile.resources.map(({ resource, scope }) => [
          resource,
          `${scope}-level${missing.includes(resource) ? ", not in the library" : ""}`,
        ]),
        ...profile.packages.map((item) => [item.name, item.version]),
      ];
      for (const line of titledTable(["RESOURCE", "DETAILS"], rows)) {
        ui.print(line);
      }
      ui.print(`Models: ${describeModels(profile.models)}`);
      for (const line of describeServices(profile)) ui.print(line);
      ui.print(`Settings: ${JSON.stringify(profile.settings)}`);
      ui.print(`File: ${profileFile(libraryDir, name)}`);
    });

  const remove = command
    .command("remove")
    .description("remove a profile. Projects keep their copies.")
    .argument("[name]", NAME);
  addApprovalOptions(remove, "don't ask first").action(
    async (given: string | undefined, options: ApprovalOptions) => {
      const name = await selectProfile(libraryDir, given, "remove", ui);
      await assertProfileExists(libraryDir, name);
      await withApproval(ui, options, async ({ confirm, approve }) => {
        if (!(await confirm(`Remove profile ${name}?`))) return;
        await approve({ kind: "removeProfile", profile: name });
        await removeProfile(libraryDir, name);
        ui.print(`Removed ${name}`);
      });
    },
  );
}

function addChangeOptions(command: Command): Command {
  return command
    .option(
      "--add <name...>",
      "pick resources or whole use-cases, named as in the library's list",
    )
    .option("--remove <name...>", "leave out resources or whole use-cases")
    .option("--repo-level <name...>", "put these in the repo's own .pi/")
    .option("--user-level <name...>", "keep these out of the repo")
    .option(
      "--set <setting=value...>",
      "set Pi settings, such as defaultThinkingLevel=high",
    )
    .option(
      "--models <provider/id...>",
      "allow only these models, and start Pi with the first",
    )
    .option(
      "--keys <name...>",
      "let its projects use only these API keys, named by their variables",
    )
    .option(
      "--env <name=value...>",
      "set variables for Pi, such as LOG_LEVEL=debug",
    )
    .option(
      "--mcp-servers <name...>",
      "let its projects use only these remote MCP servers from sbx",
    )
    .option("--json", "print an error as JSON");
}

function hasChanges({ json: _json, ...options }: ChangeOptions): boolean {
  return Object.keys(options).length > 0;
}

async function assertNewProfile(
  libraryDir: string,
  name: string,
): Promise<void> {
  assertGroupName("profile", name);
  if (await entryKind(profileFile(libraryDir, name))) {
    throw new UserError(
      `Profile "${name}" already exists. Use "rho profile edit ${name}" to change it.`,
    );
  }
}

/** The name that was given, or the one that the user chooses. */
async function selectProfile(
  libraryDir: string,
  given: string | undefined,
  verb: string,
  { prompts }: Ui,
): Promise<string> {
  if (given !== undefined) return given;
  if (!prompts) {
    throw new UserError(
      `Say which profile to ${verb}. Run "rho profile list" to see them.`,
    );
  }
  const profiles = await listProfiles(libraryDir);
  if (profiles.length === 0) {
    throw new UserError(
      'There are no profiles yet. Use "rho profile create" to add one.',
    );
  }
  const chosen = await prompts.select({
    message: `Which profile do you want to ${verb}?`,
    choices: profiles.map(({ name }) => ({ value: name, label: name })),
  });
  if (chosen === undefined) throw new UserError("No profile was chosen.");
  return chosen;
}

async function askNewName(
  libraryDir: string,
  { prompts }: Ui,
): Promise<string> {
  if (!prompts) {
    throw new UserError(
      'Give the new profile a name, such as "rho profile create coding".',
    );
  }
  return saved(
    await prompts.text({
      message: "Name of the new profile",
      example: "coding",
      validate: (text) => problemOf(() => assertNewProfile(libraryDir, text)),
    }),
  );
}

/** Stop if the user cancelled the question. */
function saved<T>(answer: T | undefined): T {
  if (answer === undefined) {
    throw new UserError("Cancelled, so nothing was saved.");
  }
  return answer;
}

/** What `rho profile show` and `rho project show` say about a list of models. */
export function describeModels(models: string[] | undefined): string {
  return models?.join(", ") ?? "every model that needs no API key";
}

/** What those commands say about keys, variables and servers, if there are any. */
export function describeServices({
  keys,
  env,
  mcpServers,
}: Services): string[] {
  const variables = Object.entries(env ?? {}).map(
    ([name, value]) => `${name}=${value}`,
  );
  return [
    ...(keys ? [`Keys: ${keys.join(", ")}`] : []),
    ...(env ? [`Variables: ${variables.join(", ")}`] : []),
    ...(mcpServers ? [`Remote MCP servers: ${mcpServers.join(", ")}`] : []),
  ];
}

/** The keys that rho has. Undefined if it can't know. */
async function findServiceKeys({
  keysFile,
}: Places): Promise<ServiceKey[] | undefined> {
  return keysFile === undefined ? undefined : readServiceKeys(keysFile);
}

/** Whether the lists should ask for models too, and not only for resources. */
async function asksForModels(
  { modelsFile }: Places,
  profile: Profile,
): Promise<boolean> {
  if (profile.models) return true;
  const providers = await readProviders(modelsFile);
  return providers.some(
    ({ needsKey, models }) => needsKey && models.length > 0,
  );
}

/** Make the changes in the options. */
async function changeAndSave(
  places: Places,
  profile: Profile,
  options: ChangeOptions,
  library: Resource[],
  ui: Ui,
): Promise<void> {
  const { libraryDir, modelsFile } = places;
  const providers = await readProviders(modelsFile);
  const known = modelRefs(providers).map(modelName);
  const unknown = options.models?.find((name) => !known.includes(name));
  if (unknown !== undefined) {
    throw new UserError(
      `models.json has no model "${unknown}". ${known.length > 0 ? `Use one of: ${known.join(", ")}` : 'Add it first, with "rho model add"'}.`,
    );
  }
  const serviceKeys = await findServiceKeys(places);
  const keys = options.keys === false ? [] : options.keys;
  const unknownKey = keys?.find(
    (name) => serviceKeys?.some((key) => key.name === name) === false,
  );
  if (unknownKey !== undefined) {
    throw new UserError(
      `rho has no key "${unknownKey}". Add it first, with "rho key add ${unknownKey} --host <host>".`,
    );
  }
  const set = options.set && parseSettingArgs(options.set);
  const env = options.env && parseEnvArgs(options.env);
  const mcpServers = options.mcpServers === false ? [] : options.mcpServers;
  if (mcpServers?.length && places.sandboxes) {
    const registered = await places.sandboxes.registeredServers();
    assertUsableServers(mcpServers, registered);
  }
  const changes = { ...options, set, keys, env, mcpServers };
  const changed = changeProfile(profile, changes, library);
  await saveProfile(libraryDir, changed);
  report(places, profile, changed, providers, serviceKeys, ui);
}

/** Ask with checkboxes what to change. */
async function pickAndSave(
  places: Places,
  profile: Profile,
  library: Resource[],
  ui: Ui,
): Promise<void> {
  const { libraryDir, modelsFile } = places;
  if (!ui.prompts) {
    throw new UserError(
      "Picking resources from a list needs a terminal. Without one, name them with --add or --models, or use the other options that --help shows.",
    );
  }
  const before = currentPicks(profile, library);
  const picked =
    library.length === 0
      ? []
      : saved(
          await chooseResources(library, before, ui.prompts, findPickProblem),
        );
  const providers = await readProviders(modelsFile);
  const models = (await asksForModels(places, profile))
    ? await askModelList(providers, profile.models, ui.prompts)
    : profile.models;
  const serviceKeys = await findServiceKeys(places);
  const keys = serviceKeys
    ? await askKeys(serviceKeys, profile.keys, ui.prompts)
    : profile.keys;
  const servers = await findServers(places, ui);
  const mcpServers = servers
    ? await askServers(servers, profile.mcpServers, ui.prompts)
    : profile.mcpServers;
  const changed = {
    ...withPicks(profile, picked, library),
    ...{ models, keys, mcpServers },
  };
  await saveProfile(libraryDir, changed);
  for (const id of missingResources(profile, library)) {
    ui.notify(`Dropped ${id}, because it isn't in the library any more.`);
  }
  const known = modelRefs(providers).map(modelName);
  for (const name of profile.models ?? []) {
    if (known.includes(name)) continue;
    ui.notify(`Dropped ${name}, because it isn't in models.json any more.`);
  }
  for (const name of profile.keys ?? []) {
    if (!serviceKeys || serviceKeys.some((key) => key.name === name)) continue;
    ui.notify(`Dropped ${name}, because rho has no such key any more.`);
  }
  for (const name of profile.mcpServers ?? []) {
    const problem = servers && serverProblem(name, servers);
    if (problem) ui.notify(`Dropped ${name}. ${problem.message}`);
  }
  report(places, profile, changed, providers, serviceKeys, ui);
}

/** The servers in `sbx`. Undefined if rho can't know, which it says. */
async function findServers(
  { sandboxes }: Places,
  ui: Ui,
): Promise<RegisteredServer[] | undefined> {
  if (!sandboxes) return undefined;
  try {
    return await sandboxes.registeredServers();
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    ui.notify(`rho can't list the remote MCP servers. ${error.message}`);
    return undefined;
  }
}

/** Ask which servers a profile's projects may use, if there are any. */
async function askServers(
  registered: RegisteredServer[],
  current: string[] | undefined,
  prompts: Prompts,
): Promise<string[] | undefined> {
  const servers = registered.filter(({ onHost }) => !onHost);
  if (servers.length === 0) return undefined;
  const picked = saved(
    await prompts.selectMany({
      message: "Which remote MCP servers may its projects use?",
      choices: rows(servers, ({ name, status }) => [
        name,
        status === "ready" ? "" : status.replace("-", " "),
      ]),
      initial: servers.filter(({ name }) => current?.includes(name)),
      optional: true,
    }),
  );
  return picked.length > 0 ? picked.map(({ name }) => name) : undefined;
}

/** Ask which keys a profile's projects may use, if there are any. */
async function askKeys(
  serviceKeys: ServiceKey[],
  current: string[] | undefined,
  prompts: Prompts,
): Promise<string[] | undefined> {
  if (serviceKeys.length === 0) return undefined;
  const picked = saved(
    await prompts.selectMany({
      message: "Which API keys may its projects use? Pick none for no keys.",
      choices: rows(serviceKeys, ({ name, hosts }) => [name, hosts.join(", ")]),
      initial: serviceKeys.filter(({ name }) => current?.includes(name)),
      optional: true,
    }),
  );
  return picked.length > 0 ? picked.map(({ name }) => name) : undefined;
}

/**
 * Ask which models a profile's projects may use, and which one Pi starts with.
 * Resolves to undefined for every model that needs no API key.
 */
async function askModelList(
  providers: Provider[],
  current: string[] | undefined,
  prompts: Prompts,
): Promise<string[] | undefined> {
  const all = modelRefs(providers);
  if (all.length === 0) return undefined;
  const keyed = providers.filter(({ needsKey }) => needsKey);
  const isKeyed = ({ provider }: ModelRef) =>
    keyed.some(({ name }) => name === provider);
  const position = (model: ModelRef) =>
    current?.indexOf(modelName(model)) ?? -1;
  // Keep the order that the profile has, because the first one matters.
  const listed = all
    .filter((model) => position(model) !== -1)
    .sort((a, b) => position(a) - position(b));
  const picked = saved(
    await prompts.selectMany({
      message:
        "Which models may its projects use? Pick none to allow every model that needs no API key.",
      choices: rows(all, (model) => [
        modelTitle(model),
        isKeyed(model) ? "needs an API key" : "",
      ]),
      initial: listed,
      optional: true,
    }),
  );
  if (picked.length === 0) return undefined;
  const ordered = [
    ...listed.filter((model) => picked.includes(model)),
    ...picked.filter((model) => !listed.includes(model)),
  ];
  if (ordered.length === 1) return ordered.map(modelName);
  const first = saved(
    await chooseModel("Which model should Pi start with?", ordered, prompts),
  );
  return [first, ...ordered.filter((model) => model !== first)].map(modelName);
}

/** Say what was saved. */
function report(
  { libraryDir }: Places,
  before: Profile,
  after: Profile,
  providers: Provider[],
  serviceKeys: ServiceKey[] | undefined,
  ui: Ui,
): void {
  for (const { name, version } of before.packages) {
    const now = after.packages.find((item) => item.name === name);
    if (now && now.version !== version) {
      ui.notify(`${name} changed from ${version} to ${now.version}.`);
    }
  }
  const added = (after.models ?? []).filter(
    (name) => !before.models?.includes(name),
  );
  const hosts = providers
    .filter(({ needsKey }) => needsKey)
    .filter(({ name, models }) =>
      models.some((id) => added.includes(modelName({ provider: name, id }))),
    )
    .map(({ host }) => host);
  if (hosts.length > 0) {
    ui.notify(
      `Projects with this profile can send prompts and code to ${[...new Set(hosts)].join(" and ")}, and spend money with its API key.`,
    );
  }
  for (const name of after.keys ?? []) {
    if (before.keys?.includes(name)) continue;
    const key = serviceKeys?.find((item) => item.name === name);
    ui.notify(
      `Anything in the sandbox of a project with this profile can use ${name}${key ? ` at ${key.hosts.join(", ")}` : ""}.`,
    );
  }
  for (const name of after.mcpServers ?? []) {
    if (before.mcpServers?.includes(name)) continue;
    ui.notify(
      `Anything in the sandbox of a project with this profile can use the MCP server ${name}, with the login or key that sbx has for it.`,
    );
  }
  ui.print(`Saved profile ${after.name}: ${countPicks(after)}`);
  if (after.models) ui.print(`Models: ${describeModels(after.models)}`);
  for (const line of describeServices(after)) ui.print(line);
  if (after.resources.length + after.packages.length === 0) {
    ui.print(
      `This is plain Pi. To add resources later, use "rho resource add" and "rho profile edit ${after.name}".`,
    );
  }
  if (!after.models && needsList(providers)) {
    const keyed = providers.filter(({ models }) => models.length > 0);
    ui.notify(
      `${whyListed(keyed, true)} This one lists none yet. To choose them: rho profile edit ${after.name} --models <provider/id>`,
    );
  }
  ui.print(
    `To change its settings or scopes, use "rho profile edit ${after.name}" with --set, --unset, --repo-level or --user-level, or edit ${profileFile(libraryDir, after.name)}`,
  );
}

function countPicks({ resources, packages }: Profile): string {
  const count = resources.length + packages.length;
  return count === 1 ? "1 resource" : `${count} resources`;
}

function toJson(libraryDir: string, profile: Profile): ListedProfile {
  return {
    name: profile.name,
    file: profileFile(libraryDir, profile.name),
    resources: profile.resources,
    packages: profile.packages.map(({ source }) => source),
    ...(profile.models && { models: profile.models }),
    ...servicesOf(profile),
    settings: profile.settings,
  };
}
