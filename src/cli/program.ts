import { Command, Option } from "commander";
import { UserError } from "../core/errors.ts";
import type { InitOptions } from "../core/init.ts";
import { type LaunchEvent, NoProjectError } from "../core/launch.ts";
import type { ServerAccess } from "../core/model-server.ts";
import { storagePaths } from "../core/paths.ts";
import type { Project } from "../core/project.ts";
import type { Sandboxes } from "../core/sandbox.ts";
import {
  type ApprovalOptions,
  addApprovalOptions,
  withApproval,
} from "./approval.ts";
import { chooseProject, initQuestions } from "./choose.ts";
import { addDoctorCommand, type DoctorActions } from "./doctor-command.ts";
import { addKeyCommand } from "./key-command.ts";
import { addMcpCommand } from "./mcp-command.ts";
import { addModelCommand } from "./model-command.ts";
import { addProfileCommand } from "./profile-command.ts";
import { addProjectCommand, type ProjectActions } from "./project-command.ts";
import type { Prompts } from "./prompts.ts";
import { addResourceCommand } from "./resource-command.ts";
import { addSandboxCommand } from "./sandbox-command.ts";
import { addSessionCommands, type SessionActions } from "./session-commands.ts";
import type { Ui } from "./ui.ts";
import { addWizardCommand, type WizardActions } from "./wizard-command.ts";

export type InitChoices = Pick<
  InitOptions,
  "profile" | "mode" | "ask" | "keepExisting" | "confirm" | "approve"
>;

export interface Actions
  extends SessionActions,
    ProjectActions,
    DoctorActions,
    WizardActions {
  init: (choices: InitChoices) => Promise<void>;
  /** Without a project ID, launch the current folder's project. */
  launch: (
    piArgs: string[],
    projectId?: string,
    prepared?: boolean,
  ) => Promise<void>;
  /** Do everything that `launch` does before it runs Pi. */
  prepareLaunch: (
    report: (event: LaunchEvent) => void,
    projectId?: string,
  ) => Promise<void>;
}

export interface Context {
  cwd: string;
  home: string;
  sandboxes: Sandboxes;
  ui: Ui;
}

/** Everything after `--` is for Pi. */
export function splitArgs(args: string[]): { own: string[]; pi: string[] } {
  const at = args.indexOf("--");
  if (at === -1) return { own: args, pi: [] };
  return { own: args.slice(0, at), pi: args.slice(at + 1) };
}

export function createProgram(
  version: string,
  piArgs: string[],
  actions: Actions,
  context: Context,
): Command {
  const { ui } = context;
  const program = new Command("rho")
    .description(
      "Run the Pi coding agent in a sandbox that can only see the current project.",
    )
    .version(version)
    .hook("preAction", (_program, command) => {
      if (piArgs.length > 0 && command.name() !== "launch") {
        command.error('error: only "rho launch" takes options after --');
      }
    });

  const initCommand = program
    .command("init")
    .description(
      "make the current repo or folder a project, or apply a profile to it",
    )
    .option("--profile <name>", "the profile to apply")
    .addOption(
      new Option(
        "--update",
        "for an existing project: add the profile, and keep the rest",
      ).conflicts("reset"),
    )
    .option(
      "--reset",
      "for an existing project: replace everything with the profile",
    )
    .option(
      "--keep-existing",
      "leave files in .pi/ that differ from the profile's",
    );
  addApprovalOptions(initCommand, "overwrite and remove without asking").action(
    (
      options: ApprovalOptions & {
        profile?: string;
        update?: true;
        reset?: true;
        keepExisting?: true;
      },
    ) =>
      withApproval(ui, options, (approval) =>
        actions.init({
          profile: options.profile,
          mode: options.update ? "update" : options.reset && "reset",
          ask: initQuestions(ui),
          keepExisting: options.keepExisting,
          ...approval,
        }),
      ),
  );

  const launchable = async () =>
    (await actions.listProjects()).filter((project) => project.folderExists);
  const launchOneOf = async (projects: Project[], prompts: Prompts) => {
    const chosen = await chooseProject(projects, prompts);
    if (!chosen) throw new UserError("No project was chosen.");
    return actions.launch(piArgs, chosen.id);
  };

  program
    .command("launch")
    .description("run Pi in a project's sandbox")
    .usage("[options] [project] [-- <pi options>]")
    .argument("[project]", "project ID (default: the current folder's project)")
    .option("-i, --interactive", "choose the project from a list")
    .addOption(
      new Option(
        "--prepare",
        "do everything except run Pi, for --prepared later",
      ).conflicts(["interactive", "prepared"]),
    )
    .addOption(
      new Option(
        "--prepared",
        "only check the sandbox and run Pi, after --prepare",
      ).conflicts("interactive"),
    )
    .option("--json", "with --prepare, print each step as a line of JSON")
    .action(
      async (
        id: string | undefined,
        options: {
          interactive?: true;
          prepare?: true;
          prepared?: true;
          json?: true;
        },
        command: Command,
      ) => {
        const { prompts } = ui;
        if (options.json && !options.prepare) {
          command.error("error: --json needs --prepare");
        }
        if (options.prepare) {
          if (piArgs.length > 0) {
            command.error("error: give Pi's options with --prepared instead");
          }
          return actions.prepareLaunch((event) => {
            if (options.json) ui.print(JSON.stringify(event));
          }, id);
        }
        if (options.prepared) return actions.launch(piArgs, id, true);
        if (!options.interactive) {
          try {
            return await actions.launch(piArgs, id);
          } catch (error) {
            if (!(error instanceof NoProjectError) || !prompts) throw error;
            const projects = await launchable();
            if (projects.length === 0) throw error;
            prompts.say(
              'This isn\'t a rho project. Choose another, or press Esc and run "rho init".',
            );
            return launchOneOf(projects, prompts);
          }
        }
        if (id) {
          command.error("error: use either a project ID or --interactive");
        }
        const projects = await launchable();
        if (projects.length === 0) {
          throw new UserError(
            'There are no projects to choose from. Run "rho init" in a folder to add one.',
          );
        }
        if (!prompts) {
          throw new UserError(
            "--interactive needs a terminal. Give a project ID instead.",
          );
        }
        return launchOneOf(projects, prompts);
      },
    );

  addSessionCommands(program, actions, ui);

  addProjectCommand(program, actions, context);
  addSandboxCommand(program, context);
  addSettingsCommands(program, context);
  const { modelsFile, libraryDir } = storagePaths(context.home);
  addKeyCommand(program, modelsFile, context);
  addMcpCommand(program, { ...context, libraryDir });
  addWizardCommand(program, actions, context);
  addDoctorCommand(program, actions, ui);
  return program;
}

/**
 * Add the commands that change only what is in rho's storage. `rho model` also
 * blocks servers in the sandboxes, if there are any.
 */
export function addSettingsCommands(
  program: Command,
  {
    cwd,
    home,
    ui,
    inSandbox,
    sandboxes,
  }: Pick<Context, "cwd" | "home" | "ui"> &
    Partial<Pick<Context, "sandboxes">> &
    ServerAccess,
): void {
  const { libraryDir, modelsFile, keysFile } = storagePaths(home);
  addResourceCommand(program, libraryDir, cwd, ui);
  addProfileCommand(
    program,
    {
      ...{ libraryDir, modelsFile, sandboxes },
      keysFile: inSandbox ? undefined : keysFile,
    },
    ui,
  );
  addModelCommand(
    program,
    { libraryDir, modelsFile },
    { home, ui, inSandbox, sandboxes },
  );
}
