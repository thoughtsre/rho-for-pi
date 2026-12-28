import { type Choice, findProblem, type Prompts } from "./prompts.ts";
import type { Ui } from "./ui.ts";

/** Accept what a question starts with. */
export const ENTER = Symbol("Enter");

/**
 * An answer to one question: the label of a choice, all the labels to pick, the
 * text to type, or yes or no. A label can leave out its later columns. The name
 * of a group stands for everything in it.
 */
export type Answer = string | string[] | boolean | typeof ENTER;

interface Question {
  message: string;
  /** The labels to choose from. */
  choices?: string[];
  /** The label, labels, text or answer that it starts with. */
  initial?: unknown;
}

/**
 * Answers questions like a user who then presses Ctrl+C. Without any answers,
 * not even an empty list, there is no terminal.
 */
export function fakeUi(answers?: Answer[], input = "") {
  const asked: Question[] = [];
  const said: string[] = [];
  const printed: string[] = [];
  const notified: string[] = [];
  const busy: string[] = [];
  const left = [...(answers ?? [])];

  const prompts: Prompts = {
    say: (text) => said.push(text),
    async select({ message, choices, initial }) {
      const start = choices.find(({ value }) => value === initial);
      asked.push({
        message,
        choices: labels(choices),
        initial: (start ?? choices[0])?.label,
      });
      const answer = left.shift();
      if (answer === undefined) return undefined;
      if (answer === ENTER) return (start ?? choices[0])?.value;
      const found = matching(choices, answer);
      if (found.length !== 1) throw wrong(message, answer);
      return found[0]?.value;
    },
    async selectMany({ message, choices, initial = [], optional }) {
      const before = choices.filter(({ value }) => initial.includes(value));
      asked.push({
        message,
        choices: labels(choices),
        initial: labels(before),
      });
      const answer = left.shift();
      if (answer === undefined) return undefined;
      if (answer !== ENTER && !Array.isArray(answer)) {
        throw wrong(message, answer);
      }
      const picked = new Set(answer === ENTER ? before : []);
      for (const name of answer === ENTER ? [] : answer) {
        const found = matching(choices, name);
        if (found.length === 0) throw wrong(message, name);
        for (const choice of found) picked.add(choice);
      }
      if (picked.size === 0 && !optional) throw wrong(message, "nothing");
      return choices
        .filter((choice) => picked.has(choice))
        .map(({ value }) => value);
    },
    async text(question) {
      const { message, initial } = question;
      asked.push({ message, initial });
      while (true) {
        const answer = left.shift();
        if (answer === undefined) return undefined;
        const typed = answer === ENTER ? (initial ?? "") : answer;
        if (typeof typed !== "string") throw wrong(message, answer);
        const problem = await findProblem(question, typed);
        if (!problem) return typed.trim();
        said.push(problem);
      }
    },
    async confirm(message, initial = false) {
      asked.push({ message, initial });
      const answer = left.shift();
      if (answer === undefined) return undefined;
      if (answer === ENTER) return initial;
      if (typeof answer !== "boolean") throw wrong(message, answer);
      return answer;
    },
  };

  const ui: Ui = {
    print: (line) => printed.push(line),
    notify: (line) => notified.push(line),
    busy: (message, work) => {
      busy.push(message);
      return work();
    },
    input: async () => input,
    prompts: answers && prompts,
  };
  return { ui, asked, said, printed, notified, busy, left };
}

function labels(choices: Choice<unknown>[]): string[] {
  return choices.map(({ label }) => label);
}

function matching<T extends Choice<unknown> & { group?: string }>(
  choices: T[],
  answer: Answer,
): T[] {
  return choices.filter(
    ({ label, group }) =>
      label === answer ||
      group === answer ||
      label.startsWith(`${String(answer)} `),
  );
}

/** Not a UserError, so that a test can't take it for a message to the user. */
function wrong(message: string, answer: unknown): Error {
  return new Error(`"${message}" can't be answered with ${String(answer)}`);
}
