import { createInterface } from "node:readline";
import type { ApplyMode } from "../core/apply.ts";
import { isPackage, type Resource } from "../core/library.ts";
import type { ModelRef } from "../core/models.ts";
import type { Profile } from "../core/profile.ts";
import type { Project } from "../core/project.ts";
import type { Session } from "../core/sessions.ts";

export interface Terminal {
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
}

/**
 * Ask until `answer` returns something other than undefined. Resolves to
 * undefined if the user cancels with Ctrl+C or Ctrl+D.
 */
export async function ask<T>(
  { input, output }: Terminal,
  prompt: string,
  answer: (text: string) => T | undefined,
): Promise<T | undefined> {
  const lines = createInterface({ input, output });
  lines.setPrompt(prompt);
  let open = true;
  lines.once("close", () => {
    open = false;
  });
  lines.prompt();
  try {
    // The loop also ends on Ctrl+C and Ctrl+D.
    for await (const line of lines) {
      const value = answer(line.trim());
      if (value !== undefined) return value;
      // Lines can still arrive after the input has closed.
      if (open) lines.prompt();
    }
    output.write("\n");
    return undefined;
  } finally {
    lines.close();
  }
}

export function pick<T>(items: T[], text: string): T | undefined {
  return /^\d+$/.test(text) ? items[Number(text) - 1] : undefined;
}

/**
 * The items that a number or range names, such as `3` or `1-3`. Empty if they
 * aren't all on the list, and undefined if the word is neither.
 */
export function pickRange<T>(items: T[], word: string): T[] | undefined {
  const range = /^(\d+)(?:-(\d+))?$/.exec(word);
  if (!range) return undefined;
  const from = Number(range[1]);
  const to = Number(range[2] ?? from);
  if (from < 1 || to > items.length) return [];
  return items.slice(from - 1, to);
}

/** Split an answer such as `1-3, 5` at its spaces and commas. */
export function splitWords(text: string): string[] {
  return text.split(/[\s,]+/).filter(Boolean);
}

/** Ask for a project by number. Resolves to undefined if the user cancels. */
export async function chooseProject(
  projects: Project[],
  terminal: Terminal,
): Promise<Project | undefined> {
  const width = Math.max(...projects.map(({ id }) => id.length));
  projects.forEach(({ id, folder }, i) => {
    terminal.output.write(`${number(i)}  ${id.padEnd(width)}  ${folder}\n`);
  });
  return ask(terminal, `Project (1-${projects.length}): `, (text) =>
    pick(projects, text),
  );
}

/** Ask for a session by number. Resolves to undefined if the user cancels. */
export async function chooseSession(
  sessions: Session[],
  terminal: Terminal,
): Promise<Session | undefined> {
  sessions.forEach((session, i) => {
    const time = localTime(session.modified);
    terminal.output.write(`${number(i)}  ${time}  ${sessionTitle(session)}\n`);
  });
  return ask(terminal, `Session (1-${sessions.length}): `, (text) =>
    pick(sessions, text),
  );
}

/** Ask for a model by number. Resolves to undefined if the user cancels. */
export async function chooseModel(
  models: ModelRef[],
  terminal: Terminal,
): Promise<ModelRef | undefined> {
  listModels(models, terminal);
  return ask(terminal, `Model (1-${models.length}): `, (text) =>
    pick(models, text),
  );
}

export function listModels(models: ModelRef[], { output }: Terminal): void {
  models.forEach(({ id, provider }, i) => {
    output.write(`${number(i)}  ${id}  (${provider})\n`);
  });
}

/** What to call a model when its provider matters. */
export function modelTitle({ id, provider }: ModelRef): string {
  return `${id} (${provider})`;
}

/** What to call a session in a list. */
export function sessionTitle({ name, firstMessage }: Session): string {
  return name ?? firstMessage ?? "(no messages)";
}

