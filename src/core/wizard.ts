import { randomUUID } from "node:crypto";
import {
  link,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { setTimeout } from "node:timers/promises";
import {
  assertReadable,
  type FileDiff,
  type Review,
  readSettings,
  reviewDraft,
  writeSettings,
} from "./draft.ts";
import type { Change } from "./draft-changes.ts";
import { errorCode, UserError } from "./errors.ts";
import { entryKind, type FileTree } from "./files.ts";
import { isObject, readJson } from "./json.ts";
import { assertMounts } from "./launch.ts";
import { type ModelSelection, readSelection } from "./models.ts";
import { WIZARD_SANDBOX as SANDBOX } from "./names.ts";
import { storagePaths } from "./paths.ts";
import { type Copy, PI_FOLDER, type Sandboxes } from "./sandbox.ts";
import { readServiceKeys } from "./service-keys.ts";
import { oneLine } from "./text.ts";
import { wizardPrompt } from "./wizard-prompt.ts";
import { assertSafeToMount } from "./workspace.ts";

/** Where things go in the sandbox. */
const RHO = "/home/agent/rho";
const WORK = "/home/agent/work";
const PROMPT = "/home/agent/rho-prompt.txt";
/** This folder is on the PATH of Pi's shell. */
const COMMAND = "/home/agent/.local/bin/rho";

/** What the user decided about the changes. */
export type Decision = "save" | "discard" | "keep";

export interface WizardOptions {
  home: string;
  /** The program that Pi runs as `rho`, in rho's own code. */
  entry: string;
  /** The help of its commands. */
  help: string;
  sandboxes: Sandboxes;
  notify: (message: string) => void;
  confirm: (question: string) => Promise<boolean>;
  /**
   * Show the changes, and ask what to do with them. Without it, the draft waits
   * for `reviewWizard`.
   */
  decide?:
    | ((review: Pick<Review, "changes" | "diff">) => Promise<Decision>)
    | undefined;
}

export interface WizardResult {
  outcome: "unchanged" | "saved" | "discarded" | "waiting";
  /** Pi's exit code. */
  code: number;
}

/** Let Pi change a draft of the user's settings, then have the user review it. */
export async function wizard(options: WizardOptions): Promise<WizardResult> {
  const { home, notify, decide } = options;
  await assertReadable(home);
  // Without a list, these are the models that need no API key.
  const models = await readSelection(storagePaths(home).modelsFile);
  const places = await findPlaces(home);
  const { draftHome } = places;
  const unlock = await lock(places.lockFile);
  try {
    await assertSafeToMount(draftHome, home);
    if (!(await clearEarlier(places, options))) {
      throw new UserError(
        `The earlier draft is still in ${draftHome}. Nothing changed.`,
      );
    }
    const before = await readSettings(home);
    const code = await runInSandbox(places, before, models, options);
    try {
      const outcome = await reviewDraft(
        { home, draftHome, sandboxes: options.sandboxes },
        before,
        async ({ changes, diff, save }) => {
          if (changes.length === 0) return "unchanged";
          if (!decide) return "waiting";
          const decision = await decide({ changes, diff });
          if (decision === "keep") throw new UserError("Nothing was saved.");
          if (decision === "discard") return "discarded";
          await save();
          return "saved";
        },
      );
      if (outcome !== "waiting") await removeDraft(places);
      return { outcome, code };
    } catch (error) {
      notify(
        `The draft is still in ${draftHome}. The next wizard asks before it discards it.`,
      );
      throw error;
    }
  } finally {
    await unlock();
  }
}

interface Places {
  /** The draft, in the place of a home folder. The only thing Pi can see. */
  draftHome: string;
  /**
   * The settings as they were, in the same way. It exists only once the draft
   * is complete.
   */
  beforeHome: string;
  /** Has the process ID of the wizard that is open. */
  lockFile: string;
}

async function findPlaces(home: string): Promise<Places> {
  const cache = join(home, ".cache", "rho");
  await mkdir(cache, { recursive: true });
  const real = await realpath(cache);
  return {
    draftHome: join(real, "wizard"),
    beforeHome: join(real, "wizard-before"),
    lockFile: join(real, "wizard.pid"),
  };
}

async function removeDraft({ draftHome, beforeHome }: Places): Promise<void> {
  await rm(draftHome, { recursive: true, force: true });
  await rm(beforeHome, { recursive: true, force: true });
}

/** Create the draft, and keep the settings that it was made from. */
async function createDraft(
  { draftHome, beforeHome }: Places,
  before: FileTree,
): Promise<void> {
  await writeSettings(draftHome, before);
  const unfinished = `${beforeHome}.new`;
  await rm(unfinished, { recursive: true, force: true });
  await mkdir(unfinished, { mode: 0o700 });
  await writeSettings(unfinished, before);
  await rename(unfinished, beforeHome);
}

/** What there is of a wizard, from `rho wizard` in any terminal. */
export interface WizardStatus {
  state:
    | "none"
    /** Pi is open, or a terminal has the review. */
    | "open"
    /** Its terminal was closed, so its sandbox is still there. */
    | "interrupted"
    /** The draft can be reviewed. */
    | "waiting"
    /** The draft can only be discarded. */
    | "unusable";
  /** Where the draft is, if there is one. */
  draft: string | null;
}

type AfterOptions = Pick<WizardOptions, "home" | "sandboxes">;

/** Find out what there is of a wizard. Changes nothing. */
export async function wizardStatus({
  home,
  sandboxes,
}: AfterOptions): Promise<WizardStatus> {
  const { draftHome, beforeHome, lockFile } = await findPlaces(home);
  const draft = (await entryKind(draftHome)) ? draftHome : null;
  // A review or a save doesn't mean that Pi is open.
  const holder = await lockedBy(lockFile);
  if (holder && !holder.brief) return { state: "open", draft };
  if (!draft) return { state: "none", draft };
  if (await hasSandbox(sandboxes)) {
    const inUse = await sandboxes.inUse(SANDBOX);
    return { state: inUse ? "open" : "interrupted", draft };
  }
  const complete = await entryKind(beforeHome);
  return { state: complete ? "waiting" : "unusable", draft };
}

/** What the user has to see before saving a draft. Safe to print. */
export interface WizardReview {
  /** Names exactly these changes, for `saveWizard`. */
  id: string;
  changes: Change[];
  /** Every changed file, including any that no change covers. */
  files: FileDiff[];
  /** What the user changed meanwhile, which stops the changes. */
  conflict: string | null;
  draft: string;
}

/** Check the draft that waits, and show what saving it would do. */
export function reviewWizard(options: AfterOptions): Promise<WizardReview> {
  return withDraft(
    options,
    async (places, { id, changes, files, conflict }) => ({
      id,
      changes: changes.map((change) => ({
        ...change,
        name: oneLine(change.name),
        path: oneLine(change.path),
        details: change.details.map(oneLine),
      })),
      files: await files(),
      conflict: oneLineOrNull(await conflict()),
      draft: places.draftHome,
    }),
  );
}

function oneLineOrNull(text: string | undefined): string | null {
  return text === undefined ? null : oneLine(text);
}

/** Save the draft, if it still has the changes of the review with this ID. */
export function saveWizard(options: AfterOptions, id: string): Promise<void> {
  return withDraft(options, async (places, review) => {
    if (review.id !== id) {
      throw new UserError(
        "The draft isn't the one that was reviewed, so nothing was saved. Review it again.",
        "changed",
      );
    }
    await review.save();
    await removeDraft(places);
  });
}

/** Delete the draft, and a sandbox that a closed terminal left. */
export async function discardWizard(
  options: AfterOptions & Pick<WizardOptions, "confirm">,
): Promise<boolean> {
  const places = await findPlaces(options.home);
  const unlock = await lock(places.lockFile, true);
  try {
    return await clearEarlier(places, options);
  } finally {
    await unlock();
  }
}

/** Delete a sandbox that a closed terminal left, and keep the draft. */
export async function finishWizard({
  home,
  sandboxes,
}: AfterOptions): Promise<void> {
  const { lockFile } = await findPlaces(home);
  const unlock = await lock(lockFile, true);
  try {
    if (await hasIdleSandbox(sandboxes)) await sandboxes.remove(SANDBOX);
  } finally {
    await unlock();
  }
}

/** Read the draft that waits, once nothing can change it any more. */
async function withDraft<T>(
  { home, sandboxes }: AfterOptions,
  use: (places: Places, review: Review) => Promise<T>,
): Promise<T> {
  const places = await findPlaces(home);
  const { draftHome, beforeHome, lockFile } = places;
  const unlock = await lock(lockFile, true);
  try {
    if (await hasSandbox(sandboxes)) {
      throw new UserError(
        'The wizard\'s sandbox still exists, so Pi could change the draft. Exit Pi, or run "rho wizard finish" if its terminal is closed.',
        "wizard-open",
      );
    }
    if (!(await entryKind(draftHome))) {
      throw new UserError(
        'There is no draft. "rho wizard" makes one.',
        "no-draft",
      );
    }
    if (!(await entryKind(beforeHome))) {
      throw new UserError(
        `The draft in ${draftHome} isn't complete, so it can only be discarded.`,
        "bad-draft",
      );
    }
    const before = await readSettings(beforeHome);
    return await reviewDraft({ home, draftHome, sandboxes }, before, (review) =>
      use(places, review),
    );
  } finally {
    await unlock();
  }
}

async function hasSandbox(sandboxes: Sandboxes): Promise<boolean> {
  return (await sandboxes.list()).some(({ name }) => name === SANDBOX);
}

/** Whether there is a sandbox. Stops if Pi is open in it. */
async function hasIdleSandbox(sandboxes: Sandboxes): Promise<boolean> {
  if (!(await hasSandbox(sandboxes))) return false;
  if (await sandboxes.inUse(SANDBOX)) {
    throw new UserError(
      "Pi is still open in an earlier wizard. Exit it there first.",
      "wizard-open",
    );
  }
  return true;
}

/** How long to wait for a command that only reads or saves the draft. */
const BRIEF_WAIT = 30_000;

/**
 * Stop if another wizard is running, from its start until its review ends.
 * A `brief` command, such as a review, is waited for instead, because other
 * programs can run several at once.
 * Resolves to a function that lets the next one start.
 */
async function lock(file: string, brief = false): Promise<() => Promise<void>> {
  // Link a complete file into place, so that nobody reads half of it.
  const own = `${file}.${process.pid}.${randomUUID()}`;
  await writeFile(own, brief ? `${process.pid} brief` : String(process.pid));
  try {
    const end = Date.now() + BRIEF_WAIT;
    while (true) {
      try {
        await link(own, file);
        return () => rm(file, { force: true });
      } catch (error) {
        if (errorCode(error) !== "EEXIST") throw error;
      }
      const holder = await lockedBy(file);
      if (holder?.brief && Date.now() < end) {
        await setTimeout(50);
      } else if (holder) {
        throw new UserError(
          `Another "rho wizard" is open, as process ${holder.pid}. Finish that one first. If that process is something else, delete ${file}.`,
          "wizard-open",
        );
      } else {
        await rm(file, { force: true });
      }
    }
  } finally {
    await rm(own, { force: true });
  }
}

interface Holder {
  pid: number;
  brief: boolean;
}

/** The process that holds the lock, unless it has ended. */
async function lockedBy(file: string): Promise<Holder | undefined> {
  const text = await readFile(file, "utf8").catch(() => "");
  const [pid, kind] = text.split(" ");
  const holder = { pid: Number(pid), brief: kind === "brief" };
  return holder.pid > 0 && isRunning(holder.pid) ? holder : undefined;
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Another user's process can't be asked, but it is there.
    return errorCode(error) === "EPERM";
  }
}

