import { UserError } from "./errors.ts";
import { readModelConfig } from "./models.ts";
import { storagePaths } from "./paths.ts";
import type { Sandboxes } from "./sandbox.ts";
import { findWorkspace } from "./workspace.ts";

const PI_MODELS_FILE = "/home/agent/.pi/agent/models.json";

export interface LaunchOptions {
  cwd: string;
  home: string;
  piArgs: string[];
  sandboxes: Sandboxes;
  /** Called with progress and warnings for the user. */
  notify: (message: string) => void;
}

/** Run Pi in the current folder's sandbox. Resolves to Pi's exit code. */
export async function launch(options: LaunchOptions): Promise<number> {
  const { sandboxes, notify } = options;
  const { modelsFile } = storagePaths(options.home);
  const models = await readModelConfig(modelsFile);
  const workspace = await findWorkspace(options.cwd, options.home);
  const { folder, sandboxName: name } = workspace;

  const existing = (await sandboxes.list()).find((s) => s.name === name);
  if (!existing) {
    notify(`Creating a sandbox for ${folder}`);
    await sandboxes.create(name, folder);
  } else if (existing.mounts.length !== 1 || existing.mounts[0] !== folder) {
    throw new UserError(
      `Sandbox ${name} should only have ${folder} mounted, but it has: ${existing.mounts.join(", ") || "nothing"}. Delete it with "sbx rm ${name}" and try again.`,
    );
  }
  if (workspace.linkedWorktree) {
    notify("This is a linked Git worktree, so Git won't work in the sandbox.");
  }

  // Both steps are safe to repeat, so a half-finished setup repairs itself.
  await sandboxes.copyIn(name, modelsFile, PI_MODELS_FILE);
  for (const host of models.hosts) await sandboxes.allowNetwork(name, host);

  // The image makes Anthropic look available, so always name the model.
  return sandboxes.runPi(name, [
    "--model",
    models.defaultModel,
    ...options.piArgs,
  ]);
}
