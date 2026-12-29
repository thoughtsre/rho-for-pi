import { useState } from "react";
import {
  Button,
  Menu,
  type MenuItem,
  Notice,
  SearchField,
  Sheet,
  Table,
  Tag,
} from "../design/index.ts";
import type { ListedProvider, ModelRef } from "../rho/client.ts";
import {
  useLoaded,
  useProfiles,
  useRho,
  useServers,
  useTask,
} from "../rho/context.tsx";
import { count, list } from "../rho/text.ts";
import { DeleteKey, RemoveModel, RemoveServer } from "./delete-dialogs.tsx";
import { useEnterKey } from "./enter-key.tsx";
import { KeyNote } from "./key-users.tsx";
import { Names, Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";

/** The address as the user knows it. In a sandbox, this Mac has another name. */
export function shownUrl(baseUrl: string): string {
  return baseUrl.replace("//host.docker.internal", "//localhost");
}

const number = (value: number | undefined) =>
  value === undefined ? "Not set" : value.toLocaleString("en-GB");

/** A server with a key and more models than this shows only those in use. */
const MANY = 5;

type Open =
  | { is: "model"; server: ListedProvider; id: string }
  | { is: "server" | "key"; server: ListedProvider };

export function Models() {
  const rho = useRho();
  const open = useOpen();
  const task = useTask();
  const enterKey = useEnterKey();
  const { data: servers, error, loading, reload } = useServers();
  const { data: keys } = useLoaded("keys", rho.keys);
  const [dialog, setDialog] = useState<Open>();
  const start = (model: ModelRef) =>
    task.run(() => rho.startWith(model)).then(reload);
  const askKey = ({ provider, keyStored }: ListedProvider) =>
    task.run(() =>
      enterKey(
        (server) => server.provider === provider,
        keyStored ? { replaces: true } : {},
      ),
    );
  const others = keys?.filter(({ provider }) => provider === null) ?? [];
  const close = () => setDialog(undefined);
  const done = () => {
    close();
    reload();
  };
  return (
    <Sheet
      title="Models"
      about="Your own servers, and OpenAI’s API. Changes apply the next time you launch."
      actions={
        <>
          <Button kind="quiet" onClick={() => open({ screen: "ask" })}>
            Ask Pi
          </Button>
          <Button kind="main" onClick={() => open({ screen: "add-server" })}>
            Add a server
          </Button>
        </>
      }
    >
      <Problem error={task.error ?? error} />
      {!servers && loading && (
        <p className="mid">Asking your servers for their models…</p>
      )}
      {servers?.length === 0 && (
        <p className="mid">Pi needs a model server. Add one to start.</p>
      )}
      {servers?.map((server) => (
        <Server
          key={server.provider}
          server={server}
          checking={loading}
          busy={task.running}
          onCheck={reload}
          onStart={start}
          onKey={() => askKey(server)}
          onOpen={setDialog}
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
      {dialog?.is === "model" && (
        <RemoveModel
          server={dialog.server}
          id={dialog.id}
          onClose={close}
          onDone={done}
        />
      )}
      {dialog?.is === "server" && (
        <RemoveServer server={dialog.server} onClose={close} onDone={done} />
      )}
      {dialog?.is === "key" && (
        <DeleteKey server={dialog.server} onClose={close} onDone={done} />
      )}
    </Sheet>
  );
}

function Server({
  server,
  checking,
  busy,
  onCheck,
  onStart,
  onKey,
  onOpen,
}: {
  server: ListedProvider;
  checking: boolean;
  busy: boolean;
  onCheck: () => void;
  onStart: (model: ModelRef) => void;
  onKey: () => void;
  onOpen: (dialog: Open) => void;
}) {
  const { provider, baseUrl, error, models, needsKey, keyCommand, keyStored } =
    server;
  const open = useOpen();
  const { data: profiles } = useProfiles();
  const [showsAll, setShowsAll] = useState(false);
  const [query, setQuery] = useState("");
  const url = shownUrl(baseUrl);
  const added = models.filter((model) => model.added);
  const others = models.filter((model) => !model.added);
  const usersOf = (id: string) =>
    profiles
      ?.filter((profile) => profile.models?.includes(`${provider}/${id}`))
      .map(({ name }) => name) ?? [];

  const folds = needsKey === true && added.length > MANY;
  const used = added.filter(({ id }) => usersOf(id).length > 0);
  const wanted = query.trim().toLowerCase();
  const shown = !folds
    ? added
    : showsAll
      ? added.filter(({ id }) => id.toLowerCase().includes(wanted))
      : used;
  const menu: MenuItem[] = [
    ...(keyCommand
      ? [
          {
            label: keyStored ? "Replace key…" : "Enter key…",
            onSelect: onKey,
          },
        ]
      : []),
    ...(keyCommand && keyStored
      ? [
          {
            label: "Delete key…",
            deletes: true,
            onSelect: () => onOpen({ is: "key", server }),
          },
        ]
      : []),
    {
      label: "Remove server…",
      deletes: true,
      onSelect: () => onOpen({ is: "server", server }),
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
      {needsKey && <KeyState server={server} busy={busy} onKey={onKey} />}
      {error && (
        <Notice
          tone="warn"
          action={
            <Button size="sm" disabled={checking} onClick={onCheck}>
              {checking ? "Checking…" : "Check again"}
            </Button>
          }
        >
          <p>rho can’t reach this server. Start it, then check again.</p>
          <p className="t-cap reads selectable">{error}</p>
        </Notice>
      )}
      {folds && showsAll && (
        <div className="find-model">
          <SearchField
            label="Find a model"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      )}
      {folds && shown.length === 0 ? (
        <p className="mid">
          {showsAll
            ? "No model matches. Try a shorter name."
            : "No profile uses these yet."}
        </p>
      ) : (
        <Table
          label={`Models of ${provider}`}
          snug
          minWidth={640}
          columns={[
            { key: "model", title: "Model", width: "38%" },
            { key: "context", title: "Context", width: "16%" },
            { key: "output", title: "Max output", width: "16%" },
            { key: "images", title: "Images", width: "11%" },
            { key: "thinking", title: "Thinking", width: "11%" },
            { key: "more", width: "8%", end: true },
          ]}
          rows={shown.map((model) => {
            const users = usersOf(model.id);
            return {
              id: model.id,
              model: (
                <span className="line">
                  <span className="mono reads">{model.id}</span>
                  {model.start && <Tag>Pi starts with this</Tag>}
                  {needsKey && users.length > 0 && (
                    <Tag>Used by {list(users)}</Tag>
                  )}
                  {needsKey && !folds && profiles && users.length === 0 && (
                    <Tag>No profile uses this</Tag>
                  )}
                  {model.offered === false && (
                    <Tag tone="warn">No longer on this server</Tag>
                  )}
                </span>
              ),
              context: number(model.contextWindow),
              output: number(model.maxTokens),
              images: model.images ? "Yes" : "No",
              thinking: model.thinking ? "Yes" : "No",
              more: (
                <Menu
                  label={`More for ${model.id}`}
                  items={[
                    // Only a profile can make Pi start with a model that needs a key.
                    ...(model.start || needsKey
                      ? []
                      : [
                          {
                            label: "Start Pi with this",
                            onSelect: () => onStart({ provider, id: model.id }),
                          },
                        ]),
                    {
                      label: "Remove model…",
                      deletes: true,
                      onSelect: () =>
                        onOpen({ is: "model", server, id: model.id }),
                    },
                  ]}
                />
              ),
            };
          })}
        />
      )}
      {folds && (
        <div>
          <Button
            size="sm"
            onClick={() => {
              setShowsAll(!showsAll);
              setQuery("");
            }}
          >
            {showsAll
              ? "Show only the ones in use"
              : `Show all ${count(added.length, "model")}`}
          </Button>
        </div>
      )}
      {others.length > 0 && (
        <div className="line">
          <span className="mid">Also on this server</span>
          {others.map(({ id }) => (
            <Button
              key={id}
              size="sm"
              icon="plus"
              label={`Add ${id}`}
              onClick={() => open({ screen: "add-server", url, model: id })}
            >
              {id}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}

/** Whether a server's key is there, and who can use the server. */
function KeyState({
  server: { keyCommand, keyStored, keyNote },
  busy,
  onKey,
}: {
  server: ListedProvider;
  busy: boolean;
  onKey: () => void;
}) {
  const only =
    "Only projects whose profile lists one of these models can use it.";
  const enter = (
    <Button size="sm" disabled={busy} onClick={onKey}>
      Enter key…
    </Button>
  );
  return (
    <>
      {!keyCommand ? (
        // Another server has the same address, and that one has the key.
        <Notice icon="lock">{only}</Notice>
      ) : keyStored ? (
        <Notice icon="key">
          <p>
            <strong className="inline">Has an API key.</strong> {only}
          </p>
        </Notice>
      ) : keyStored === false ? (
        <Notice
          tone="warn"
          title="This server’s API key is missing"
          action={enter}
        >
          Pi can’t use its models until you enter one.
        </Notice>
      ) : (
        <Notice
          tone="warn"
          title="rho can’t tell whether this server has its API key"
          action={enter}
        >
          sbx didn’t say which keys it has.
        </Notice>
      )}
      {keyNote && <KeyNote>{keyNote}</KeyNote>}
    </>
  );
}
