import { homedir } from "node:os";
import { join } from "node:path";
import { UserError } from "../core/errors.ts";
import { assertCanAdd, readLibrary } from "../core/library.ts";
import {
  assertGroupName,
  PACKAGE_TYPE,
  RESOURCE_TYPES,
} from "../core/resources.ts";
import { rows } from "./choose.ts";
import { type Prompts, problemOf } from "./prompts.ts";

interface WhatToAdd {
  sources: string[];
  useCase: string;
  type: string;
}

/** Ask for one resource to add, leaving out what the options already say. */
export async function askWhatToAdd(
  libraryDir: string,
  cwd: string,
  options: { useCase?: string; type?: string },
  prompts: Prompts | undefined,
): Promise<WhatToAdd> {
  if (!prompts) {
    throw new UserError(
      "Say what to add: a file, a folder, or npm:<package>. Without a terminal, rho can't ask.",
    );
  }
  const useCase = options.useCase ?? (await askUseCase(libraryDir, prompts));
  assertGroupName("use-case", useCase);
  const type = options.type ?? (await askType(prompts));
  const text = answered(
    await prompts.text({
      ...sourceQuestion(type),
      validate: (text) =>
        problemOf(() => assertCanAdd(parsePath(text), { cwd, useCase, type })),
    }),
  );
  return { sources: [parsePath(text)], useCase, type };
}

async function askUseCase(
  libraryDir: string,
  prompts: Prompts,
): Promise<string> {
  const library = await readLibrary(libraryDir);
  const useCases = [...new Set(library.map(({ useCase }) => useCase))];
  if (useCases.length > 0) {
    const chosen = answered(
      await prompts.select<{ name?: string }>({
        message: "Which use-case?",
        choices: [
          ...useCases.map((name) => ({ value: { name }, label: name })),
          { value: {}, label: "a new use-case" },
        ],
      }),
    );
    if (chosen.name) return chosen.name;
  }
  return answered(
    await prompts.text({
      message: "Name of the new use-case",
      example: "coding",
      validate: (name) => problemOf(() => assertGroupName("use-case", name)),
    }),
  );
}

async function askType(prompts: Prompts): Promise<string> {
  const type = await prompts.select({
    message: "What type of resource?",
    choices: rows([...RESOURCE_TYPES], ({ name, shape }) => [
      name,
      name === "extension" ? `a published package, or ${shape}` : shape,
    ]),
  });
  return answered(type).name;
}

function sourceQuestion(type: string): { message: string; example: string } {
  const example = "@scope/name";
  if (type === PACKAGE_TYPE) return { message: "Package", example };
  return type === "extension"
    ? { message: "Package, or a path", example }
    : { message: `Path of the ${type}`, example: "~/path/to/it" };
}

/**
 * Undo what a shell would: quotes, escaped spaces and `~`. Leaves the name of a
 * package as it is.
 */
function parsePath(text: string): string {
  const quoted = /^(["'])(.*)\1$/.exec(text);
  const path = quoted?.[2] ?? text.replace(/\\(.)/g, "$1");
  return path === "~" || path.startsWith("~/")
    ? join(homedir(), path.slice(1))
    : path;
}

/** Stop if the user cancelled the question. */
export function answered<T>(answer: T | undefined): T {
  if (answer === undefined) {
    throw new UserError("Cancelled, so nothing was added.");
  }
  return answer;
}
