import { useEffect, useState } from "react";
import { Button, SearchField, Sheet } from "../design/index.ts";
import { useModels, useRho, useServers, useTask } from "../rho/context.tsx";
import { count, startModel } from "../rho/text.ts";
import {
  isSized,
  MissingSizes,
  type ModelRow,
  NewModelTable,
  offeredRow,
  StartWith,
  toNewModel,
} from "./model-form.tsx";
import { Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";
import { NoAnswer, shownUrl } from "./server-parts.tsx";

/** Add models that a provider in Models offers. */
export function AddModels({
  provider,
  model: picked,
}: {
  provider: string;
  /** The only one to tick. */
  model?: string | undefined;
}) {
  const rho = useRho();
  const open = useOpen();
  const task = useTask();
  const {
    data: servers,
    error,
    loading,
    reload,
  } = useServers({ reuses: true });
  const { data: saved } = useModels();
  const [query, setQuery] = useState("");
  // Only what the user changed, so that a new list from the server keeps it.
  const [changes, setChanges] = useState<Record<string, Partial<ModelRow>>>({});
  const [start, setStart] = useState<string>();

  const back = () => open({ screen: "models" });
  const parent = { label: "Models", open: back };
  const title = `Add models from ${provider}`;
  const server = servers?.find((item) => item.provider === provider);
  const isGone = [servers, saved].some(
    (found) => found && !found.some((item) => item.provider === provider),
  );
  useEffect(() => {
    if (isGone) open({ screen: "models" });
  }, [isGone, open]);

  if (!server || isGone) {
    return (
      <Sheet title={title} parent={parent}>
        <Problem error={error} />
        {loading && (
          <p className="mid">Asking your servers for their models…</p>
        )}
      </Sheet>
    );
  }

  const offered = server.models.filter(({ added }) => !added);
  const rows = offered.map((model) => ({
    ...offeredRow(model, picked ? model.id === picked : offered.length === 1),
    ...changes[model.id],
  }));
  const change = (id: string, update: Partial<ModelRow>) => {
    task.clear();
    setChanges((before) => ({ ...before, [id]: { ...before[id], ...update } }));
  };
  const wanted = query.trim().toLowerCase();
  const on = rows.filter((row) => row.on);

  // Only a profile can make Pi start with a model that needs a key.
  const canStart = !server.needsKey;
  const current = startModel(servers);
  const chosen = on.find(({ id }) => id === start);
  const startId = chosen?.id ?? (current ? "" : on[0]?.id);
  const save = async () => {
    const added = await task.run(() =>
      rho.addModels({
        provider,
        baseUrl: server.baseUrl,
        models: on.map(toNewModel),
        ...(canStart && startId && { start: { provider, id: startId } }),
      }),
    );
    if (added) back();
  };

  return (
    <Sheet
      title={title}
      parent={parent}
      about={<span className="mono reads">{shownUrl(server.baseUrl)}</span>}
      gap={20}
    >
      <Problem error={error} />
      {server.error ? (
        <NoAnswer error={server.error} checking={loading} onCheck={reload} />
      ) : rows.length === 0 ? (
        <p className="mid">You have every model that this server offers.</p>
      ) : (
        <>
          <div className="line is-wide">
            <div className="find-model">
              <SearchField
                label="Find a model"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <p className="mid">
              {count(rows.length, "model")} that you haven’t added. rho filled
              in what the server says. Check the rest.
            </p>
          </div>
          <NewModelTable
            rows={rows.filter(({ id }) => id.toLowerCase().includes(wanted))}
            onChange={change}
            scrolls
            empty="No model matches. Try a shorter name."
          />
          <div className="sheet-foot">
            <MissingSizes rows={on} />
            <Problem error={task.error} />
            <div className="sheet-foot-line">
              {canStart && on.length > 0 && (
                <StartWith
                  label="Pi usually starts with"
                  current={current?.id}
                  ids={on.map(({ id }) => id)}
                  value={startId}
                  onChange={setStart}
                />
              )}
              <div className="rho-acts">
                <Button kind="quiet" onClick={back}>
                  Cancel
                </Button>
                <Button
                  kind="main"
                  disabled={
                    on.length === 0 || !on.every(isSized) || task.running
                  }
                  onClick={save}
                >
                  {task.running
                    ? "Adding…"
                    : on.length === 0
                      ? "Add models"
                      : `Add ${count(on.length, "model")}`}
                </Button>
              </div>
            </div>
          </div>
        </>
      )}
    </Sheet>
  );
}