/** Remove what a wizard that was cut off left. False if the user says no. */
async function clearEarlier(
  places: Places,
  { sandboxes, confirm }: Pick<WizardOptions, "sandboxes" | "confirm">,
): Promise<boolean> {
  const { draftHome } = places;
  const left = await hasIdleSandbox(sandboxes);
  if (await entryKind(draftHome)) {
    const question = `An earlier wizard left a draft that wasn't saved, in ${draftHome}. Discard it?`;
    if (!(await confirm(question))) return false;
  }
  if (left) await sandboxes.remove(SANDBOX);
  await removeDraft(places);
  return true;
}

/**
 * Create the draft, and run Pi on it. Deletes the sandbox before it resolves, so
 * that nothing can change the draft any more. Resolves to Pi's exit code.
 */
async function runInSandbox(
  places: Places,
  before: FileTree,
  models: ModelSelection,
  options: WizardOptions,
): Promise<number> {
  const { sandboxes, notify } = options;
  const { draftHome } = places;
  const staging = await mkdtemp(join(tmpdir(), "rho-wizard-"));
  let started = false;
  try {
    await createDraft(places, before);
    const copies = await stage(staging, draftHome, models, options);
    notify("Creating a sandbox for the wizard");
    try {
      await sandboxes.create(SANDBOX, draftHome);
      const created = (await sandboxes.list()).find(
        ({ name }) => name === SANDBOX,
      );
      if (!created) throw new UserError(`sbx didn't create ${SANDBOX}.`);
      assertMounts(created, draftHome);
      await sandboxes.replace(SANDBOX, copies);
      for (const host of models.blocked) {
        await sandboxes.blockNetwork(SANDBOX, host);
      }
      for (const host of models.hosts) {
        await sandboxes.allowNetwork(SANDBOX, host);
      }
      started = true;
      // The image makes Anthropic look available, so always name the model.
      return await sandboxes.runPi(SANDBOX, [
        "--model",
        models.defaultModel,
        "--append-system-prompt",
        PROMPT,
      ]);
    } finally {
      const all = await sandboxes.list();
      if (all.some(({ name }) => name === SANDBOX)) {
        await sandboxes.remove(SANDBOX);
      }
    }
  } catch (error) {
    if (started) notify(`The draft is still in ${draftHome}.`);
    else await removeDraft(places);
    throw error;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/** Prepare everything that the sandbox gets besides the draft. */
async function stage(
  staging: string,
  draftHome: string,
  models: ModelSelection,
  { home, entry: given, help, sandboxes }: WizardOptions,
): Promise<Copy[]> {
  const entry = await realpath(given);
  const root = await packageRoot(entry);
  const program = `${RHO}/${relative(root, entry)}`;
  const quoted = `'${draftHome.replaceAll("'", "'\\''")}'`;
  const command = `#!/bin/sh\nexec node ${program} ${quoted} "$@"\n`;
  const draft = storagePaths(draftHome).root;
  const at = (name: string) => join(staging, name);
  await mkdir(at("work"));
  await writeFile(at("rho"), command, { mode: 0o755 });
  // Only names and hosts. This sandbox gets no placeholders, and no servers.
  const known = {
    keys: await readServiceKeys(storagePaths(home).keysFile),
    servers: (await sandboxes.registeredServers()).filter((s) => !s.onHost),
  };
  const prompt = wizardPrompt({ draft, work: WORK }, known, help);
  await writeFile(at("prompt"), prompt);
  await writeFile(at("models"), JSON.stringify(models.data, null, 2));
  const [code = ""] = relative(root, entry).split("/");
  return [
    { from: join(root, "package.json"), to: `${RHO}/package.json` },
    { from: join(root, code), to: `${RHO}/${code}` },
    ...(await dependencies(root)),
    { from: at("rho"), to: COMMAND },
    { from: at("work"), to: WORK },
    { from: at("prompt"), to: PROMPT },
    { from: at("models"), to: `${PI_FOLDER}/models.json` },
  ];
}

/** The nearest folder around a file that has a package.json. */
async function packageRoot(file: string): Promise<string> {
  for (let at = dirname(file); at !== dirname(at); at = dirname(at)) {
    if (await entryKind(join(at, "package.json"))) return at;
  }
  throw new Error(`${file} isn't in a package`);
}

/** The packages that rho needs when it runs, and those that they need. */
async function dependencies(root: string): Promise<Copy[]> {
  const found = new Map<string, string>();
  const visit = async (folder: string): Promise<void> => {
    const manifest = await readJson(join(folder, "package.json"));
    const needed = isObject(manifest) ? manifest.dependencies : undefined;
    for (const name of Object.keys(isObject(needed) ? needed : {})) {
      const from = await findPackage(folder, name);
      // npm puts a second version inside the package that needs it, and copying
      // that package brings it along.
      const inside = relative(root, from);
      const to = inside.startsWith("..") ? `node_modules/${name}` : inside;
      if (found.has(to)) continue;
      found.set(to, from);
      await visit(from);
    }
  };
  await visit(root);
  return [...found]
    .filter(([to]) => to.lastIndexOf("node_modules/") === 0)
    .map(([to, from]) => ({ from, to: `${RHO}/${to}` }));
}

/** Look where Node would: in each `node_modules` around the package. */
async function findPackage(folder: string, name: string): Promise<string> {
  for (let at = folder; ; at = dirname(at)) {
    const path = join(at, "node_modules", name);
    if (basename(at) !== "node_modules" && (await entryKind(path))) {
      return realpath(path);
    }
    if (at === dirname(at)) {
      throw new UserError(
        `rho's package ${name} is missing. Install rho again.`,
      );
    }
  }
}
