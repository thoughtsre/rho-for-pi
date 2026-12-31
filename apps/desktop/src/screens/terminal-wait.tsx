import { type ReactNode, useEffect, useState } from "react";
import { Button, Icon, type IconName, Notice, Sheet } from "../design/index.ts";
import type { RhoError } from "../rho/client.ts";
import { toRhoError, useAbout, useRho } from "../rho/context.tsx";
import { Problem, useTerminalQuestion } from "./parts.tsx";

/** How often to ask whether `sbx` is done, in milliseconds. */
export const TERMINAL_CHECK = 3000;

/** The screen reports an error, but it might not be there yet. */
export function openTerminal(run: () => Promise<void>): Promise<void> {
  const terminal = run();
  terminal.catch(() => {});
  return terminal;
}

/** Says what to do in the terminal, where `sbx` asks for something. */
export function TerminalWait({
  icon = "key",
  title,
  children,
  question,
  hint,
  action,
  terminal: first,
  run,
  onDone,
  onLater,
}: {
  icon?: IconName;
  title: string;
  /** What `sbx` does there, and what happens afterwards. */
  children: ReactNode;
  /** What happens once macOS lets rho open the terminal. */
  question: string;
  /** What to do if the terminal is closed. */
  hint: string;
  /** Something to do if `sbx` got only halfway. */
  action?: ReactNode;
  /** Settles when the terminal is open, or didn't open. */
  terminal: Promise<void> | undefined;
  /** Open the terminal again, if it didn't open. */
  run: () => Promise<void>;
  /** For when rho can't see that it is done, so the user has to say it. */
  onDone?: (() => void) | undefined;
  onLater?: (() => void) | undefined;
}) {
  const rho = useRho();
  const { terminal } = useAbout();
  const [opening, setOpening] = useState(first);
  const [error, setError] = useState<RhoError>();
  const asks = useTerminalQuestion(opening !== undefined, question);

  useEffect(() => {
    let current = true;
    opening?.then(
      () => current && setOpening(undefined),
      (caught) => {
        if (!current) return;
        setOpening(undefined);
        setError(toRhoError(caught));
      },
    );
    return () => {
      current = false;
    };
  }, [opening]);

  const again = () => {
    setError(undefined);
    setOpening(openTerminal(run));
  };
  return (
    <Sheet centred>
      <div className="message">
        <Icon name={icon} size={88} />
        <div className="stack-2" role="status">
          <h1 className="t-title">{title}</h1>
          <p className="mid balance">{children}</p>
        </div>
        <Problem
          error={error}
          title={`rho couldn’t open ${terminal}`}
          action={
            <Button size="sm" onClick={again}>
              Try again
            </Button>
          }
        />
        {asks && <Notice>{asks}</Notice>}
        {action}
        <div className="line">
          {onDone && (
            <Button kind="main" onClick={onDone}>
              Done
            </Button>
          )}
          <Button onClick={() => rho.host.showTerminal().catch(console.error)}>
            Show {terminal}
          </Button>
          {onLater && (
            <Button kind="quiet" onClick={onLater}>
              Later
            </Button>
          )}
        </div>
        <p className="t-cap balance">{hint}</p>
      </div>
    </Sheet>
  );
}
