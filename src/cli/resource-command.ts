import type { Command } from "commander";
import { UserError } from "../core/errors.ts";
import {
  addResources,
  isPackage,
  type Resource,
  readLibrary,
  removeResource,
} from "../core/library.ts";
import { neededVariables, readLocalServer } from "../core/local-servers.ts";
import type { LibraryResource, ListedResource } from "../core/output.ts";
import { assertUnused, listProfiles, usersOf } from "../core/profile.ts";
import { LOCAL_SERVER_TYPE } from "../core/resources.ts";
import { askWhatToAdd } from "./add-questions.ts";
import {
  type ApprovalOptions,
  addApprovalOptions,
  withApproval,
} from "./approval.ts";
import { resourceDetail, rows } from "./choose.ts";
import { titledTable, type Ui } from "./ui.ts";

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

  const add = resource
    .command("add")
    .description("copy resources, or a whole use-case folder, into the library")
    .argument(
      "[source...]",
      "files, folders, or npm:<package>[@<version>]. Without any, rho asks.",
    )
    .option("--use-case <name>", "the group to put them in, such as coding")
    .option(
      "--type <type>",
      "the type, if the path doesn't show it, such as extension or package",
    )
    .option("--name <name>", "with --type mcp and a package: the server's name")
    .option(
      "--keys <variable...>",
      "with --type mcp and a package: the API keys that the server reads",
    )
    .option("--keep-existing", "keep the library's version of changed ones");
  addApprovalOptions(
    add,
    "accept npm's versions and replace changed resources without asking",
  ).action(
    async (
      sources: string[],
      options: ApprovalOptions & {
        useCase?: string;
        type?: string;
        name?: string;
        keys?: string[];
        keepExisting?: true;
      },
    ) => {
      const chosen =
        sources.length > 0
          ? { sources, useCase: options.useCase, type: options.type }
          : await askWhatToAdd(libraryDir, cwd, options, ui.prompts);
      await withApproval(ui, options, async (approval) => {
        const result = await addResources({
          libraryDir,
          cwd,
          ...chosen,
          name: options.name,
          keys: options.keys,
          keepExisting: options.keepExisting,
          ...approval,
        });
        const report = (title: string, lines: string[]) => {
          if (lines.length === 0) return;
          ui.print(`${title}:`);
          for (const line of lines) ui.print(`  ${line}`);
        };
        const withVersion = (id: string) =>
          [id, result.versions.get(id)].filter(Boolean).join(" ");
        report("Added", result.added.map(withVersion));
        report("Replaced", result.replaced.map(withVersion));
        report("Kept the library's version", result.kept);
        report("Already up to date", result.unchanged);
        report("Skipped", result.skipped);
        const { added, replaced, kept, unchanged } = result;
        if ([added, replaced, kept, unchanged].every((ids) => !ids.length)) {
          ui.print("Nothing was added.");
        }
      });
    },
  );

  resource
    .command("list")
    .description("list the library")
    .option("--json", "print JSON")
    .action(async (options: { json?: true }) => {
      const resources = await readLibrary(libraryDir);
      if (options.json) {
        const profiles = await listProfiles(libraryDir);
        const data: ListedResource[] = await Promise.all(
          resources.map(async (item) => {
            const needs = await neededBy(item);
            return {
              ...toJson(item),
              ...(needs && { needs }),
              profiles: usersOf(item, profiles),
            };
          }),
        );
        ui.print(JSON.stringify(data, null, 2));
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

  const remove = resource
    .command("remove")
    .description(
      "remove a resource from the library. Projects keep their copies.",
    )
    .argument(
      "[resource]",
      "its name, such as coding/skills/commit. Without one, rho shows a list.",
    );
  addApprovalOptions(remove, "don't ask first").action(
    async (name: string | undefined, options: ApprovalOptions) => {
      const found = await selectResource(await readLibrary(libraryDir), name);
      const { id } = found;
      await assertUnused(libraryDir, found);
      await withApproval(ui, options, async ({ confirm, approve }) => {
        if (!(await confirm(`Remove ${id} from the library?`))) return;
        await approve({ kind: "removeResource", resource: id });
        await removeResource(libraryDir, found);
        ui.print(`Removed ${id}`);
      });
    },
  );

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

/** The variables that a local MCP server reads. Undefined for anything else. */
async function neededBy(item: Resource): Promise<string[] | undefined> {
  if (isPackage(item) || item.type !== LOCAL_SERVER_TYPE) return undefined;
  try {
    return neededVariables(await readLocalServer(item.path));
  } catch (error) {
    // The user can edit the file. A launch says what is wrong with it.
    if (error instanceof UserError) return undefined;
    throw error;
  }
}

function toJson(item: Resource): LibraryResource {
  const { id, useCase, type, name } = item;
  return isPackage(item)
    ? { id, useCase, type, name, source: item.source }
    : { id, useCase, type, name, scope: item.scope, path: item.path };
}
