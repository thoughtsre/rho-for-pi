import { type ReactNode, useEffect, useState } from "react";
import { oneLine } from "../../../../src/core/text.ts";
import {
  Button,
  Icon,
  Notice,
  Row,
  Sheet,
  Status,
  Tag,
} from "../design/index.ts";
import type { ListedProvider } from "../rho/client.ts";
import {
  useAbout,
  useLoaded,
  useModels,
  useProfiles,
  useProjects,
  useRho,
  useSandboxes,
  useShortPath,
} from "../rho/context.tsx";
import {
  type Launch,
  STEPS,
  type Step,
  useLaunches,
} from "../rho/launches.tsx";
import { capital, count, firstModel, folderName, list } from "../rho/text.ts";
import { ResetSandbox } from "./delete-dialogs.tsx";
import {
  Problem,
  SameCommand,
  useTerminalQuestion,
  WhyListed,
} from "./parts.tsx";
import { type Route, useOpen } from "./route.tsx";
import { FixService, useMissingServices } from "./service-problems.tsx";

/** A project lists a key or server that rho can't give it. */
const MISSING_SERVICE = ["unknown-key", "unknown-server", "host-server"];

/** One launch, step by step. Closes when Pi's terminal is open. */
export function LaunchScreen({ id, folder }: { id: string; folder: string }) {
  const open = useOpen();
  const launches = useLaunches();
  const short = useShortPath();
  const { data: projects } = useProjects();
  const launch = launches.find(folder);
  const phase = launch?.phase;
  const profile = projects?.find((project) => project.id === id)?.profile;
  const back = () => open({ screen: "project", id });

  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the launch ends
  useEffect(() => {
    if (phase === "open") {
      const timer = setTimeout(back, 900);
      return () => clearTimeout(timer);
    }
    if (!phase) back();
  }, [phase]);

  if (!launch) return <Sheet />;
  const failed = phase === "failed";
  const missesService =
    failed && MISSING_SERVICE.includes(launch.error?.code ?? "");
  const noModel = failed && launch.error?.code === "no-allowed-model";
  return (
    <Sheet
      title={folderName(folder)}
      about={
        <span className="line is-wide">
          <span className="mono reads">{short(folder)}</span>
          {profile && <Tag>{profile}</Tag>}
        </span>
      }
      actions={
        phase === "working" && (
          <Button kind="quiet" onClick={() => launches.cancel(folder)}>
            Cancel
          </Button>
        )
      }
    >
      {noModel ? (
        <NoModel launch={launch} />
      ) : missesService ? (
        <MissingServices launch={launch} />
      ) : (
        <section className="section narrow">
          {failed ? (
            <Reason launch={launch} />
          ) : (
            <h2 className="t-head">Launching Pi</h2>
          )}
          <ol aria-live="polite">
            {STEPS.map((step, index) => (
              <LaunchStep
                key={step}
                number={index + 1}
                step={step}
                launch={launch}
              />
            ))}
          </ol>
          {failed && <WhatNow launch={launch} />}
        </section>
      )}
      {!failed && launch.target.worktree === undefined && (
        <SameCommand command={`rho launch ${id}`} />
      )}
    </Sheet>
  );
}

function LaunchStep({
  number,
  step,
  launch,
}: {
  number: number;
  step: Step;
  launch: Launch;
}) {
  const { terminal } = useAbout();
  const short = useShortPath();
  const { data: servers } = useModels();
  const at = STEPS.indexOf(launch.step);
  const mine = STEPS.indexOf(step);
  const state =
    launch.phase === "open" || mine < at
      ? "done"
      : mine > at
        ? "later"
        : launch.phase === "failed"
          ? "bad"
          : "now";
  const question = useTerminalQuestion(step === "open" && state === "now");
  const words: Record<Step, [title: string, note: ReactNode]> = {
    folder: [
      "Check the folder",
      `Only ${short(launch.folder)} will be open to Pi.`,
    ],
    sandbox: ["Start the sandbox", sandboxNote(launch, state)],
    copy: ["Copy resources and settings", launch.plan && copyNote(launch.plan)],
    network: [
      (launch.plan?.hosts.length ?? 1) === 1
        ? "Allow the model provider"
        : "Allow the model providers",
      launch.plan && (
        <>
          {networkNote(launch.plan, servers)}
          {servicesNote(launch.plan)}
        </>
      ),
    ],
    open: [
      `Open Pi in ${terminal}`,
      question ??
        (launch.plan &&
          `With ${launch.plan.model.split("/").slice(1).join("/")}. Pi installs any missing package first.`),
    ],
  };
  const [title, note] = words[step];
  return (
    <li className={`step is-${state}`}>
      <span className={`step-number is-${state}`}>
        {state === "done" && <Icon name="check" />}
        {state === "bad" && <Icon name="cross" />}
        {state === "now" && <Status status="starting" ringOnly size={28} />}
        {state === "later" && number}
      </span>
      <div className="rho-grow">
        <div className="step-title">{title}</div>
        {note && <div className="t-cap reads">{note}</div>}
      </div>
      <span className="t-cap">
        {{ done: "Done", now: "Now", bad: "Stopped here", later: "" }[state]}
      </span>
    </li>
  );
}

