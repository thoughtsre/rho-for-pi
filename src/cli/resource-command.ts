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
            : await askWhatToAdd(libraryDir, cwd, options, ui.terminal);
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
      const rows = resources.map((item) => [item.id, detail(item)]);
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
      "<resource>",
      "its name in the list, such as coding/skills/commit",
    )
    .option("-y, --yes", "don't ask first")
    .action(async (id: string, options: { yes?: true }) => {
      const found = (await readLibrary(libraryDir)).find(
        (item) => item.id === id,
      );
      if (!found) {
        throw new UserError(
          `There is no resource "${id}". Run "rho resource list" to see them.`,
        );
      }
      await assertUnused(libraryDir, found);
      const confirm = confirmer(ui, options.yes);
      if (!(await confirm(`Remove ${id} from the library?`))) return;
      await removeResource(libraryDir, found);
      ui.print(`Removed ${id}`);
    });
}

function detail(item: Resource): string {
  if (isPackage(item)) return item.version;
  return item.scope === "repo" ? "repo-level" : "";
}

function toJson(item: Resource) {
  const { id, useCase, type, name } = item;
  return isPackage(item)
    ? { id, useCase, type, name, source: item.source }
    : { id, useCase, type, name, scope: item.scope };
}
