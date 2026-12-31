import { resolve } from "node:path";
import type { Command } from "commander";
import {
  moveProject,
  type ProjectDetails,
  removeProject,
  showProject,
} from "../core/manage-project.ts";
import type { ListedProject, ShownProject } from "../core/output.ts";
import type { Project } from "../core/project.ts";
import type { Sandboxes } from "../core/sandbox.ts";
import { servicesOf } from "../core/services.ts";
import { stripControl } from "../core/sessions.ts";
import {
  type ApprovalOptions,
  addApprovalOptions,
  withApproval,
} from "./approval.ts";
import { describeModels, describeServices } from "./profile-command.ts";
import { table, titledTable, type Ui } from "./ui.ts";

export interface ProjectActions {
  listProjects: () => Promise<Project[]>;
}

/** Add `rho project`, which manages projects. */
export function addProjectCommand(
  program: Command,
  actions: ProjectActions,
  context: { cwd: string; home: string; sandboxes: Sandboxes; ui: Ui },
): void {
  const { ui } = context;
  const project = program.command("project").description("manage projects");

  project
    .command("list")
    .description("list projects and their folders")
    .option("--json", "print JSON")
    .action(async (options: { json?: true }) => {
      const projects = await actions.listProjects();
      if (options.json) {
        const data: ListedProject[] = projects.map(
          ({ id, folder, folderExists, profile }) => ({
            id,
            folder,
            folderExists,
            profile,
          }),
        );
        ui.print(JSON.stringify(data, null, 2));
        return;
      }
      if (projects.length === 0) {
        ui.print('No projects yet. Run "rho init" in a folder to add one.');
      }
      const rows = projects.map(({ id, folder, folderExists }) => [
        id,
        `${folder}${folderExists ? "" : "  (folder not found)"}`,
      ]);
      for (const line of titledTable(["PROJECT", "FOLDER"], rows)) {
        ui.print(line);
      }
    });

  project
    .command("show")
    .description(
      "show a project's resources, settings, worktrees and sandboxes",
    )
    .argument("[id]", "project ID (default: the current folder's project)")
    .option("--json", "print JSON")
    .action(
      async (projectId: string | undefined, { json }: { json?: true }) => {
        const details = await showProject({ ...context, projectId });
        // Pi can write to .git, where the worktree paths come from.
        const workspaces = details.workspaces.map((workspace) => ({
          ...workspace,
          folder: stripControl(workspace.folder),
        }));
        const repoResources = details.repoResources.map(stripControl);
        const cleaned = { ...details, repoResources, workspaces };
        if (json) ui.print(JSON.stringify(toJson(cleaned), null, 2));
        else for (const line of describe(cleaned)) ui.print(line);
      },
    );

  project
    .command("move")
    .description("say where a project's folder is now, after you moved it")
    .argument("<id>", "project ID")
    .argument("<folder>", "the folder's new place")
    .option("--json", "print JSON")
    .action(
      async (projectId: string, folder: string, { json }: { json?: true }) => {
        const moved = await moveProject(
          { home: context.home, projectId },
          resolve(context.cwd, folder),
        );
        ui.print(
          json
            ? JSON.stringify(moved, null, 2)
            : `Project ${moved.id} is now in ${moved.folder}. The next "rho launch" there creates a new sandbox.`,
        );
      },
    );

  const remove = project
    .command("remove")
    .description("delete a project, its sandboxes and their sessions")
    .argument("[id]", "project ID (default: the current folder's project)");
  addApprovalOptions(remove, "don't ask first").action(
    (projectId: string | undefined, options: ApprovalOptions) =>
      withApproval(ui, options, (approval) =>
        removeProject({
          ...context,
          projectId,
          notify: ui.notify,
          ...approval,
        }),
      ),
  );
}

function describe({
  project,
  resources,
  workspaces,
}: ProjectDetails): string[] {
  const section = (title: string, rows: string[][]) =>
    rows.length === 0
      ? [`${title}: none`]
      : [`${title}:`, ...table(rows).map((line) => `  ${line}`)];
  const note = (found: boolean) => (found ? "" : "  (folder not found)");
  return [
    `Project: ${project.id}`,
    `Folder: ${project.folder}${note(project.folderExists)}`,
    `Last profile: ${project.profile ?? "none"}`,
    ...section(
      "Resources",
      resources.map((resource) => [resource]),
    ),
    ...section(
      "Packages",
      project.packages.map(({ name, version }) => [name, version]),
    ),
    `Models: ${describeModels(project.models)}`,
    ...describeServices(project),
    `Settings: ${JSON.stringify(project.settings)}`,
    `Storage: ${project.dir}`,
    "Workspaces:",
    ...titledTable(
      ["FOLDER", "SANDBOX", "STATUS"],
      workspaces.map(({ folder, folderExists, sandbox }) => [
        `${folder}${note(folderExists)}`,
        sandbox?.name ?? "none",
        sandbox ? (sandbox.running ? "running" : "stopped") : "",
      ]),
    ).map((line) => `  ${line}`),
  ];
}

function toJson({
  project,
  resources,
  repoResources,
  git,
  workspaces,
}: ProjectDetails): ShownProject {
  return {
    id: project.id,
    folder: project.folder,
    folderExists: project.folderExists,
    profile: project.profile,
    dir: project.dir,
    git,
    resources,
    repoResources,
    packages: project.packages.map(({ source }) => source),
    ...(project.models && { models: project.models }),
    ...servicesOf(project),
    settings: project.settings,
    workspaces,
  };
}
