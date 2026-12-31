import { useState } from "react";
import { Button, Icon, Notice, Select, Sheet, Table } from "../design/index.ts";
import type { Check } from "../rho/client.ts";
import {
  useKeys,
  useLoaded,
  useMcpServers,
  useModels,
  useProjects,
  useRho,
  useTask,
} from "../rho/context.tsx";
import { type ServiceRef, serviceProblem } from "../rho/services.ts";
import {
  capital,
  count,
  firstModel,
  folderName,
  modelLabel,
  serverName,
  serverOf,
} from "../rho/text.ts";
import { useEnterKey } from "./enter-key.tsx";
import { Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";
import { FixService } from "./service-problems.tsx";

const RESULTS = {
  pass: { icon: "check", word: "Passed" },
  warn: { icon: "warning", word: "Look at this" },
  fail: { icon: "cross", word: "Failed" },
  skip: { icon: "dash", word: "Skipped" },
} as const;

export function CheckSetup() {
  const rho = useRho();
  const task = useTask();
  const { data: projects } = useProjects();
  const usable = projects?.filter(({ folderExists }) => folderExists) ?? [];
  const [picked, setPicked] = useState<string>();
  const project = usable.find(({ id }) => id === picked) ?? usable[0];
  const [latest, setLatest] = useState<{
    project: string | undefined;
    checks: Check[];
  }>();
  // Opening the screen doesn't start a stopped sandbox. The button does.
  const first = useLoaded(
    `checks ${project?.id}`,
    () => rho.doctor({ project: project?.id, start: false }),
    {
      refreshes: false,
    },
  );
  const checks =
    latest && latest.project === project?.id ? latest.checks : first.data;
  const checking = task.running || first.loading;
  const again = () =>
    task.run(async () =>
      setLatest({
        project: project?.id,
        checks: await rho.doctor({ project: project?.id, start: true }),
      }),
    );

  const name = project && folderName(project.folder);
  const groups: { group: Check["group"]; title: string }[] = [
    { group: "machine", title: "This Mac" },
    { group: "models", title: "Models" },
    { group: "services", title: "Services" },
    {
      group: "sandbox",
      title: name ? `From ${name}’s sandbox` : "From a sandbox",
    },
  ];
  return (
    <Sheet
      title="Check setup"
      about={
        <p className="check-about">
          Would Pi have a model and services that work in this project? “Check
          again” may start its sandbox to look, but changes nothing.
        </p>
      }
      gap={24}
      actions={
        <>
          {usable.length > 0 && (
            <Select
              className="check-project"
              label="Project to check"
              labelled={false}
              value={project?.id}
              onChange={(event) => setPicked(event.target.value)}
              options={usable.map(({ id, folder }) => ({
                value: id,
                label: folderName(folder),
              }))}
            />
          )}
          <Button kind="main" disabled={checking} onClick={again}>
            {checking ? "Checking…" : "Check again"}
          </Button>
        </>
      }
    >
      <Problem error={task.error ?? first.error} />
      {checks && <Summary checks={checks} project={project?.id} />}
      {checks &&
        groups.map(({ group, title }) => (
          <Group
            key={group}
            title={title}
            checks={checks.filter((check) => check.group === group)}
          />
        ))}
    </Sheet>
  );
}

function Summary({
  checks,
  project: id,
}: {
  checks: Check[];
  project: string | undefined;
}) {
  const rho = useRho();
  const { data: servers } = useModels();
  const { data: project } = useLoaded(`project ${id}`, async () =>
    id === undefined ? undefined : rho.project(id),
  );
  // Without the project, rho can't say what Pi starts with in it.
  const first =
    id === undefined || project
      ? firstModel(project?.models, servers)
      : undefined;
  const start = first && modelLabel(first, servers);
  const server = first && serverOf(first, servers);
  const refused =
    server &&
    checks.some(
      ({ problem, provider }) =>
        problem === "key" && provider === server.provider,
    );
  const failed = checks.filter(({ status }) => status === "fail").length;
  const warned = checks.filter(({ status }) => status === "warn").length;
  if (failed > 0) {
    return (
      <Notice
        tone="error"
        title={`${failed} of ${count(checks.length, "check")} failed.`}
      >
        {refused
          ? `Pi starts with ${start} in this project, and ${serverName(server)} refused the key.`
          : "Look at the failed ones below. Pi may not start, or some models may not work."}
      </Notice>
    );
  }
  if (warned > 0) {
    return (
      <Notice tone="warn">
        Nothing failed, but {count(warned, "check")} below needs a look.
      </Notice>
    );
  }
  return (
    <Notice icon="check">
      Everything that rho checked works.{start && ` Pi starts with ${start}.`}
    </Notice>
  );
}

function Group({ title, checks }: { title: string; checks: Check[] }) {
  const open = useOpen();
  const task = useTask();
  const enterKey = useEnterKey();
  const { data: servers } = useModels();
  if (checks.length === 0) return null;
  const askKey = (provider: string) =>
    task.run(() =>
      enterKey((server) => server.provider === provider, { replaces: true }),
    );
  const isMissing = (provider: string) =>
    servers?.find((server) => server.provider === provider)?.keyStored ===
    false;
  return (
    <section className="section is-tight">
      <h2 className="t-head">{title}</h2>
      <Problem error={task.error} />
      <Table
        label={title}
        snug
        untitled
        columns={[
          { key: "result", title: "Result", width: "12%" },
          { key: "check", title: "Check", width: "26%" },
          { key: "found", title: "What rho found", width: "46%" },
          { key: "action", width: "16%", end: true },
        ]}
        rows={checks.map((check) => {
          const { icon, word } = RESULTS[check.status];
          const { provider, service } = check;
          return {
            // Several checks of keys and servers have the same name.
            id: [check.name, service?.type, service?.name].join(" "),
            check: checkName(check),
            result: (
              <span className={`result is-${check.status}`}>
                <Icon name={icon} />
                {word}
              </span>
            ),
            found: (
              <span className="reads selectable">
                {/* These can start with the name of a server. */}
                {check.group === "services"
                  ? check.message
                  : capital(check.message)}
              </span>
            ),
            action:
              check.problem === "key" && provider ? (
                <Button
                  size="sm"
                  disabled={task.running}
                  onClick={() => askKey(provider)}
                >
                  {isMissing(provider) ? "Enter key…" : "Replace key…"}
                </Button>
              ) : service && check.status !== "pass" ? (
                <FixCheck service={service} />
              ) : (
                (check.group === "models" || check.group === "sandbox") &&
                check.status === "fail" && (
                  <Button size="sm" onClick={() => open({ screen: "models" })}>
                    Open models
                  </Button>
                )
              ),
          };
        })}
      />
    </section>
  );
}

/** What rho lists can be newer than the check. */
function FixCheck({ service }: { service: ServiceRef }) {
  const { data: keys } = useKeys();
  const { data: servers } = useMcpServers();
  const problem = serviceProblem(service, keys, servers);
  return (
    problem && (
      <FixService
        service={service}
        problem={problem}
        back={{ screen: "check" }}
      />
    )
  );
}

function checkName({ name, group, provider }: Check): string {
  if (!provider) return name === "Models" ? "Model list" : name;
  return group === "models" ? `${provider}, from this Mac` : provider;
}
