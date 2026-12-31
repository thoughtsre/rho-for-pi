import { useEffect } from "react";
import type { ListedProvider } from "../rho/client.ts";
import { useAbout, useModels, useRho } from "../rho/context.tsx";
import { serverName } from "../rho/text.ts";
import { useOpen } from "./route.tsx";
import {
  openTerminal,
  TERMINAL_CHECK,
  TerminalWait,
} from "./terminal-wait.tsx";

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
  const { data: servers, loading } = useModels({ every: TERMINAL_CHECK });
  const server = servers?.find((item) => item.provider === provider);

  // sbx says only whether it has a key, so rho can't tell when one is replaced.
  const canTell = !replaces && server?.keyStored !== undefined;
  // An old result can be from before the key was deleted.
  const stored = !replaces && !loading && server?.keyStored === true;
  useEffect(() => {
    if (stored) open({ screen: "key-users", provider });
  }, [stored, open, provider]);

  const leave = () => open({ screen: "models" });
  const name = server ? serverName(server) : provider;
  return (
    <TerminalWait
      title={`Enter the key in ${terminal}`}
      question="sbx asks for the key there"
      hint={`If you close it, choose ${replaces ? "Replace key" : "Enter key"} in Models to try again.`}
      terminal={first}
      run={() => rho.setKey(provider)}
      onDone={server && !canTell ? leave : undefined}
      onLater={canTell ? leave : undefined}
    >
      sbx is asking for your {name} key there. It keeps the key on this Mac, and
      rho never sees it.{" "}
      {canTell || !server
        ? "This screen moves on when it’s done."
        : "Come back here when it’s done."}
    </TerminalWait>
  );
}
