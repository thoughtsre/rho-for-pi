import { useEffect, useState } from "react";
import {
  Button,
  Command,
  CopyButton,
  Mark,
  Notice,
  Row,
  Sheet,
} from "../design/index.ts";
import type { WizardStatus } from "../rho/client.ts";
import {
  useAbout,
  useLoaded,
  useModels,
  useRho,
  useShortPath,
  useTask,
} from "../rho/context.tsx";
import { hasModels, startModel } from "../rho/text.ts";
import { Problem, SameCommand, useTerminalQuestion } from "./parts.tsx";
import { Ended, ReviewChanges } from "./review.tsx";
import { useOpen } from "./route.tsx";

/** How long rho may take to say that its terminal is open. */
const OPENING = 30_000;

export function AskPi() {
  const rho = useRho();
  const task = useTask();
  const [openedAt, setOpenedAt] = useState(0);
  const [watching, setWatching] = useState(false);
  // Saving and discarding delete the draft, so the status doesn't tell them apart.
  const [ended, setEnded] = useState<"saved" | "discarded">();
  const { data: status, error } = useLoaded("wizard", rho.wizardStatus, {
    every: watching ? 3000 : undefined,
  });
  const opening = Date.now() - openedAt < OPENING && status?.state === "none";
  const isOpen = status?.state === "open" || opening;
  useEffect(() => setWatching(isOpen), [isOpen]);
  useEffect(() => {
    if (status && status.state !== "none") setOpenedAt(0);
  }, [status]);

  const start = async () => {
    if (await task.run(rho.openWizard)) setOpenedAt(Date.now());
  };
  if (!status) {
    return (
      <Sheet title={error && "Ask Pi"}>
        <Problem error={error} />
      </Sheet>
    );
  }
  if (ended) return <Ended how={ended} />;
  if (isOpen) return <AtWork />;
  if (status.state === "waiting") return <ReviewChanges onEnd={setEnded} />;
  if (status.state === "interrupted") return <Interrupted />;
  if (status.state === "unusable") {
    return (
      <DraftKept
        status={status}
        reason="rho can’t read this draft, so it can’t save anything from it."
      />
    );
  }
  return <Ask onStart={start} task={task} />;
}

const EXAMPLES = [
  "Make me a profile for writing",
  "Which of my skills would suit a research project?",
  "Turn my release checklist into a skill",
];

function Ask({
  onStart,
  task,
}: {
  onStart: () => void;
  task: ReturnType<typeof useTask>;
}) {
  const { terminal } = useAbout();
  const open = useOpen();
  const { data: models } = useModels();
  const question = useTerminalQuestion(task.running);
  const hasModel = !models || startModel(models);
  return (
    <Sheet
      title="Ask Pi"
      about="Say what you want in your own words, and Pi sets it up for you to check."
      actions={
        <Button
          kind="launch"
          icon="terminal"
          disabled={task.running || !hasModel}
          onClick={onStart}
        >
          Open Pi in {terminal}
        </Button>
      }
    >
      <Problem error={task.error} />
      {question && <Notice>{question}</Notice>}
      {!hasModel && (
        <Notice
          tone="warn"
          action={
            <Button size="sm" onClick={() => open({ screen: "add-server" })}>
              Add a provider
            </Button>
          }
        >
          {hasModels(models)
            ? "Pi needs a model here that needs no API key."
            : "Pi needs a model first."}
        </Notice>
      )}
      <div className="columns is-far">
        <section className="stack-6 ask-main">
          <ol>
            <AskStep number={1} title="Pi gets a copy of your settings">
              It works in a sandbox of its own, with a model that needs no API
              key.
            </AskStep>
            <AskStep number={2} title="Tell Pi what you want">
              Ask questions too. It can read everything in your library.
            </AskStep>
            <AskStep number={3} title="Exit Pi, then check the changes here">
              Nothing is saved until you say so.
            </AskStep>
          </ol>
          <div className="lines">
            <h2 className="t-head">Things to ask for</h2>
            <ul>
              {EXAMPLES.map((text) => (
                <Row
                  key={text}
                  title={text}
                  action={
                    <CopyButton quiet text={text} label={`Copy: ${text}`} />
                  }
                />
              ))}
            </ul>
          </div>
        </section>
        <section className="stack-5 side-column">
          <Can
            title="Pi can change"
            items={["Your library", "Your profiles", "Your model providers"]}
          />
          <Can
            title="Pi can’t"
            items={[
              "See your projects or other files",
              "Apply a profile to a project",
              "Add a provider that needs an API key",
              "Save anything without you",
            ]}
          />
        </section>
      </div>
      <SameCommand command="rho wizard" />
    </Sheet>
  );
}

