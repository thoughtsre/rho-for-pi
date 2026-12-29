import type { Command } from "commander";
import { UserError } from "../core/errors.ts";
import { entryKind } from "../core/files.ts";
import { type Resource, readLibrary } from "../core/library.ts";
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
import { assertGroupName } from "../core/resources.ts";
import { parseSettingArgs } from "../core/settings.ts";
import {
  type ApprovalOptions,
  addApprovalOptions,
  withApproval,
} from "./approval.ts";
import { chooseResources } from "./choose.ts";
import { problemOf } from "./prompts.ts";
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
  json?: true;
}

/** Add `rho profile`, which manages profiles. */
export function addProfileCommand(
  program: Command,
  libraryDir: string,
  ui: Ui,
): void {
  const command = program
    .command("profile")
    .description("manage the sets of resources that projects start from");

  const create = command
    .command("create")
    .description("pick the resources for a new profile")
    .argument("[name]", "such as coding. Without one, rho asks.");
  addChangeOptions(create).action(
    async (given: string | undefined, options: ChangeOptions) => {
      if (given !== undefined) await assertNewProfile(libraryDir, given);
      const library = await readLibrary(libraryDir);
      assertNotEmpty(library);
      if (hasChanges(options) && !options.add) {
        throw new UserError("Say what the new profile picks, with --add.");
      }
      const name = given ?? (await askNewName(libraryDir, ui));
      const empty = { name, resources: [], packages: [], settings: {} };
      await changeAndSave(libraryDir, empty, options, library, ui);
    },
  );

  const edit = command
    .command("edit")
    .description("change a profile. Projects keep their copies.")
    .argument("[name]", NAME);
  addChangeOptions(edit)
    .option("--unset <setting...>", "remove Pi settings from the profile")
    .action(async (given: string | undefined, options: ChangeOptions) => {
      const name = await selectProfile(libraryDir, given, "change", ui);
      const profile = await readProfile(libraryDir, name);
      const library = await readLibrary(libraryDir);
      await changeAndSave(libraryDir, profile, options, library, ui);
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
      const rows = profiles.map(({ name, resources, packages }) => [
        name,
        String(resources.length + packages.length),
      ]);
      for (const line of titledTable(["PROFILE", "RESOURCES"], rows)) {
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

function assertNotEmpty(library: Resource[]): void {
  if (library.length > 0) return;
  throw new UserError(
    'The library is empty, so there is nothing to pick. Add to it with "rho resource add".',
  );
}

/** Stop if the user cancelled the question. */
function saved<T>(answer: T | undefined): T {
  if (answer === undefined) {
    throw new UserError("Cancelled, so nothing was saved.");
  }
  return answer;
}

/** Make the changes in the options. Without any, show the checkboxes. */
async function changeAndSave(
  libraryDir: string,
  profile: Profile,
  options: ChangeOptions,
  library: Resource[],
  ui: Ui,
): Promise<void> {
  if (!hasChanges(options)) {
    await pickAndSave(libraryDir, profile, library, ui);
    return;
  }
  const set = options.set && parseSettingArgs(options.set);
  const changed = changeProfile(profile, { ...options, set }, library);
  await saveProfile(libraryDir, changed);
  report(libraryDir, profile, changed, ui);
}

async function pickAndSave(
  libraryDir: string,
  profile: Profile,
  library: Resource[],
  ui: Ui,
): Promise<void> {
  assertNotEmpty(library);
  if (!ui.prompts) {
    throw new UserError(
      "Picking resources from a list needs a terminal. Without one, name them with --add, or use the other options that --help shows.",
    );
  }
  const before = currentPicks(profile, library);
  const picked = saved(
    await chooseResources(library, before, ui.prompts, findPickProblem),
  );
  const changed = withPicks(profile, picked, library);
  await saveProfile(libraryDir, changed);
  for (const id of missingResources(profile, library)) {
    ui.notify(`Dropped ${id}, because it isn't in the library any more.`);
  }
  report(libraryDir, profile, changed, ui);
}

/** Say what was saved. */
function report(
  libraryDir: string,
  before: Profile,
  after: Profile,
  ui: Ui,
): void {
  for (const { name, version } of before.packages) {
    const now = after.packages.find((item) => item.name === name);
    if (now && now.version !== version) {
      ui.notify(`${name} changed from ${version} to ${now.version}.`);
    }
  }
  ui.print(`Saved profile ${after.name}: ${countPicks(after)}`);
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
    settings: profile.settings,
  };
}
