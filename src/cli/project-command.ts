import type { Command } from "commander";
import {
  type ProjectDetails,
  removeProject,
  showProject,
} from "../core/manage-project.ts";
import type { Project } from "../core/project.ts";
import type { Sandboxes } from "../core/sandbox.ts";
import { stripControl } from "../core/sessions.ts";
import { confirmer, table, titledTable, type Ui } from "./ui.ts";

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
        const data = projects.map(({ id, folder, folderExists }) => ({
          id,
          folder,
          folderExists,
        }));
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
        const cleaned = { ...details, workspaces };
        if (json) ui.print(JSON.stringify(toJson(cleaned), null, 2));
        else for (const line of describe(cleaned)) ui.print(line);
      },
    );

  project
    .command("remove")
    .description("delete a project, its sandboxes and their sessions")
    .argument("[id]", "project ID (default: the current folder's project)")
    .option("-y, --yes", "don't ask first")
    .action((projectId: string | undefined, { yes }: { yes?: true }) =>
      removeProject({
        ...context,
        projectId,
        notify: ui.notify,
        confirm: confirmer(ui, yes),
      }),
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

function toJson({ project, resources, workspaces }: ProjectDetails) {
  return {
    id: project.id,
    folder: project.folder,
    folderExists: project.folderExists,
    profile: project.profile,
    dir: project.dir,
    resources,
    packages: project.packages.map(({ source }) => source),
    settings: project.settings,
    workspaces,
  };
}
