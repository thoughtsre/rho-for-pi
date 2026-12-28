import { homedir } from "node:os";
import { join } from "node:path";
import { UserError } from "../core/errors.ts";
import { assertCanAdd, readLibrary } from "../core/library.ts";
import {
  assertGroupName,
  PACKAGE_TYPE,
  RESOURCE_TYPES,
} from "../core/resources.ts";
import { ask, number, pick, type Terminal } from "./choose.ts";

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
  terminal: Terminal | undefined,
): Promise<WhatToAdd> {
  if (!terminal) {
    throw new UserError(
      "Say what to add: a file, a folder, or npm:<package>@<version>. Without a terminal, rho can't ask.",
    );
  }
  const useCase = options.useCase ?? (await askUseCase(libraryDir, terminal));
  assertGroupName("use-case", useCase);
  const type = options.type ?? (await askType(terminal));
  while (true) {
    const text = answered(
      await ask(terminal, sourcePrompt(type), (line) => line || undefined),
    );
    const found = parseSource(text, type);
    try {
      await assertCanAdd(found.source, { cwd, useCase, type: found.type });
      return { sources: [found.source], useCase, type: found.type };
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      terminal.output.write(`${error.message}\n`);
    }
  }
}

async function askUseCase(
  libraryDir: string,
  terminal: Terminal,
): Promise<string> {
  const library = await readLibrary(libraryDir);
  const useCases = [...new Set(library.map(({ useCase }) => useCase))];
  if (useCases.length > 0) {
    const choices = [...useCases, undefined];
    choices.forEach((name, i) => {
      terminal.output.write(`${number(i)}  ${name ?? "(new use-case)"}\n`);
    });
    const chosen = answered(
      await ask(terminal, `Use-case (1-${choices.length}): `, (text) => {
        const name = pick(choices, text);
        const isNew = Number(text) === choices.length;
        return name || isNew ? { name } : undefined;
      }),
    );
    if (chosen.name) return chosen.name;
  }
  return answered(
    await ask(
      terminal,
      "Name of the new use-case, such as coding: ",
      (name) => {
        try {
          assertGroupName("use-case", name);
          return name;
        } catch (error) {
          terminal.output.write(`${(error as Error).message}\n`);
          return undefined;
        }
      },
    ),
  );
}

async function askType(terminal: Terminal): Promise<string> {
  const width = Math.max(...RESOURCE_TYPES.map(({ name }) => name.length));
  RESOURCE_TYPES.forEach(({ name, shape }, i) => {
    const what =
      name === "extension" ? `a published package, or ${shape}` : shape;
    terminal.output.write(`${number(i)}  ${name.padEnd(width)}  ${what}\n`);
  });
  const type = await ask(
    terminal,
    `Type (1-${RESOURCE_TYPES.length}): `,
    (text) =>
      pick([...RESOURCE_TYPES], text) ??
      RESOURCE_TYPES.find(({ name }) => name === text),
  );
  return answered(type).name;
}

function sourcePrompt(type: string): string {
  const name = "Package and version, such as @scope/name@1.2.3";
  if (type === PACKAGE_TYPE) return `${name}: `;
  return type === "extension"
    ? `${name}, or a path: `
    : `Path of the ${type}: `;
}

/** An extension can be a published package, which is a type of its own. */
function parseSource(
  text: string,
  type: string,
): { source: string; type: string } {
  const isPackage =
    type === PACKAGE_TYPE ||
    (type === "extension" && /^(npm:|@|[^/~.\s][^/\s]*@)/.test(text));
  if (!isPackage) return { source: parsePath(text), type };
  const source = text.startsWith("npm:") ? text : `npm:${text}`;
  return { source, type: PACKAGE_TYPE };
}

/** Undo what a shell would: quotes, escaped spaces and `~`. */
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
