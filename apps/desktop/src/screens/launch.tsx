import { type ReactNode, useEffect, useState } from "react";
import { Button, Icon, Notice, Sheet, Status, Tag } from "../design/index.ts";
import {
  useAbout,
  useProjects,
  useSandboxes,
  useShortPath,
} from "../rho/context.tsx";
import {
  type Launch,
  STEPS,
  type Step,
  useLaunches,
} from "../rho/launches.tsx";
import { capital, count, folderName, list } from "../rho/text.ts";
import { ResetSandbox } from "./delete-dialogs.tsx";
import { SameCommand, useTerminalQuestion } from "./parts.tsx";
import { useOpen } from "./route.tsx";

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
        ? "Allow the model server"
        : "Allow the model servers",
      launch.plan?.hosts.join(", "),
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

function sandboxNote(
  { was, error }: Launch,
  state: string,
): string | undefined {
  if (state === "bad")
    return error?.code === "wrong-mounts"
      ? "It can open the wrong folders."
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
  return (
    <Notice tone="error" title={`Can’t launch ${name}`}>
      <p className="reads selectable">{capital(error?.message ?? "")}</p>
    </Notice>
  );
}

function WhatNow({ launch }: { launch: Launch }) {
  const open = useOpen();
  const launches = useLaunches();
  const { data: sandboxes } = useSandboxes();
  const [resetting, setResetting] = useState(false);
  const { folder, target, latest, error } = launch;
  const again = () => launches.start(target, folder, latest);
  const sandbox = sandboxes?.find(({ workspace }) => workspace === folder);
  return (
    <div className="section">
      <div className="line">
        {error?.code === "wrong-mounts" && sandbox ? (
          <Button kind="delete" onClick={() => setResetting(true)}>
            Reset sandbox
          </Button>
        ) : error?.code === "no-model" ? (
          <Button kind="main" onClick={() => open({ screen: "add-server" })}>
            Add a server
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
      {error?.code === "wrong-mounts" && (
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
