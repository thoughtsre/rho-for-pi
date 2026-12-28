import type { Command } from "commander";
import { UserError } from "../core/errors.ts";
import { entryKind } from "../core/files.ts";
import { readLibrary } from "../core/library.ts";
import {
  assertProfileExists,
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
import { chooseResources } from "./choose.ts";
import { confirmer, titledTable, type Ui } from "./ui.ts";

/** Add `rho profile`, which manages profiles. */
export function addProfileCommand(
  program: Command,
  libraryDir: string,
  ui: Ui,
): void {
  const command = program
    .command("profile")
    .description("manage the sets of resources that projects start from");

  command
    .command("create")
    .description("pick the resources for a new profile")
    .argument("<name>", "such as coding")
    .action(async (name: string) => {
      assertGroupName("profile", name);
      if (await entryKind(profileFile(libraryDir, name))) {
        throw new UserError(
          `Profile "${name}" already exists. Use "rho profile edit ${name}" to change it.`,
        );
      }
      const empty = { name, resources: [], packages: [], settings: {} };
      await pickAndSave(libraryDir, empty, ui);
    });

  command
    .command("edit")
    .description("change what a profile picks. Projects keep their copies.")
    .argument("<name>")
    .action(async (name: string) => {
      await pickAndSave(libraryDir, await readProfile(libraryDir, name), ui);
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
    .argument("<name>")
    .option("--json", "print JSON")
    .action(async (name: string, options: { json?: true }) => {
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

  command
    .command("remove")
    .description("remove a profile. Projects keep their copies.")
    .argument("<name>")
    .option("-y, --yes", "don't ask first")
    .action(async (name: string, options: { yes?: true }) => {
      await assertProfileExists(libraryDir, name);
      const confirm = confirmer(ui, options.yes);
      if (!(await confirm(`Remove profile ${name}?`))) return;
      await removeProfile(libraryDir, name);
      ui.print(`Removed ${name}`);
    });
}

async function pickAndSave(
  libraryDir: string,
  profile: Profile,
  ui: Ui,
): Promise<void> {
  const library = await readLibrary(libraryDir);
  if (library.length === 0) {
    throw new UserError(
      'The library is empty, so there is nothing to pick. Add to it with "rho resource add".',
    );
  }
  if (!ui.terminal) {
    throw new UserError("Picking resources needs a terminal.");
  }
  const before = currentPicks(profile, library);
  const picked = await chooseResources(library, before, ui.terminal, (items) =>
    items.length === 0 ? "Pick at least one." : findPickProblem(items),
  );
  if (!picked) throw new UserError("Cancelled, so nothing was saved.");
  const changed = withPicks(profile, picked, library);
  await saveProfile(libraryDir, changed);

  for (const id of missingResources(profile, library)) {
    ui.notify(`Dropped ${id}, because it isn't in the library any more.`);
  }
  for (const { name, version } of profile.packages) {
    const now = changed.packages.find((item) => item.name === name);
    if (now && now.version !== version) {
      ui.notify(`${name} changed from ${version} to ${now.version}.`);
    }
  }
  ui.print(`Saved profile ${profile.name}: ${countPicks(changed)}`);
  ui.print(
    `To change its settings or scopes, edit ${profileFile(libraryDir, profile.name)}`,
  );
}

function countPicks({ resources, packages }: Profile): string {
  const count = resources.length + packages.length;
  return count === 1 ? "1 resource" : `${count} resources`;
}

function toJson(libraryDir: string, profile: Profile) {
  return {
    name: profile.name,
    file: profileFile(libraryDir, profile.name),
    resources: profile.resources,
    packages: profile.packages.map(({ source }) => source),
    settings: profile.settings,
  };
}
