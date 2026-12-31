import { Button, Menu, type MenuItem, Notice, Sheet } from "../design/index.ts";
import type { ListedProvider } from "../rho/client.ts";
import { useKeys, useServers } from "../rho/context.tsx";
import { count } from "../rho/text.ts";
import { Names, Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";
import {
  KeyState,
  ModelTable,
  NoAnswer,
  type ServerActions,
  shownUrl,
  useIsUnused,
  useServerActions,
  useUsers,
} from "./server-parts.tsx";

/** A server with more models than this shows only some, and has its own page. */
const MANY = 5;
/** How many models to offer from those that a server has and rho doesn't. */
const OFFERED = 3;

export function Models() {
  const open = useOpen();
  const { data: servers, error, loading, reload } = useServers();
  const { data: keys } = useKeys();
  const actions = useServerActions(reload);
  // A key with a variable is for another service, and belongs to Services.
  const others =
    keys?.filter(({ provider, variable }) => provider === null && !variable) ??
    [];
  return (
    <Sheet
      title="Models"
      about="Where Pi’s models come from. Changes apply the next time you launch."
      actions={
        <>
          <Button kind="quiet" onClick={() => open({ screen: "ask" })}>
            Ask Pi
          </Button>
          <Button kind="main" onClick={() => open({ screen: "add-server" })}>
            Add a provider
          </Button>
        </>
      }
    >
      <Problem error={actions.error ?? error} />
      {!servers && loading && (
        <p className="mid">Asking your servers for their models…</p>
      )}
      {servers?.length === 0 && (
        <p className="mid">Pi needs a model provider. Add one to start.</p>
      )}
      {servers?.map((server) => (
        <Server
          key={server.provider}
          server={server}
          checking={loading}
          onCheck={reload}
          actions={actions}
        />
      ))}
      {others.length > 0 && (
        <Notice>
          <p>
            sbx also has {others.length === 1 ? "a key" : "keys"} for{" "}
            <Names names={others.map(({ name }) => name)} />. No model here uses{" "}
            {others.length === 1 ? "it" : "them"}.
          </p>
        </Notice>
      )}
      {actions.dialogs}
    </Sheet>
  );
}

function Server({
  server,
  checking,
  onCheck,
  actions,
}: {
  server: ListedProvider;
  checking: boolean;
  onCheck: () => void;
  actions: ServerActions;
}) {
  const { provider, baseUrl, error, models, needsKey, keyCommand, keyStored } =
    server;
  const open = useOpen();
  const usersOf = useUsers(provider);
  const isUnused = useIsUnused(server);
  const url = shownUrl(baseUrl);
  const added = models.filter((model) => model.added);
  const others = models.filter((model) => !model.added);
  const more = others.length - OFFERED;

  const folds = added.length > MANY;
  const shown = !folds
    ? added
    : needsKey
      ? added.filter(({ id }) => usersOf?.(id).length)
      : mostImportant(added);
  const adding = actions.adding(server);
  const menu: MenuItem[] = [
    ...(adding ? [adding] : []),
    ...(keyCommand
      ? [
          {
            label: keyStored ? "Replace key…" : "Enter key…",
            onSelect: () => actions.enterKey(server),
          },
        ]
      : []),
    ...(keyCommand && keyStored
      ? [
          {
            label: "Delete key…",
            deletes: true,
            onSelect: () => actions.deleteKey(server),
          },
        ]
      : []),
    {
      label: "Remove provider…",
      deletes: true,
      onSelect: () => actions.removeServer(server),
    },
  ];
  return (
    <section className="section">
      <div className="spread">
        <div className="line is-wide">
          <h2 className="t-head">{provider}</h2>
          <span className="mono dim reads">{url}</span>
        </div>
        <Menu label={`More for ${provider}`} items={menu} />
      </div>
      {needsKey && <KeyState server={server} actions={actions} />}
      {error && (
        <NoAnswer error={error} checking={checking} onCheck={onCheck} />
      )}
      {folds && shown.length === 0 ? (
        usersOf &&
        !isUnused && <p className="mid">No profile uses these yet.</p>
      ) : (
        <ModelTable
          server={server}
          models={shown}
          actions={actions}
          marksUnused={!folds}
        />
      )}
      {folds && (
        <div>
          <Button
            size="sm"
            onClick={() => open({ screen: "server-models", provider })}
          >
            All {count(added.length, "model")}
          </Button>
        </div>
      )}
      {others.length > 0 && (
        <div className="line">
          <span className="mid">Also on this server</span>
          {others.slice(0, OFFERED).map(({ id }) => (
            <Button
              key={id}
              size="sm"
              icon="plus"
              label={`Add ${id}`}
              onClick={() =>
                open({ screen: "add-models", provider, model: id })
              }
            >
              {id}
            </Button>
          ))}
          {more > 0 && (
            <Button
              size="sm"
              kind="quiet"
              onClick={() => open({ screen: "add-models", provider })}
            >
              {more} more…
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

/** The model that Pi starts with, then those with a warning, then the others. */
function mostImportant(models: ListedProvider["models"]) {
  const rank = ({ start, offered }: (typeof models)[number]) =>
    start ? 0 : offered === false ? 1 : 2;
  return models.toSorted((a, b) => rank(a) - rank(b)).slice(0, MANY);
}