/** Such as `workstation:8000. Providers with an API key stay blocked.` */
function networkNote(
  { hosts, blocked }: NonNullable<Launch["plan"]>,
  servers: ListedProvider[] | undefined,
): string {
  const allowed = hosts.join(", ");
  if (blocked.length === 0) return allowed;
  const some = servers?.some(
    ({ needsKey, host }) => needsKey && hosts.includes(host),
  );
  return `${allowed}. ${some ? "Other providers" : "Providers"} with an API key stay blocked.`;
}

/** The keys and servers that Pi gets, in the same step. */
function servicesNote({
  keys = [],
  mcpServers = [],
}: NonNullable<Launch["plan"]>): string {
  const names = [...mcpServers, ...keys].map(oneLine);
  return names.length > 0 ? ` Pi also gets ${list(names)}.` : "";
}

function sandboxNote(
  { was, error }: Launch,
  state: string,
): string | undefined {
  if (state === "bad")
    return error?.code === "wrong-mounts"
      ? "It can open the wrong folders."
      : error?.code === "open-sandbox"
        ? "An older rho made it."
        : undefined;
  if (state === "now") return "Making a new one can take a minute.";
  if (was === "missing") return "rho made a new one.";
  if (was === "stopped") return "It was stopped. Its sessions are still there.";
  return was && "It was running already.";
}

function copyNote({
  resources,
  packages,
  settings,
}: NonNullable<Launch["plan"]>): string {
  const parts = [
    resources > 0 && count(resources, "resource"),
    packages > 0 && count(packages, "package"),
    settings > 0 && count(settings, "setting"),
  ].filter((part) => part !== false);
  return parts.length > 0
    ? list(parts)
    : "Only your list of models. This project has no resources.";
}

/** Why a launch stopped. */
function Reason({ launch }: { launch: Launch }) {
  const { error, folder } = launch;
  const name = folderName(folder);
  if (error?.code === "wrong-mounts") {
    return (
      <Notice tone="error" title="rho won’t use this sandbox">
        It should only be able to open {name}, but it has other folders. Reset
        it to get a clean one.
      </Notice>
    );
  }
  if (error?.code === "open-sandbox") {
    return (
      <Notice tone="error" title="This sandbox is too open">
        An older version of rho made it. Code inside can attach any MCP server
        in sbx by itself, and use your logins. A new sandbox can’t. Reset it to
        get one.
      </Notice>
    );
  }
  return (
    <Notice tone="error" title={`Can’t launch ${name}`}>
      <p className="reads selectable">{capital(error?.message ?? "")}</p>
    </Notice>
  );
}

/** What to do if a project may use none of the user's models. */
function NoModel({ launch: { folder, target, error } }: { launch: Launch }) {
  const rho = useRho();
  const open = useOpen();
  const launches = useLaunches();
  const id = target.project;
  const { data: project } = useLoaded(`project ${id}`, () => rho.project(id));
  const { data: profiles } = useProfiles();
  const { data: servers } = useModels();
  const name = folderName(folder);
  const profile = profiles?.find((item) => item.name === project?.profile);
  // The profile can have a list by now that the project doesn't have yet.
  const isReady =
    profile?.models !== undefined &&
    firstModel(profile.models, servers) !== undefined;
  const mustCreate =
    profiles !== undefined &&
    !profile &&
    !profiles.some(({ models }) => models && firstModel(models, servers));
  // The first step is about the project's own profile, or a new one.
  const edit = (
    <Button
      kind={isReady ? "standard" : "main"}
      onClick={() =>
        open({
          screen: "profile",
          ...(profile && { name: profile.name }),
          choose: true,
          back: { screen: "launch", id, folder },
        })
      }
    >
      {profile ? "Choose models…" : "Create a profile"}
    </Button>
  );
  return (
    <section className="stack-5 narrow">
      <Notice tone="error" title="This project has no model to use">
        {project?.models ? (
          <p className="reads selectable">{capital(error?.message ?? "")}</p>
        ) : (
          <>
            <p>{name} doesn’t list any model.</p>
            <WhyListed />
          </>
        )}
      </Notice>
      <ol>
        {profile && (
          <NextStep
            number={1}
            done={isReady}
            title={`Choose models for the ${profile.name} profile`}
            note="Pi starts with the first one."
            action={edit}
          />
        )}
        {mustCreate && (
          <NextStep
            number={1}
            title="Create a profile that lists models"
            note="It doesn’t need any resources."
            action={edit}
          />
        )}
        <NextStep
          number={profile || mustCreate ? 2 : 1}
          title={
            profile
              ? `Apply ${profile.name} to ${name} again`
              : mustCreate
                ? `Apply it to ${name}`
                : `Apply a profile that lists models to ${name}`
          }
          note={
            profile
              ? "The project has its own copy of the list."
              : "The project gets its own copy of the list."
          }
          action={
            <Button
              kind={isReady || !(profile || mustCreate) ? "main" : "standard"}
              onClick={() => open({ screen: "project", id, apply: true })}
            >
              Apply a profile
            </Button>
          }
        />
      </ol>
      <p className="mid">
        Or{" "}
        <button
          type="button"
          className="link is-inline"
          onClick={() => open({ screen: "add-server" })}
        >
          add a provider that needs no key
        </button>
        . Every project {project?.models ? "without a list " : ""}can use its
        models.
      </p>
      <div>
        <Button kind="quiet" onClick={() => launches.dismiss(folder)}>
          Not now
        </Button>
      </div>
    </section>
  );
}

