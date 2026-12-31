import { useEffect } from "react";
import { Button, Notice } from "../design/index.ts";
import type { ListedServer, NewKey, NewMcpServer, Rho } from "../rho/client.ts";
import { useAbout, useKeys, useMcpServers, useRho } from "../rho/context.tsx";
import { type Route, type ServiceRef, useOpen } from "./route.tsx";
import {
  openTerminal,
  TERMINAL_CHECK,
  TerminalWait,
} from "./terminal-wait.tsx";

/** What `sbx` asks in the terminal. */
export type Ask =
  | { is: "add-key"; key: NewKey }
  /** `replaces` is there if `sbx` has a key already. */
  | { is: "set-key"; name: string; replaces?: boolean }
  | { is: "add-server"; server: NewMcpServer; signsIn: boolean }
  /** `again` is there if the login works, as far as `sbx` knows. */
  | { is: "sign-in"; name: string; again?: boolean };

function run(rho: Rho, ask: Ask): Promise<void> {
  switch (ask.is) {
    case "add-key":
      return rho.addKey(ask.key);
    case "set-key":
      return rho.setKey(ask.name);
    case "add-server":
      return rho.addMcpServer(ask.server);
    case "sign-in":
      return rho.signInToMcp(ask.name);
  }
}

function serviceOf(ask: Ask): ServiceRef {
  switch (ask.is) {
    case "add-key":
      return { type: "key", name: ask.key.name };
    case "set-key":
      return { type: "key", name: ask.name };
    case "add-server":
      return { type: "server", name: ask.server.name };
    case "sign-in":
      return { type: "server", name: ask.name };
  }
}

/**
 * Let `sbx` ask for a key or login in the terminal, and wait for it on the next
 * screen. Call it from a click. An effect could open two terminals.
 */
export function useEnterService() {
  const rho = useRho();
  const open = useOpen();
  return (ask: Ask, back?: Route | undefined) =>
    open({
      screen: "enter-service",
      ask,
      back,
      terminal: openTerminal(() => run(rho, ask)),
    });
}

/** Whether `sbx` has done what it was asked. */
function isDone(
  ask: Ask,
  stored: boolean | undefined,
  server: ListedServer | undefined,
): boolean {
  switch (ask.is) {
    case "add-key":
      return stored === true;
    case "set-key":
      return !ask.replaces && stored === true;
    case "add-server":
      // rho removes one again that is somewhere else than the address said.
      return (
        server?.status === "ready" &&
        !server.onHost &&
        server.host === new URL(ask.server.url).host
      );
    case "sign-in":
      return !ask.again && server?.status === "ready";
  }
}

export function EnterService({
  ask,
  back,
  terminal: first,
}: {
  ask: Ask;
  /** Where to go once it is done, instead of choosing who can use it. */
  back?: Route | undefined;
  terminal?: Promise<void> | undefined;
}) {
  const rho = useRho();
  const open = useOpen();
  const { terminal } = useAbout();
  const enter = useEnterService();
  const service = serviceOf(ask);
  const isKey = service.type === "key";
  const every = TERMINAL_CHECK;
  const keys = useKeys(isKey ? { every } : {});
  const servers = useMcpServers(isKey ? {} : { every });
  const loading = isKey ? keys.loading : servers.loading;
  const key = keys.data?.find(({ variable }) => variable === service.name);
  const server = servers.data?.find(({ name }) => name === service.name);

  const signsIn =
    ask.is === "sign-in" || (ask.is === "add-server" && ask.signsIn);
  // An old result can be from before the terminal opened.
  const done = !loading && isDone(ask, key?.stored, server);
  const next: Route = back ?? {
    screen: "service-users",
    service,
    ...(signsIn && { signedIn: true }),
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when it is done
  useEffect(() => {
    if (done) open(next);
  }, [done]);

  // sbx doesn't say when a key or login is replaced.
  const isRepeated =
    (ask.is === "set-key" && ask.replaces) ||
    (ask.is === "sign-in" && ask.again);
  // sbx has the server, but doesn't say that it works.
  const isUnsure =
    ask.is === "add-server" &&
    server !== undefined &&
    !server.onHost &&
    (server.status === "unknown" || server.status === "needs-key");
  const isHalfway = ask.is === "add-server" && server?.status === "needs-login";
  const leave = () => open(back ?? { screen: "services" });
  const hasKey = isKey || (ask.is === "add-server" && ask.server.header);
  const title = hasKey
    ? `Enter the key in ${terminal}`
    : signsIn
      ? `Sign in to ${service.name} in your browser`
      : `Adding ${service.name} in ${terminal}`;
  return (
    <TerminalWait
      icon={hasKey ? "key" : "services"}
      title={title}
      question={
        hasKey ? "sbx asks for the key there" : "sbx does the rest there"
      }
      hint={
        ask.is === "add-server"
          ? `If it doesn’t work, ${terminal} says why. Choose Later to go back.`
          : "If you close it, you can try again from Services."
      }
      terminal={first}
      run={() => run(rho, ask)}
      onDone={isRepeated ? leave : isUnsure ? () => open(next) : undefined}
      onLater={isRepeated || isUnsure ? undefined : leave}
      action={
        isHalfway ? (
          <Notice
            tone="warn"
            title={`You aren’t signed in to ${service.name} yet`}
            action={
              <Button
                size="sm"
                onClick={() =>
                  enter({ is: "sign-in", name: service.name }, back)
                }
              >
                Sign in…
              </Button>
            }
          >
            sbx has the server. If your browser didn’t open, sign in from here.
          </Notice>
        ) : (
          isUnsure && (
            <Notice tone="warn">
              {`sbx has ${service.name}, but it may not be ready.`}
            </Notice>
          )
        )
      }
    >
      {hasKey
        ? `sbx is asking for ${isKey ? service.name : `the key of ${service.name}`} there. It keeps the key on this Mac, and neither rho nor Pi sees it.`
        : signsIn
          ? `sbx opens the page from ${terminal}. It keeps the login on this Mac, and neither rho nor Pi sees it.`
          : "sbx is connecting to the server."}{" "}
      {isRepeated
        ? "Come back here when it’s done."
        : signsIn
          ? "This screen moves on when you’re signed in."
          : "This screen moves on when it’s done."}
    </TerminalWait>
  );
}
