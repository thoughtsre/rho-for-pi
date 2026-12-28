import type { Readable, Writable } from "node:stream";
import {
  confirm,
  groupMultiselect,
  isCancel,
  log,
  multiselect,
  select,
  text,
  updateSettings,
} from "@clack/prompts";
import { UserError } from "../core/errors.ts";

export interface Choice<T> {
  /** Anything but undefined, which stands for cancelling. */
  value: T;
  label: string;
}

/** What is wrong with an answer, or undefined if nothing is. */
type Problem = string | undefined;

export interface TextQuestion {
  message: string;
  /** An answer to start from, which the user can edit. */
  initial?: string | undefined;
  /** Shown while there is no answer. */
  example?: string;
  /** The user can correct an answer that has a problem. */
  validate?: (text: string) => Problem | Promise<Problem>;
}

/** Ways to ask the user. Each question resolves to undefined if cancelled. */
export interface Prompts {
  select: <T>(question: {
    message: string;
    choices: Choice<T>[];
    /** The choice to start on, instead of the first. */
    initial?: T | undefined;
  }) => Promise<T | undefined>;
  /** Resolves to the picked values, in the order of the list. */
  selectMany: <T>(question: {
    message: string;
    /** If the choices have groups, picking a group picks all of it. */
    choices: (Choice<T> & { group?: string })[];
    /** What is picked at the start. */
    initial?: T[];
    /** Whether the user may pick nothing. */
    optional?: boolean;
  }) => Promise<T[] | undefined>;
  /** Resolves to the answer without spaces around it. It is never empty. */
  text: (question: TextQuestion) => Promise<string | undefined>;
  /** Starts on No, unless `initial` is true. */
  confirm: (
    question: string,
    initial?: boolean,
  ) => Promise<boolean | undefined>;
  /** Show something between questions. */
  say: (text: string) => void;
}

const CTRL_C = "\u0003";
const CTRL_D = "\u0004";
const ESC = "\u001b";

// Clack has no key for Ctrl+D, so it would stop waiting for an answer, and
// Node would exit in the middle of the question.
updateSettings({ aliases: { [CTRL_D]: "cancel" } });

/** Ask with Clack. Only this file knows about that library. */
export function clackPrompts(terminal: {
  input: Readable;
  output: Writable;
}): Prompts {
  const { output } = terminal;
  const say = (message: string) => log.message(message, { output });
  return {
    say,
    async select({ message, choices, initial }) {
      const start = choices.findIndex(({ value }) => value === initial);
      const at = await select({
        ...terminal,
        message,
        options: options(choices),
        initialValue: Math.max(0, start),
      });
      return isCancel(at) ? undefined : choices[at]?.value;
    },
    async selectMany({ message, choices, initial = [], optional = false }) {
      const all = options(choices);
      const question = {
        ...terminal,
        message,
        initialValues: all
          .map(({ value }) => value)
          .filter((at) => initial.some((item) => item === choices[at]?.value)),
        required: !optional,
      };
      const groups = Object.groupBy(
        all,
        ({ value }) => choices[value]?.group ?? "",
      ) as Record<string, typeof all>;
      const picked = choices.some(({ group }) => group)
        ? await groupMultiselect({ ...question, options: groups })
        : await multiselect({ ...question, options: all });
      if (isCancel(picked)) return undefined;
      return choices
        .filter((_, at) => picked.includes(at))
        .map(({ value }) => value);
    },
    async text(question) {
      // Clack ignores every key while it waits for a check, so cancel here.
      const cancel = new AbortController();
      let checking = false;
      const onKey = (_: unknown, { sequence }: { sequence?: string }) => {
        const cancels = [CTRL_C, CTRL_D, ESC].includes(sequence ?? "");
        if (checking && cancels) cancel.abort();
      };
      terminal.input.on("keypress", onKey);
      const answer = await text({
        ...terminal,
        signal: cancel.signal,
        message: question.message,
        ...(question.example && { placeholder: question.example }),
        ...(question.initial && { initialValue: question.initial }),
        async validate(typed) {
          checking = true;
          const problem = await findProblem(question, typed ?? "");
          checking = false;
          // Clack would go on with a question that it has closed already.
          return cancel.signal.aborted ? new Promise(() => {}) : problem;
        },
      });
      terminal.input.off("keypress", onKey);
      return isCancel(answer) ? undefined : answer.trim();
    },
    async confirm(question, initial = false) {
      // Clack redraws the whole question, which fails if it is longer than the
      // window.
      const end = question.lastIndexOf("\n");
      if (end !== -1) say(question.slice(0, end));
      const answer = await confirm({
        ...terminal,
        message: question.slice(end + 1),
        initialValue: initial,
      });
      return isCancel(answer) ? undefined : answer;
    },
  };
}

/** Clack can't tell null from no value, so use positions in the list. */
function options(choices: Choice<unknown>[]) {
  return choices.map(({ label }, at) => ({ value: at, label }));
}

/** What is wrong with an answer to a text question. */
export async function findProblem(
  { validate }: TextQuestion,
  typed: string,
): Promise<Problem> {
  const text = typed.trim();
  return text ? validate?.(text) : "Type an answer, or press Esc to cancel.";
}

/** The message of the UserError that `check` throws, if it does. */
export async function problemOf(check: () => unknown): Promise<Problem> {
  try {
    await check();
    return undefined;
  } catch (error) {
    if (!(error instanceof UserError)) throw error;
    return error.message;
  }
}
