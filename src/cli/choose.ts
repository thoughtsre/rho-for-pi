import type { ApplyMode } from "../core/apply.ts";
import { UserError } from "../core/errors.ts";
import type { InitQuestions } from "../core/init.ts";
import { isPackage, type Resource } from "../core/library.ts";
import type { ModelRef } from "../core/models.ts";
import type { Profile } from "../core/profile.ts";
import type { Project } from "../core/project.ts";
import type { Session } from "../core/sessions.ts";
import type { Choice, Prompts } from "./prompts.ts";
import { table, type Ui } from "./ui.ts";

/** One choice for each item, with its columns lined up. */
export function rows<T>(
  items: T[],
  columns: (item: T) => string[],
): Choice<T>[] {
  const labels = table(items.map(columns));
  return items.map((value, i) => ({ value, label: labels[i] ?? "" }));
}

// Each `choose` function resolves to undefined if the user cancels.

export function chooseProject(
  projects: Project[],
  prompts: Prompts,
): Promise<Project | undefined> {
  return prompts.select({
    message: "Which project?",
    choices: rows(projects, ({ id, folder }) => [id, folder]),
  });
}

export function chooseSession(
  sessions: Session[],
  prompts: Prompts,
): Promise<Session | undefined> {
  return prompts.select({
    message: "Which session?",
    choices: rows(sessions, (session) => [
      localTime(session.modified),
      sessionTitle(session),
    ]),
  });
}

export function chooseModel(
  message: string,
  models: ModelRef[],
  prompts: Prompts,
): Promise<ModelRef | undefined> {
  return prompts.select({
    message,
    choices: models.map((value) => ({ value, label: modelTitle(value) })),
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

/** Ask which profile to apply. Resolves to null for no profile. */
export function chooseProfile(
  profiles: Profile[],
  current: string | undefined,
  prompts: Prompts,
): Promise<Profile | null | undefined> {
  return prompts.select<Profile | null>({
    message: "Which profile?",
    choices: rows([...profiles, null], (profile) => [
      profile?.name ?? "none",
      profile && profile.name === current ? "(applied last)" : "",
    ]),
    initial: profiles.find(({ name }) => name === current),
  });
}

/** Ask how to apply a profile to a project that exists already. */
export function chooseMode(prompts: Prompts): Promise<ApplyMode | undefined> {
  prompts.say(
    "This is a project already. Its sandbox, sessions and other files in .pi/ stay.",
  );
  return prompts.select<ApplyMode>({
    message: "How should the profile be applied?",
    choices: rows(["update", "reset"], (mode) => [
      mode,
      mode === "update"
        ? "add the profile's resources, and keep the project's others"
        : "replace all the project's resources and settings",
    ]),
  });
}

/** The questions of `rho init`. Undefined if there is no terminal. */
export function initQuestions({ prompts }: Ui): InitQuestions | undefined {
  if (!prompts) return undefined;
  const cancelled = () => new UserError("Cancelled, so nothing changed.");
  return {
    async profile(profiles, current) {
      const profile = await chooseProfile(profiles, current, prompts);
      if (profile === undefined) throw cancelled();
      return profile ?? undefined;
    },
    async mode() {
      const mode = await chooseMode(prompts);
      if (!mode) throw cancelled();
      return mode;
    },
  };
}

/**
 * Ask which resources to pick, starting from `picked`. `findProblem` can refuse
 * a choice, and then the user changes it.
 */
export async function chooseResources(
  resources: Resource[],
  picked: Resource[],
  prompts: Prompts,
  findProblem: (picked: Resource[]) => string | undefined,
): Promise<Resource[] | undefined> {
  let initial = picked;
  while (true) {
    const chosen = await prompts.selectMany({
      message:
        "Which resources? Space on a use-case picks all of it. Pick none for plain Pi.",
      choices: resources.map((value) => ({
        value,
        label: label(value),
        group: value.useCase,
      })),
      initial,
      optional: true,
    });
    const problem = chosen && findProblem(chosen);
    if (!problem) return chosen;
    prompts.say(problem);
    initial = chosen;
  }
}

/** A resource without its use-case, such as `skills/commit`. */
function label(item: Resource): string {
  const path = item.id.slice(item.useCase.length + 1);
  const detail = resourceDetail(item);
  return detail ? `${path}  (${detail})` : path;
}

/** A package's version, or whether a file is repo-level. */
export function resourceDetail(item: Resource): string {
  if (isPackage(item)) return item.version;
  return item.scope === "repo" ? "repo-level" : "";
}
