import { type ReactNode, useEffect, useState } from "react";
import { whyListed } from "../../../../src/core/model-keys.ts";
import { oneLine } from "../../../../src/core/text.ts";
import { Button, Command, Notice, Radio } from "../design/index.ts";
import type { ListedProvider, RhoError } from "../rho/client.ts";
import { useAbout, useModels, useShortPath } from "../rho/context.tsx";
import { capital, needsList } from "../rho/text.ts";

/** A problem in rho's own words. */
export function Problem({
  error,
  title,
  action,
}: {
  error: RhoError | undefined;
  title?: string;
  action?: ReactNode;
}) {
  if (!error) return null;
  return (
    <Notice tone="error" title={title} action={action}>
      <p className="reads selectable">{capital(error.message)}</p>
    </Notice>
  );
}

/** What a check of the core says about something in a form, if it isn't right. */
export function problemWith(check: () => unknown): string | undefined {
  try {
    check();
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * Why only a profile can give a project a model that needs an API key. For one
 * server, or for all that need a key.
 */
export function WhyListed({ server }: { server?: ListedProvider }) {
  const { data: servers = [] } = useModels();
  const keyed = server
    ? [server]
    : servers.filter(
        ({ needsKey, models }) => needsKey && models.some(({ added }) => added),
      );
  if (keyed.length === 0) return null;
  const named = keyed.map(({ provider, host }) => ({ name: provider, host }));
  return <p>{oneLine(whyListed(named, needsList(servers)))}</p>;
}

/** For a dialog whose plan changed after the user looked. */
export function Changed({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <Notice tone="warn">
      Something changed since you looked, so rho did nothing. This is what it
      would do now.
    </Notice>
  );
}

/** The command that does the same. Only for people who have rho in their shell. */
export function SameCommand({ command }: { command: string }) {
  const { hasCommand } = useAbout();
  if (!hasCommand) return null;
  return (
    <div className="bottom narrow section">
      <Command>{command}</Command>
      <p className="t-cap">The same thing from the command line.</p>
    </div>
  );
}

/** Names in bold, such as `anthropic and github`. */
export function Names({ names }: { names: string[] }) {
  return names.map((name, index) => (
    <span key={name}>
      {index > 0 && (index === names.length - 1 ? " and " : ", ")}
      <strong className="inline">{name}</strong>
    </span>
  ));
}

/** What the user wants to do with files in `.pi/` that rho would replace. */
export function useOverwrites() {
  // Once they are kept, the plan doesn't name them any more.
  const [kept, setKept] = useState<string[]>();
  const [replaces, setReplaces] = useState(false);
  return {
    kept,
    replaces,
    keep: (files: string[]) => {
      setKept(files);
      setReplaces(false);
    },
    replace: () => {
      setKept(undefined);
      setReplaces(true);
    },
    /** Ask again, because the plan is for something else now. */
    reset: () => {
      setKept(undefined);
      setReplaces(false);
    },
  };
}

type OverwriteState = ReturnType<typeof useOverwrites>;

/** Whether the user still has to say what to do. */
export function mustAnswer(
  { kept, replaces }: OverwriteState,
  plan: { overwrites: string[] } | undefined,
): boolean {
  return Boolean(plan?.overwrites.length) && !kept && !replaces;
}

export function OverwriteQuestion({
  state: { kept, replaces, keep, replace },
  plan,
}: {
  state: OverwriteState;
  plan: { overwrites: string[] } | undefined;
}) {
  const short = useShortPath();
  const files = kept ?? plan?.overwrites ?? [];
  if (files.length === 0) return null;
  return (
    <div className="section">
      <Notice
        tone="warn"
        title="These are in the folder already, and differ from the profile’s"
      >
        <ul>
          {files.map((file) => (
            <li key={file} className="mono reads">
              {short(file)}
            </li>
          ))}
        </ul>
      </Notice>
      <div role="radiogroup" aria-label="What to do with these files">
        <Radio
          className="is-row"
          name="overwrite"
          checked={kept !== undefined}
          onChange={() => keep(files)}
          note="Pi uses the versions in the folder."
        >
          Keep what is there
        </Radio>
        <Radio
          className="is-row"
          name="overwrite"
          checked={replaces}
          onChange={replace}
          note="Your versions are lost, unless Git has them."
        >
          Replace them
        </Radio>
      </div>
    </div>
  );
}

/** What to do when a terminal takes long to open. The first time, macOS asks. */
export function useTerminalQuestion(
  opening: boolean,
  then = "Pi opens there",
): string | undefined {
  const { terminal } = useAbout();
  const [isLate, setLate] = useState(false);
  useEffect(() => {
    if (!opening) return;
    const timer = setTimeout(() => setLate(true), 3000);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [opening]);
  if (!isLate) return undefined;
  return `Is macOS asking whether rho can control ${terminal}? Allow it, and ${then}.`;
}

/** Facts in two columns. Leaves out the empty ones. */
export function Facts({
  facts,
  look,
}: {
  facts: [title: string, value: ReactNode][];
  look?: "is-wide" | "is-boxed";
}) {
  return (
    <dl className={`facts ${look ?? ""}`}>
      {facts
        .filter(([, value]) => value)
        .map(([title, value]) => (
          <div key={title} style={{ display: "contents" }}>
            <dt>{title}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

/** The two buttons of a dialog that deletes something. */
export function DeleteActions({
  keep,
  remove,
  ready,
  working,
  onClose,
  onDelete,
}: {
  keep: string;
  remove: string;
  ready: boolean;
  /** What the button says meanwhile, because a sandbox can take a while. */
  working: string | false;
  onClose: () => void;
  onDelete: () => void;
}) {
  return (
    <>
      <Button onClick={onClose}>{keep}</Button>
      <Button
        kind="delete"
        disabled={!ready || working !== false}
        onClick={onDelete}
      >
        {working || remove}
      </Button>
    </>
  );
}