function AskStep({
  number,
  title,
  children,
}: {
  number: number;
  title: string;
  children: string;
}) {
  return (
    <li className="step">
      <span className="step-number">{number}</span>
      <div className="rho-grow">
        <div className="step-title">{title}</div>
        <div className="mid">{children}</div>
      </div>
    </li>
  );
}

function Can({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <h2 className="t-head">{title}</h2>
      <ul>
        {items.map((item) => (
          <Row key={item} title={item} />
        ))}
      </ul>
    </div>
  );
}

function AtWork() {
  const rho = useRho();
  const { terminal } = useAbout();
  return (
    <Sheet centred>
      <div className="message">
        <Mark size={64} state="running" live />
        <div className="stack-2">
          <h1 className="t-title">Pi is open in {terminal}</h1>
          <p className="mid balance">
            It’s working on a copy of your settings. When you’re done, exit Pi
            and come back here to check what it changed.
          </p>
        </div>
        <Button onClick={() => rho.host.showTerminal().catch(console.error)}>
          Show {terminal}
        </Button>
        <p className="t-cap balance">
          If you change the same settings yourself in the meantime, rho won’t be
          able to save Pi’s version.
        </p>
      </div>
    </Sheet>
  );
}

/** The terminal was closed while Pi was open, so its sandbox is still there. */
function Interrupted() {
  const rho = useRho();
  const task = useTask();
  return (
    <Sheet title="Ask Pi">
      <section className="stack-5 narrow">
        <Notice tone="warn" title="Pi’s terminal was closed">
          Its changes so far are still there. rho has to delete Pi’s sandbox
          before you can check them.
        </Notice>
        <Problem error={task.error} />
        <div className="line">
          <Button
            kind="main"
            disabled={task.running}
            onClick={() => task.run(rho.finishWizard)}
          >
            {task.running ? "Getting the changes…" : "Check the changes"}
          </Button>
        </div>
      </section>
    </Sheet>
  );
}

/** Pi's changes can't be saved. The user can still copy from them. */
export function DraftKept({
  status,
  reason,
}: {
  status: Pick<WizardStatus, "draft">;
  reason: string;
}) {
  const rho = useRho();
  const open = useOpen();
  const short = useShortPath();
  const task = useTask();
  const { draft } = status;
  return (
    <Sheet
      title="Ask Pi"
      about="Say what you want in your own words, and Pi sets it up for you to check."
    >
      <section className="stack-5 narrow">
        <Notice tone="error" title="Pi’s changes weren’t saved">
          <p className="reads">{reason}</p>
        </Notice>
        <div className="lines">
          <h2 className="t-head">Pi’s draft is still here</h2>
          <p className="mid">
            You can copy anything you need out of it. Starting again discards
            it, and gives Pi a new copy of your settings.
          </p>
        </div>
        {draft && (
          <Command
            action={
              <Button
                size="sm"
                onClick={() =>
                  rho.host.showInFinder(draft).catch(console.error)
                }
              >
                Show in Finder
              </Button>
            }
          >
            {short(draft)}
          </Command>
        )}
        <Problem error={task.error} />
        <div className="line">
          <Button
            kind="main"
            disabled={task.running}
            onClick={() => task.run(rho.discardWizard)}
          >
            Discard and start again
          </Button>
          <Button kind="quiet" onClick={() => open({ screen: "profiles" })}>
            Not now
          </Button>
        </div>
      </section>
    </Sheet>
  );
}
