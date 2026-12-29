import { useEffect, useState } from "react";
import { Button, SearchField, Segmented, Sheet } from "../design/index.ts";
import { useModels, useServers } from "../rho/context.tsx";
import { Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";
import {
  KeyState,
  ModelTable,
  NoAnswer,
  shownUrl,
  useServerActions,
  useUsers,
} from "./server-parts.tsx";

/** All the models of one server. */
export function ServerModels({ provider }: { provider: string }) {
  const open = useOpen();
  const {
    data: servers,
    error,
    loading,
    reload,
  } = useServers({ reuses: true });
  // It doesn't wait for the servers, so it knows sooner when this one is gone.
  const { data: saved } = useModels();
  const actions = useServerActions(reload);
  const usersOf = useUsers(provider);
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<"all" | "used">("all");

  const server = servers?.find((item) => item.provider === provider);
  const isGone = [servers, saved].some(
    (found) => found && !found.some((item) => item.provider === provider),
  );
  useEffect(() => {
    if (isGone) open({ screen: "models" });
  }, [isGone, open]);

  const parent = { label: "Models", open: () => open({ screen: "models" }) };
  if (!server || isGone) {
    return (
      <Sheet title={provider} parent={parent}>
        <Problem error={error} />
        {loading && (
          <p className="mid">Asking your servers for their models…</p>
        )}
      </Sheet>
    );
  }

  const { needsKey } = server;
  const adding = actions.adding(server);
  const added = server.models.filter((model) => model.added);
  const isUsed = ({ id }: { id: string }) =>
    needsKey === true && Boolean(usersOf?.(id).length);
  const used = added.filter(isUsed);
  const ordered = [...used, ...added.filter((model) => !isUsed(model))];
  const wanted = query.trim().toLowerCase();
  const shown = (show === "used" ? used : ordered).filter(({ id }) =>
    id.toLowerCase().includes(wanted),
  );
  return (
    <Sheet
      title={provider}
      parent={parent}
      about={<span className="mono reads">{shownUrl(server.baseUrl)}</span>}
      gap={20}
      actions={
        <>
          <Button kind="quiet" onClick={() => actions.removeServer(server)}>
            Remove provider…
          </Button>
          {adding && <Button onClick={adding.onSelect}>{adding.label}</Button>}
        </>
      }
    >
      <Problem error={actions.error ?? error} />
      {needsKey && <KeyState server={server} actions={actions} changes />}
      {server.error && (
        <NoAnswer error={server.error} checking={loading} onCheck={reload} />
      )}
      <div className="line is-wide">
        <div className="find-model">
          <SearchField
            label="Find a model"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {needsKey && (
          <Segmented
            label="Which models to show"
            options={[
              { value: "all", label: `All ${added.length}` },
              { value: "used", label: `In use ${used.length}` },
            ]}
            value={show}
            onChange={setShow}
          />
        )}
      </div>
      <ModelTable
        server={server}
        models={shown}
        actions={actions}
        scrolls
        empty={
          show === "used" && used.length === 0
            ? "No profile uses these yet."
            : "No model matches. Try a shorter name."
        }
      />
      {actions.dialogs}
    </Sheet>
  );
}
