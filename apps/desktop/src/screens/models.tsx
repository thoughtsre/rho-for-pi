import { useState } from "react";
import { Button, Menu, Notice, Sheet, Table, Tag } from "../design/index.ts";
import type { ListedProvider, ModelRef } from "../rho/client.ts";
import { useRho, useServers, useTask } from "../rho/context.tsx";
import { RemoveModel } from "./delete-dialogs.tsx";
import { Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";

/** The address as the user knows it. In a sandbox, this Mac has another name. */
export function shownUrl(baseUrl: string): string {
  return baseUrl.replace("//host.docker.internal", "//localhost");
}

const number = (value: number | undefined) =>
  value === undefined ? "Not set" : value.toLocaleString("en-GB");

export function Models() {
  const rho = useRho();
  const open = useOpen();
  const task = useTask();
  const { data: servers, error, loading, reload } = useServers();
  const [removing, setRemoving] = useState<ModelRef>();
  const start = (model: ModelRef) =>
    task.run(() => rho.startWith(model)).then(reload);
  return (
    <Sheet
      title="Models"
      about="Servers you run yourself. Changes apply the next time you launch."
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
          onCheck={reload}
          onStart={start}
          onRemove={setRemoving}
        />
      ))}
      {removing && (
        <RemoveModel
          model={removing}
          onClose={() => setRemoving(undefined)}
          onDone={() => {
            setRemoving(undefined);
            reload();
          }}
        />
      )}
    </Sheet>
  );
}

function Server({
  server: { provider, baseUrl, error, models },
  checking,
  onCheck,
  onStart,
  onRemove,
}: {
  server: ListedProvider;
  checking: boolean;
  onCheck: () => void;
  onStart: (model: ModelRef) => void;
  onRemove: (model: ModelRef) => void;
}) {
  const open = useOpen();
  const url = shownUrl(baseUrl);
  const others = models.filter(({ added }) => !added);
  return (
    <section className="section">
      <div className="line is-wide">
        <h2 className="t-head">{provider}</h2>
        <span className="mono dim reads">{url}</span>
      </div>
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
        rows={models
          .filter(({ added }) => added)
          .map((model) => ({
            id: model.id,
            model: (
              <span className="line">
                <span className="mono reads">{model.id}</span>
                {model.start && <Tag>Pi starts with this</Tag>}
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
                  ...(model.start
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
                    onSelect: () => onRemove({ provider, id: model.id }),
                  },
                ]}
              />
            ),
          }))}
      />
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
