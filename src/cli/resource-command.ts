import type { Command } from "commander";
import { UserError } from "../core/errors.ts";
import {
  addResources,
  isPackage,
  type Resource,
  readLibrary,
  removeResource,
} from "../core/library.ts";
import { assertUnused } from "../core/profile.ts";
import { askWhatToAdd } from "./add-questions.ts";
import { resourceDetail, rows } from "./choose.ts";
import { confirmer, titledTable, type Ui } from "./ui.ts";

/** Add `rho resource`, which manages the library. */
export function addResourceCommand(
  program: Command,
  libraryDir: string,
  cwd: string,
  ui: Ui,
): void {
  const resource = program
    .command("resource")
    .description(
      "manage the skills, packages and other resources for profiles",
    );

  resource
    .command("add")
    .description("copy resources, or a whole use-case folder, into the library")
    .argument(
      "[source...]",
      "files, folders, or npm:<package>@<version>. Without any, rho asks.",
    )
    .option("--use-case <name>", "the group to put them in, such as coding")
    .option("--type <type>", "the type, if the path doesn't show it")
    .option("-y, --yes", "replace changed resources without asking")
    .action(
      async (
        sources: string[],
        options: { useCase?: string; type?: string; yes?: true },
      ) => {
        const chosen =
          sources.length > 0
            ? { sources, useCase: options.useCase, type: options.type }
            : await askWhatToAdd(libraryDir, cwd, options, ui.prompts);
        const result = await addResources({
          libraryDir,
          cwd,
          ...chosen,
          confirm: confirmer(ui, options.yes),
        });
        const report = (title: string, lines: string[]) => {
          if (lines.length === 0) return;
          ui.print(`${title}:`);
          for (const line of lines) ui.print(`  ${line}`);
        };
        report("Added", result.added);
        report("Replaced", result.replaced);
        report("Kept the library's version", result.kept);
        report("Already up to date", result.unchanged);
        report("Skipped", result.skipped);
      },
    );

  resource
    .command("list")
    .description("list the library")
    .option("--json", "print JSON")
    .action(async (options: { json?: true }) => {
      const resources = await readLibrary(libraryDir);
      if (options.json) {
        ui.print(JSON.stringify(resources.map(toJson), null, 2));
        return;
      }
      if (resources.length === 0) {
        ui.print('The library is empty. Add to it with "rho resource add".');
      }
      const rows = resources.map((item) => [item.id, resourceDetail(item)]);
      for (const line of titledTable(["RESOURCE", "DETAILS"], rows)) {
        ui.print(line);
      }
    });

  resource
    .command("remove")
    .description(
      "remove a resource from the library. Projects keep their copies.",
    )
    .argument(
      "[resource]",
      "its name, such as coding/skills/commit. Without one, rho shows a list.",
    )
    .option("-y, --yes", "don't ask first")
    .action(async (name: string | undefined, options: { yes?: true }) => {
      const found = await selectResource(await readLibrary(libraryDir), name);
      const { id } = found;
      await assertUnused(libraryDir, found);
      const confirm = confirmer(ui, options.yes);
      if (!(await confirm(`Remove ${id} from the library?`))) return;
      await removeResource(libraryDir, found);
      ui.print(`Removed ${id}`);
    });

  /** Find a resource by its name, or ask for one. */
  async function selectResource(
    library: Resource[],
    name: string | undefined,
  ): Promise<Resource> {
    if (name !== undefined) {
      const found = library.find(({ id }) => id === name);
      if (found) return found;
      throw new UserError(
        `There is no resource "${name}". Run "rho resource list" to see them.`,
      );
    }
    if (!ui.prompts) {
      throw new UserError(
        'Say which resource to remove. Run "rho resource list" to see them.',
      );
    }
    if (library.length === 0) {
      throw new UserError(
        "The library is empty, so there is nothing to remove.",
      );
    }
    const chosen = await ui.prompts.select({
      message: "Which resource do you want to remove?",
      choices: rows(library, (item) => [item.id, resourceDetail(item)]),
    });
    if (!chosen) throw new UserError("No resource was chosen.");
    return chosen;
  }
}

function toJson(item: Resource) {
  const { id, useCase, type, name } = item;
  return isPackage(item)
    ? { id, useCase, type, name, source: item.source }
    : { id, useCase, type, name, scope: item.scope };
}
