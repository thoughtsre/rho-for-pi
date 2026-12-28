import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import {
  assertReadable,
  type Review,
  readSettings,
  reviewDraft,
  writeSettings,
} from "./draft.ts";
import { errorCode, UserError } from "./errors.ts";
import { entryKind, type FileTree } from "./files.ts";
import { isObject, readJson } from "./json.ts";
import { assertMounts } from "./launch.ts";
import { type ModelConfig, readModelConfig } from "./models.ts";
import { storagePaths } from "./paths.ts";
import { type Copy, PI_FOLDER, type Sandboxes } from "./sandbox.ts";
import { wizardPrompt } from "./wizard-prompt.ts";
import { assertSafeToMount } from "./workspace.ts";

const SANDBOX = "rho-wizard";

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
  /** Show the changes, and ask what to do with them. */
  decide: (review: Pick<Review, "changes" | "diff">) => Promise<Decision>;
}

export interface WizardResult {
  outcome: "unchanged" | "saved" | "discarded";
  /** Pi's exit code. */
  code: number;
}

/** Let Pi change a draft of the user's settings, then have the user review it. */
export async function wizard(options: WizardOptions): Promise<WizardResult> {
  const { home, notify } = options;
  await assertReadable(home);
  const models = await readModelConfig(storagePaths(home).modelsFile);
  const cache = join(home, ".cache", "rho");
  await mkdir(cache, { recursive: true });
  const unlock = await lock(join(cache, "wizard.pid"));
  try {
    const draftHome = join(await realpath(cache), "wizard");
    await assertSafeToMount(draftHome, home);
    if (!(await clearEarlier(draftHome, options))) {
      throw new UserError(
        `The earlier draft is still in ${draftHome}. Nothing changed.`,
      );
    }
    const before = await readSettings(home);
    const code = await runInSandbox(draftHome, before, models, options);
    try {
      const outcome = await reviewDraft(
        { home, draftHome },
        before,
        async ({ changes, diff, save }) => {
          if (changes.length === 0) return "unchanged";
          const decision = await options.decide({ changes, diff });
          if (decision === "keep") throw new UserError("Nothing was saved.");
          if (decision === "discard") return "discarded";
          await save();
          return "saved";
        },
      );
      await rm(draftHome, { recursive: true, force: true });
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

/**
 * Stop if another wizard is running, from its start until its review ends.
 * Resolves to a function that lets the next one start.
 */
async function lock(file: string): Promise<() => Promise<void>> {
  while (true) {
    try {
      await writeFile(file, String(process.pid), { flag: "wx" });
      return () => rm(file, { force: true });
    } catch (error) {
      if (errorCode(error) !== "EEXIST") throw error;
    }
    const pid = Number(await readFile(file, "utf8").catch(() => ""));
    if (pid > 0 && isRunning(pid)) {
      throw new UserError(
        `Another "rho wizard" is open, as process ${pid}. Finish that one first. If that process is something else, delete ${file}.`,
      );
    }
    await rm(file, { force: true });
  }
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
  draftHome: string,
  { sandboxes, confirm }: WizardOptions,
): Promise<boolean> {
  const left = (await sandboxes.list()).some(({ name }) => name === SANDBOX);
  if (left && (await sandboxes.inUse(SANDBOX))) {
    throw new UserError(
      "Pi is still open in an earlier wizard. Exit it there first.",
    );
  }
  if (await entryKind(draftHome)) {
    const question = `An earlier wizard left a draft that wasn't saved, in ${draftHome}. Discard it?`;
    if (!(await confirm(question))) return false;
  }
  if (left) await sandboxes.remove(SANDBOX);
  await rm(draftHome, { recursive: true, force: true });
  return true;
}

/**
 * Create the draft, and run Pi on it. Deletes the sandbox before it resolves, so
 * that nothing can change the draft any more. Resolves to Pi's exit code.
 */
async function runInSandbox(
  draftHome: string,
  before: FileTree,
  models: ModelConfig,
  options: WizardOptions,
): Promise<number> {
  const { sandboxes, notify } = options;
  const staging = await mkdtemp(join(tmpdir(), "rho-wizard-"));
  let started = false;
  try {
    await writeSettings(draftHome, before);
    const copies = await stage(staging, draftHome, before, options);
    notify("Creating a sandbox for the wizard");
    try {
      await sandboxes.create(SANDBOX, draftHome);
      const created = (await sandboxes.list()).find(
        ({ name }) => name === SANDBOX,
      );
      if (!created) throw new UserError(`sbx didn't create ${SANDBOX}.`);
      assertMounts(created, draftHome);
      await sandboxes.replace(SANDBOX, copies);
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
    else await rm(draftHome, { recursive: true, force: true });
    throw error;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/** Prepare everything that the sandbox gets besides the draft. */
async function stage(
  staging: string,
  draftHome: string,
  before: FileTree,
  { entry: given, help }: WizardOptions,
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
  await writeFile(at("prompt"), wizardPrompt({ draft, work: WORK }, help));
  await writeFile(at("models"), before.get("models.json")?.data ?? "");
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
