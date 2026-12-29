import { useEffect, useState } from "react";
import { Button, Icon, Notice, Sheet } from "../design/index.ts";
import type { ListedProvider, RhoError } from "../rho/client.ts";
import { toRhoError, useAbout, useModels, useRho } from "../rho/context.tsx";
import { serverName } from "../rho/text.ts";
import { Problem, useTerminalQuestion } from "./parts.tsx";
import { useOpen } from "./route.tsx";

/** How often to ask whether `sbx` has the key, in milliseconds. */
export const KEY_CHECK = 3000;

/**
 * Let `sbx` ask for a server's key in the terminal, and wait for it on the next
 * screen. Call it from a click. An effect could open two terminals.
 */
export function useEnterKey() {
  const rho = useRho();
  const open = useOpen();
  return async (
    isServer: (server: ListedProvider) => boolean,
    { replaces }: { replaces?: true } = {},
  ) => {
    const server = (await rho.models(false)).find(isServer);
    if (!server) return open({ screen: "models" });
    const { provider } = server;
    if (server.keyStored && !replaces)
      return open({ screen: "key-users", provider });
    open({
      screen: "enter-key",
      provider,
      // Without a key, the screen can see when there is one.
      ...(replaces && server.keyStored !== false && { replaces }),
      terminal: openTerminal(() => rho.setKey(provider)),
    });
  };
}

/** The screen reports an error, but it might not be there yet. */
function openTerminal(run: () => Promise<void>): Promise<void> {
  const terminal = run();
  terminal.catch(() => {});
  return terminal;
}

export function EnterKey({
  provider,
  replaces,
  terminal: first,
}: {
  provider: string;
  replaces?: true | undefined;
  terminal?: Promise<void> | undefined;
}) {
  const rho = useRho();
  const open = useOpen();
  const { terminal } = useAbout();
  const [opening, setOpening] = useState(first);
  const [error, setError] = useState<RhoError>();
  const { data: servers, loading } = useModels({ every: KEY_CHECK });
  const server = servers?.find((item) => item.provider === provider);
  const question = useTerminalQuestion(
    opening !== undefined,
    "sbx asks for the key there",
  );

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

  // sbx says only whether it has a key, so rho can't tell when one is replaced.
  const canTell = !replaces && server?.keyStored !== undefined;
  // An old result can be from before the key was deleted.
  const stored = !replaces && !loading && server?.keyStored === true;
  useEffect(() => {
    if (stored) open({ screen: "key-users", provider });
  }, [stored, open, provider]);

  const again = () => {
    setError(undefined);
    setOpening(openTerminal(() => rho.setKey(provider)));
  };
  const name = server ? serverName(server) : provider;
  return (
    <Sheet centred>
      <div className="message">
        <Icon name="key" size={88} />
        <div className="stack-2" role="status">
          <h1 className="t-title">Enter the key in {terminal}</h1>
          <p className="mid balance">
            sbx is asking for your {name} key there. It keeps the key on this
            Mac, and rho never sees it.{" "}
            {canTell || !server
              ? "This screen moves on when it’s done."
              : "Come back here when it’s done."}
          </p>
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
        {question && <Notice>{question}</Notice>}
        <div className="line">
          {server && !canTell && (
            <Button kind="main" onClick={() => open({ screen: "models" })}>
              Done
            </Button>
          )}
          <Button onClick={() => rho.host.showTerminal().catch(console.error)}>
            Show {terminal}
          </Button>
          {canTell && (
            <Button kind="quiet" onClick={() => open({ screen: "models" })}>
              Later
            </Button>
          )}
        </div>
        <p className="t-cap balance">
          If you close it, choose {replaces ? "Replace key" : "Enter key"} in
          Models to try again.
        </p>
      </div>
    </Sheet>
  );
}