/** Such as `2026-01-31 09:05`, in this machine's time zone. */
export function localTime(date: Date): string {
  // Sweden writes dates this way.
  return date.toLocaleString("sv-SE", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

/**
 * Ask for a profile by number. Resolves to null for no profile, and to
 * undefined if the user cancels.
 */
export async function chooseProfile(
  profiles: Profile[],
  current: string | undefined,
  terminal: Terminal,
): Promise<Profile | null | undefined> {
  profiles.forEach(({ name }, i) => {
    const note = name === current ? "  (applied last)" : "";
    terminal.output.write(`${number(i)}  ${name}${note}\n`);
  });
  const prompt = `Profile (1-${profiles.length}, or Enter for none): `;
  return ask(terminal, prompt, (text) => (text ? pick(profiles, text) : null));
}

/** Ask how to apply a profile. Resolves to undefined if the user cancels. */
export async function chooseMode(
  terminal: Terminal,
): Promise<ApplyMode | undefined> {
  terminal.output.write(
    `This is a project already.
  update  add the profile's resources, and keep the project's others
  reset   replace all the project's resources and settings
Both keep the sandbox, its sessions, and other files in .pi/.
`,
  );
  return ask(terminal, "Update or reset? ", (text) => {
    if (/^u(pdate)?$/i.test(text)) return "update";
    return /^r(eset)?$/i.test(text) ? "reset" : undefined;
  });
}

/** Ask a yes/no question. Anything but yes means no. */
export async function confirm(
  question: string,
  terminal: Terminal,
): Promise<boolean> {
  const answer = await ask(terminal, `${question} [y/N] `, (text) =>
    /^y(es)?$/i.test(text),
  );
  return answer ?? false;
}

/**
 * Pick resources by number, range or use-case until the user presses Enter.
 * Resolves to undefined if the user cancels. `findProblem` can refuse a choice.
 */
export async function chooseResources(
  resources: Resource[],
  picked: Resource[],
  terminal: Terminal,
  findProblem: (picked: Resource[]) => string | undefined,
): Promise<Resource[] | undefined> {
  const { output } = terminal;
  const chosen = new Set(picked);
  output.write(resourceList(resources, chosen));
  output.write(
    'Pick by number, range or use-case, such as "1-6 9 shared". Put "-" in front to remove, such as "-3".\n',
  );
  return ask(terminal, "Pick, or press Enter to finish: ", (text) => {
    if (!text) {
      const result = resources.filter((item) => chosen.has(item));
      const problem = findProblem(result);
      if (!problem) return result;
      output.write(`${problem}\n`);
      return undefined;
    }
    const changes = splitWords(text).map((word) => {
      const remove = word.startsWith("-");
      const items = matching(resources, remove ? word.slice(1) : word);
      return { word, remove, items };
    });
    const unknown = changes.filter(({ items }) => items.length === 0);
    if (unknown.length > 0) {
      const names = unknown.map(({ word }) => `"${word}"`).join(", ");
      output.write(`Nothing changed, because the list has no ${names}.\n`);
      return undefined;
    }
    for (const { remove, items } of changes) {
      for (const item of items) {
        if (remove) chosen.delete(item);
        else chosen.add(item);
      }
    }
    output.write(resourceList(resources, chosen));
    return undefined;
  });
}

function matching(resources: Resource[], word: string): Resource[] {
  return (
    pickRange(resources, word) ??
    resources.filter(({ useCase }) => useCase === word)
  );
}

function resourceList(resources: Resource[], chosen: Set<Resource>): string {
  let text = "";
  let useCase: string | undefined;
  resources.forEach((item, i) => {
    if (item.useCase !== useCase) text += `${item.useCase}\n`;
    useCase = item.useCase;
    const mark = chosen.has(item) ? "[x]" : "[ ]";
    text += `${number(i)} ${mark} ${label(item)}\n`;
  });
  return text;
}

/** A resource without its use-case, such as `skills/commit`. */
function label(item: Resource): string {
  const path = item.id.slice(item.useCase.length + 1);
  if (isPackage(item)) return `${path}  ${item.version}`;
  return item.scope === "repo" ? `${path}  (repo-level)` : path;
}

export function number(index: number): string {
  return String(index + 1).padStart(3);
}
