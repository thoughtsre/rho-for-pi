import { useState } from "react";
import { oneLine } from "../../../../src/core/text.ts";
import {
  Button,
  EmptyState,
  Menu,
  type MenuItem,
  Row,
  Select,
  Sheet,
  Status,
  Table,
  Tag,
} from "../design/index.ts";
import type { ListedSession, RhoError, ShownProject } from "../rho/client.ts";
import {
  useAbout,
  useLoaded,
  useModels,
  useRho,
  useShortPath,
  useTask,
} from "../rho/context.tsx";
import { useLaunches } from "../rho/launches.tsx";
import {
  byType,
  count,
  folderName,
  modelLabel,
  packageParts,
  sandboxStatus,
  serverOf,
  thinkingLabel,
  when,
} from "../rho/text.ts";
import { ApplyProfile } from "./apply-profile.tsx";
import {
  CleanUp,
  DeleteProject,
  DeleteSandbox,
  ResetSandbox,
} from "./delete-dialogs.tsx";
import { NoGit } from "./new-project.tsx";
import { Facts, Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";
import { ServiceNames, ServiceWarnings } from "./service-problems.tsx";

type Workspace = ShownProject["workspaces"][number];
type Open =
  | "apply"
  | "delete"
  | "clean"
  | { reset: Workspace }
  | { remove: Workspace }
  | undefined;

export function Project({
  id,
  apply,
}: {
  id: string;
  /** Open the dialog that applies a profile. */
  apply?: true | undefined;
}) {
  const rho = useRho();
  const { data: project, error } = useLoaded(
    `project ${id}`,
    () => rho.project(id),
    { every: 30_000 },
  );
  if (!project) {
    return (
      <Sheet title={error ? "Project" : undefined}>
        <Problem error={error} />
      </Sheet>
    );
  }
  return project.folderExists ? (
    <Present key={id} project={project} apply={apply} />
  ) : (
    <Missing key={id} project={project} />
  );
}

function About({ project }: { project: ShownProject }) {
  const short = useShortPath();
  return (
    <span className="line is-wide">
      <span className="mono reads">{short(project.folder)}</span>
      {project.profile && <Tag>{project.profile}</Tag>}
    </span>
  );
}

function Present({
  project,
  apply,
}: {
  project: ShownProject;
  apply: true | undefined;
}) {
  const open = useOpen();
  const launches = useLaunches();
  const { terminal } = useAbout();
  const [dialog, setDialog] = useState<Open>(apply && "apply");
  const name = folderName(project.folder);
  const own = project.workspaces.find(
    ({ folder }) => folder === project.folder,
  );

  const launch = (workspace: Workspace, latest = false) => {
    const { folder } = workspace;
    const isOwn = folder === project.folder;
    launches.start(
      { project: project.id, ...(!isOwn && { worktree: folder }) },
      folder,
      latest,
    );
    open({ screen: "launch", id: project.id, folder });
  };
  const close = () => setDialog(undefined);
  const deleted = () => open({ screen: "home" });
  const menu = (workspace: Workspace): MenuItem[] =>
    workspace.sandbox
      ? [
          ...(workspace.folderExists
            ? [
                {
                  label: "Reset sandbox…",
                  onSelect: () => setDialog({ reset: workspace }),
                },
              ]
            : []),
          {
            label: "Delete sandbox…",
            deletes: true,
            onSelect: () => setDialog({ remove: workspace }),
          },
        ]
      : [];

  return (
    <>
      <Sheet
        title={name}
        about={<About project={project} />}
        actions={
          <>
            <Menu
              label="More for this project"
              items={[
                ...(own && project.workspaces.length === 1 ? menu(own) : []),
                {
                  label: "Delete project…",
                  deletes: true,
                  onSelect: () => setDialog("delete"),
                },
              ]}
            />
            <Button kind="quiet" onClick={() => setDialog("apply")}>
              Apply a profile
            </Button>
            {own?.sandbox?.running && (
              <ResumeLatest
                folder={own.folder}
                onClick={() => launch(own, true)}
              />
            )}
            {own && (
              <Button kind="launch" icon="terminal" onClick={() => launch(own)}>
                Launch in {terminal}
              </Button>
            )}
          </>
        }
      >
        {!project.git && <NoGit />}
        {project.workspaces.length > 1 && (
          <Workspaces
            project={project}
            menu={menu}
            onLaunch={launch}
            onClean={() => setDialog("clean")}
          />
        )}
        <div className="columns">
          <Sessions project={project} />
          <section className="section side-column">
            <h2 className="t-head">What Pi gets</h2>
            <Contents project={project} />
          </section>
        </div>
      </Sheet>
      {dialog === "apply" && <ApplyProfile project={project} onClose={close} />}
      {dialog === "delete" && (
        <DeleteProject
          id={project.id}
          name={name}
          onClose={close}
          onDone={deleted}
        />
      )}
      {dialog === "clean" && <CleanUp onClose={close} />}
      {typeof dialog === "object" && "reset" in dialog && (
        <ResetSandbox
          name={dialog.reset.sandbox?.name ?? ""}
          folder={dialog.reset.folder}
          onClose={close}
        />
      )}
      {typeof dialog === "object" && "remove" in dialog && (
        <DeleteSandbox
          name={dialog.remove.sandbox?.name ?? ""}
          folder={dialog.remove.folder}
          onClose={close}
        />
      )}
    </>
  );
}

function Workspaces({
  project,
  menu,
  onLaunch,
  onClean,
}: {
  project: ShownProject;
  menu: (workspace: Workspace) => MenuItem[];
  onLaunch: (workspace: Workspace) => void;
  onClean: () => void;
}) {
  const launches = useLaunches();
  const about = ({ folder, folderExists, linkedWorktree }: Workspace) => {
    const kind =
      folder === project.folder
        ? "Main folder"
        : linkedWorktree
          ? "Worktree"
          : "Another folder";
    if (!folderExists) return `${kind}. This folder no longer exists.`;
    return linkedWorktree
      ? `${kind}. Git doesn’t work inside its sandbox.`
      : kind;
  };
  return (
    <section className="section">
      <h2 className="t-head">Workspaces</h2>
      <Table
        label="Workspaces"
        minWidth={620}
        columns={[
          { key: "folder", title: "Folder", width: "46%" },
          { key: "sandbox", title: "Sandbox", width: "20%" },
          { key: "terminal", title: "Terminal", width: "14%" },
          { key: "actions", width: "20%", end: true },
        ]}
        rows={project.workspaces.map((workspace) => {
          const { folder, folderExists, sandbox } = workspace;
          const items = menu(workspace);
          const starting = launches.find(folder)?.phase === "working";
          return {
            id: folder,
            folder: (
              <>
                <div>{folderName(folder)}</div>
                <div className="t-cap">{about(workspace)}</div>
              </>
            ),
            sandbox: starting ? (
              <Status status="starting" />
            ) : sandbox ? (
              <Status
                status={sandboxStatus({
                  workspaceExists: folderExists,
                  running: sandbox.running,
                })}
              />
            ) : (
              "None yet"
            ),
            terminal: sandbox?.inUse ? "Attached" : "None",
            actions: (
              <>
                {folderExists ? (
                  <Button
                    size="sm"
                    label={`Launch ${folderName(folder)}`}
                    onClick={() => onLaunch(workspace)}
                  >
                    Launch
                  </Button>
                ) : (
                  <Button size="sm" onClick={onClean}>
                    Clean up
                  </Button>
                )}
                {items.length > 0 && (
                  <Menu
                    label={`More for ${folderName(folder)}`}
                    items={items}
                  />
                )}
              </>
            ),
          };
        })}
      />
    </section>
  );
}

function Sessions({ project }: { project: ShownProject }) {
  const candidates = project.workspaces.filter(
    ({ folderExists, sandbox }) => folderExists && sandbox,
  );
  const [picked, setPicked] = useState<string>();
  const workspace =
    candidates.find(({ folder }) => folder === picked) ?? candidates[0];
  const several = project.workspaces.length > 1;
  const title =
    several && workspace
      ? `Sessions in ${folderName(workspace.folder)}`
      : "Sessions";
  return (
    <section className="section main-column">
      <div className="spread">
        <h2 className="t-head">{title}</h2>
        {several && candidates.length > 1 ? (
          <Select
            label="Show the sessions of"
            labelled={false}
            className="sessions-of"
            value={workspace?.folder}
            onChange={(event) => setPicked(event.target.value)}
            options={candidates.map(({ folder }) => ({
              value: folder,
              label: folderName(folder),
            }))}
          />
        ) : (
          workspace?.sandbox && (
            <Status
              status={sandboxStatus({
                workspaceExists: true,
                running: workspace.sandbox.running,
              })}
            />
          )
        )}
      </div>
      {workspace?.sandbox ? (
        <SessionList
          key={workspace.folder}
          folder={workspace.folder}
          running={workspace.sandbox.running}
        />
      ) : (
        <EmptyState outlined title="No sandbox yet">
          The first launch makes one. Its sessions then show here.
        </EmptyState>
      )}
    </section>
  );
}

/** The sessions of a folder, read without starting its sandbox. */
function useSessions(folder: string, running: boolean) {
  const rho = useRho();
  return useLoaded<ListedSession[] | "stopped">(
    `sessions ${folder} ${running}`,
    () =>
      rho.sessions(folder).catch((problem: RhoError) => {
        if (problem.code === "sandbox-stopped") return "stopped";
        throw problem;
      }),
  );
}

/** Not there if the running sandbox has no session yet. */
function ResumeLatest({
  folder,
  onClick,
}: {
  folder: string;
  onClick: () => void;
}) {
  const { data } = useSessions(folder, true);
  if (data?.length === 0) return null;
  return <Button onClick={onClick}>Resume latest</Button>;
}

function SessionList({
  folder,
  running,
}: {
  folder: string;
  running: boolean;
}) {
  const rho = useRho();
  const task = useTask();
  const { data, error } = useSessions(folder, running);
  const problem = task.error ?? error;
  if (data === "stopped") {
    return (
      <>
        <Problem error={problem} />
        <EmptyState
          outlined
          picture={
            <Status
              status={task.running ? "starting" : "stopped"}
              ringOnly
              size={48}
            />
          }
          title="This sandbox is stopped"
          action={
            <Button
              disabled={task.running}
              onClick={() => task.run(() => rho.sessions(folder, true))}
            >
              {task.running ? "Starting…" : "Start and show sessions"}
            </Button>
          }
        >
          Its sessions are kept inside it. Start it to see them.
        </EmptyState>
      </>
    );
  }
  if (problem) return <Problem error={problem} />;
  if (!data) return <p className="mid">Reading sessions…</p>;
  if (data.length === 0)
    return <p className="mid">Pi has no sessions here yet.</p>;
  return (
    <ul>
      {data.map((session) => {
        const title = oneLine(
          session.name ?? session.firstMessage ?? "No messages",
        );
        return (
          <Row
            key={session.id}
            title={title}
            note={
              <>
                {when(new Date(session.modified))} ·{" "}
                <span className="mono">{oneLine(session.id.slice(0, 6))}</span>
              </>
            }
            action={
              <Button
                size="sm"
                kind="quiet"
                label={`Resume ${title}`}
                disabled={task.running}
                onClick={() =>
                  task.run(() => rho.openSession(folder, session.id))
                }
              >
                Resume
              </Button>
            }
          />
        );
      })}
    </ul>
  );
}

/** Such as `gpt-6.3-astra first, gpt-6.2-sol`. */
function ProjectModels({ models }: { models: string[] | undefined }) {
  const { data: servers } = useModels();
  if (!models) return "Any that needs no API key";
  return models.map((name, index) => (
    <span key={name}>
      {index > 0 && ", "}
      <span className="mono">{modelLabel(name, servers)}</span>
      {servers && !serverOf(name, servers) && " (no longer in Models)"}
      {index === 0 && models.length > 1 && " first"}
    </span>
  ));
}

function Contents({ project }: { project: ShownProject }) {
  const rho = useRho();
  const { defaultThinkingLevel: thinking, ...settings } = project.settings;
  const hasServices = Boolean(
    project.keys?.length || project.mcpServers?.length,
  );
  const resources = [
    ...new Set([...project.resources, ...project.repoResources]),
  ];
  return (
    <>
      <Facts
        facts={[
          [
            "Folder",
            `${folderName(project.folder)}, and no other folder on this Mac`,
          ],
          ...byType(resources).map(({ title, names }): [string, string] => [
            title,
            names.join(", "),
          ]),
          [
            "Packages",
            project.packages.length > 0 &&
              project.packages.map(packageParts).map(({ name, version }) => (
                <div key={name}>
                  {name} <span className="mono dim">{version}</span>
                </div>
              )),
          ],
          ["Models", <ProjectModels key="models" models={project.models} />],
          [
            "Services",
            hasServices && (
              <ServiceNames
                key="services"
                keys={project.keys}
                mcpServers={project.mcpServers}
              />
            ),
          ],
          ["Variables", Object.keys(project.env ?? {}).join(", ")],
          ["Thinking", thinking !== undefined && thinkingLabel(thinking)],
          ["Settings", Object.keys(settings).join(", ")],
        ]}
      />
      {hasServices && (
        <ServiceWarnings
          keys={project.keys}
          mcpServers={project.mcpServers}
          back={{ screen: "project", id: project.id }}
        />
      )}
      <div>
        <Button
          size="sm"
          onClick={() =>
            rho.host.showInFinder(project.dir).catch(console.error)
          }
        >
          Show files
        </Button>
      </div>
    </>
  );
}

function Missing({ project }: { project: ShownProject }) {
  const rho = useRho();
  const open = useOpen();
  const task = useTask();
  const [deleting, setDeleting] = useState(false);
  const name = folderName(project.folder);
  const total =
    new Set([...project.resources, ...project.repoResources]).size +
    project.packages.length;
  const move = async () => {
    const folder = await rho.host.choose(
      "folder",
      `Choose the new folder of ${name}`,
    );
    if (folder) await task.run(() => rho.moveProject(project.id, folder));
  };
  const deleted = () => open({ screen: "home" });
  return (
    <Sheet title={name} about={<About project={project} />}>
      <section className="stack-5 narrow">
        <div className="stack">
          <Status status="missing" ringOnly size={48} />
          <div className="lines">
            <h2 className="t-head">rho can’t find this folder</h2>
            <p className="mid">
              It was moved, renamed or deleted. If it’s on a drive that isn’t
              connected, connect it and try again.
            </p>
          </div>
        </div>
        <Problem error={task.error} />
        <div className="line">
          <Button kind="main" disabled={task.running} onClick={move}>
            Choose the new folder…
          </Button>
          <Button
            disabled={task.running}
            onClick={() => task.run(async () => {})}
          >
            Try again
          </Button>
          <Button kind="quiet" onClick={() => setDeleting(true)}>
            Delete project
          </Button>
        </div>
      </section>
      <section className="section narrow">
        <h2 className="t-head">What happens to the rest</h2>
        <Facts
          look="is-wide"
          facts={[
            [
              "Resources",
              `rho still has ${total > 1 ? "all " : ""}${count(total, "resource")} and the project’s settings.`,
            ],
            ["Sandbox", "A new folder gets a new sandbox."],
            [
              "Sessions",
              "They stay in the old sandbox, and go when you delete it.",
            ],
          ]}
        />
      </section>
      {deleting && (
        <DeleteProject
          id={project.id}
          name={name}
          onClose={() => setDeleting(false)}
          onDone={deleted}
        />
      )}
    </Sheet>
  );
}