/** What to do if the project lists a key or server that rho can't give it. */
function MissingServices({ launch }: { launch: Launch }) {
  const rho = useRho();
  const open = useOpen();
  const launches = useLaunches();
  const { folder, target, latest, error } = launch;
  const id = target.project;
  const { data: project } = useLoaded(`project ${id}`, () => rho.project(id));
  const { data: profiles } = useProfiles();
  const { missing, error: problem } = useMissingServices(project);
  const name = folderName(folder);
  const profile = profiles?.find((item) => item.name === project?.profile);
  const back: Route = { screen: "launch", id, folder };
  const isReady = missing?.length === 0;
  return (
    <section className="stack-5 narrow">
      {isReady ? (
        <Notice icon="check" title="Everything is here now">
          Launch {name} again.
        </Notice>
      ) : (
        <Notice
          tone="error"
          title={`${name} lists something that Pi can’t use`}
        >
          {missing
            ? "Pi hasn’t started. Fix these first."
            : capital(error?.message ?? "")}
        </Notice>
      )}
      <Problem error={problem} />
      {missing && missing.length > 0 && (
        <ul>
          {missing.map((found) => (
            <Row
              key={`${found.service.type} ${found.service.name}`}
              title={oneLine(found.service.name)}
              note={found.problem.text}
              action={<FixService {...found} back={back} />}
            />
          ))}
        </ul>
      )}
      {!isReady && (
        <p className="mid">
          Or{" "}
          {profile ? (
            <>
              <button
                type="button"
                className="link is-inline"
                onClick={() =>
                  open({
                    ...{ screen: "profile", name: profile.name },
                    ...{ choose: "services", back },
                  })
                }
              >
                take them out of {profile.name}
              </button>
              , and then{" "}
            </>
          ) : (
            "use a profile without them, and "
          )}
          <button
            type="button"
            className="link is-inline"
            onClick={() => open({ screen: "project", id, apply: true })}
          >
            apply it to {name}
          </button>{" "}
          with Reset. An update keeps what the project lists.
        </p>
      )}
      <div className="line">
        <Button
          kind="main"
          disabled={missing !== undefined && !isReady}
          onClick={() => launches.start(target, folder, latest)}
        >
          Launch again
        </Button>
        <Button kind="quiet" onClick={() => launches.dismiss(folder)}>
          Not now
        </Button>
      </div>
    </section>
  );
}

function NextStep({
  number,
  done = false,
  title,
  note,
  action,
}: {
  number: number;
  done?: boolean;
  title: string;
  note: string;
  action: ReactNode;
}) {
  return (
    <li className="step">
      <span className={done ? "step-number is-done" : "step-number"}>
        {done ? <Icon name="check" label="Done" /> : number}
      </span>
      <div className="rho-grow">
        <div className="step-title">{title}</div>
        <div className="mid">{note}</div>
      </div>
      {action}
    </li>
  );
}

function WhatNow({ launch }: { launch: Launch }) {
  const open = useOpen();
  const launches = useLaunches();
  const { data: sandboxes } = useSandboxes();
  const [resetting, setResetting] = useState(false);
  const { folder, target, latest, error } = launch;
  const again = () => launches.start(target, folder, latest);
  const mustReset =
    error?.code === "wrong-mounts" || error?.code === "open-sandbox";
  const sandbox = sandboxes?.find(({ workspace }) => workspace === folder);
  return (
    <div className="section">
      <div className="line">
        {mustReset && sandbox ? (
          <Button kind="delete" onClick={() => setResetting(true)}>
            Reset sandbox
          </Button>
        ) : error?.code === "no-model" ? (
          <Button kind="main" onClick={() => open({ screen: "add-server" })}>
            Add a provider
          </Button>
        ) : (
          <Button kind="main" onClick={again}>
            Try again
          </Button>
        )}
        <Button kind="quiet" onClick={() => launches.dismiss(folder)}>
          Not now
        </Button>
      </div>
      {mustReset && (
        <p className="t-cap">
          Resetting deletes this sandbox’s sessions and anything installed in
          it. Your folder stays as it is.
        </p>
      )}
      {resetting && sandbox && (
        <ResetSandbox
          name={sandbox.name}
          folder={folder}
          onClose={() => setResetting(false)}
          onDone={again}
        />
      )}
    </div>
  );
}
