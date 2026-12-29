import { type FormEvent, useEffect, useRef, useState } from "react";
import { OPENAI_URL } from "../../../../src/core/model-keys.ts";
import {
  Button,
  Checkbox,
  Notice,
  Segmented,
  Sheet,
  TextField,
} from "../design/index.ts";
import type { NewModels, ProbedServer, Rho, RhoError } from "../rho/client.ts";
import {
  toRhoError,
  useAbout,
  useModels,
  useProjects,
  useRho,
  useTask,
} from "../rho/context.tsx";
import { count, hasModels, startModel } from "../rho/text.ts";
import { AddOpenAi } from "./add-openai.tsx";
import { useEnterKey } from "./enter-key.tsx";
import {
  emptyRow,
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
import { shownUrl } from "./server-parts.tsx";

type State =
  | { is: "asking" }
  | { is: "found"; server: ProbedServer }
  | { is: "offline" }
  /** It wants an API key, or something in between refuses. */
  | { is: "locked" }
  | { is: "refused"; error: RhoError };

/** The same address, however the user wrote it. */
const sameAddress = (a: string, b: string) => {
  const normal = (url: string) =>
    URL.canParse(url)
      ? shownUrl(new URL(url).href).replace(/\/+$/, "")
      : undefined;
  return normal(a) !== undefined && normal(a) === normal(b);
};
const isOpenAiAddress = (address: string) =>
  URL.canParse(address) && new URL(address).host === new URL(OPENAI_URL).host;

export function AddServer({
  openai,
  ...given
}: {
  url?: string | undefined;
  openai?: true | undefined;
}) {
  const open = useOpen();
  const { data: providers } = useModels();
  const { data: projects } = useProjects();
  const [which, setWhich] = useState<"own" | "openai">(
    openai ? "openai" : "own",
  );
  const known = hasModels(providers) || Boolean(projects?.length);
  const back = () => open({ screen: known ? "models" : "welcome" });
  return (
    <Sheet
      title="Add a model provider"
      gap={28}
      parent={
        hasModels(providers) ? { label: "Models", open: back } : undefined
      }
    >
      <div>
        <Segmented
          label="Which provider"
          options={[
            { value: "own", label: "Your own server" },
            { value: "openai", label: "OpenAI’s API" },
          ]}
          value={which}
          onChange={setWhich}
        />
      </div>
      {which === "own" ? (
        <OwnServer
          {...given}
          onBack={back}
          onOpenAi={() => setWhich("openai")}
        />
      ) : (
        <AddOpenAi onCancel={back} />
      )}
    </Sheet>
  );
}

function OwnServer({
  url: given = "",
  onBack: back,
  onOpenAi,
}: {
  url?: string | undefined;
  /** Go back to the models, or to the first steps. */
  onBack: () => void;
  /** The address is OpenAI's. */
  onOpenAi: () => void;
}) {
  const rho = useRho();
  const task = useTask();
  const enterKey = useEnterKey();
  const { terminal } = useAbout();
  const { data: providers } = useModels();
  const [url, setUrl] = useState(given);
  const [state, setState] = useState<State>();
  const [name, setName] = useState("");
  const [rows, setRows] = useState<ModelRow[]>([]);
  const [start, setStart] = useState<string>();
  // The usual reason why a server refuses.
  const [key, setKey] = useState(true);
  const asked = useRef("");

  const connect = async (address: string) => {
    if (isOpenAiAddress(address)) return onOpenAi();
    asked.current = address;
    setState({ is: "asking" });
    task.clear();
    try {
      const server = await rho.probeServer(address);
      if (asked.current !== address) return;
      setState({ is: "found", server });
      setUrl(shownUrl(server.baseUrl));
      setName(server.provider ?? server.suggestedName);
      const fresh = server.models.filter(({ added }) => !added);
      setRows(fresh.map((model) => offeredRow(model, fresh.length === 1)));
    } catch (caught) {
      if (asked.current !== address) return;
      const error = toRhoError(caught);
      let found = address;
      if (error.code === "needs-key") {
        found = await lockedAddress(rho, address);
        if (asked.current !== address) return;
        setUrl(found);
      } else if (error.code !== "unreachable")
        return setState({ is: "refused", error });
      setState({ is: error.code === "needs-key" ? "locked" : "offline" });
      setName((before) => before || hostName(found));
      setRows([emptyRow()]);
    }
  };

  // Ask at once if the user typed the address on another screen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when it opens
  useEffect(() => {
    if (given) connect(given);
  }, []);

  const first = startModel(providers);
  const change = (key: string, update: Partial<ModelRow>) => {
    task.clear();
    setRows((before) =>
      before.map((row) => (row.key === key ? { ...row, ...update } : row)),
    );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (url.trim()) connect(url.trim());
  };

  const found = state?.is === "found" ? state.server : undefined;
  const offline = state?.is === "offline";
  const locked = state?.is === "locked";
  // The user has to type what the server doesn't say.
  const manual = offline || locked;
  const existing = providers?.find((item) =>
    found
      ? item.provider === found.provider
      : manual && sameAddress(item.baseUrl, url),
  );
  const saveName = existing?.provider ?? name.trim();
  const needsKey = existing?.needsKey ?? (locked && key);

  const on = rows.filter(
    (row) => row.on && (state?.is === "found" || row.id.trim()),
  );
  const startId = start ?? (first ? "" : on[0]?.id);
  const ready =
    on.length > 0 && on.every(isSized) && saveName !== "" && !task.running;
  const save = async () => {
    const chosen = needsKey ? undefined : on.find(({ id }) => id === startId);
    const models: NewModels = {
      provider: saveName,
      baseUrl: found?.baseUrl ?? url.trim(),
      ...(locked && { needsKey: true }),
      models: on.map(toNewModel),
      ...(chosen && { start: { provider: saveName, id: chosen.id.trim() } }),
    };
    const saved = await task.run(async () => {
      await rho.addModels(models);
      if (locked) await enterKey(({ provider }) => provider === saveName);
    });
    if (saved && !locked) back();
  };

  return (
    <>
      <form className="columns server-form" onSubmit={submit}>
        <TextField
          className="server-address"
          label="Server address"
          mono
          placeholder="http://localhost:1234/v1"
          value={url}
          onChange={(event) => {
            asked.current = "";
            setUrl(event.target.value);
            if (!manual) setState(undefined);
          }}
          hint={
            found
              ? `This server offers ${count(found.models.length, "model")}.`
              : "Any OpenAI-compatible server, on this Mac or another one."
          }
          action={
            <Button
              type="submit"
              disabled={!url.trim() || state?.is === "asking" || Boolean(found)}
            >
              {state?.is === "asking"
                ? "Connecting…"
                : found
                  ? "Connected"
                  : manual
                    ? "Try again"
                    : "Connect"}
            </Button>
          }
        />
        {(found || manual) && (
          <TextField
            className="server-name"
            label="Name"
            value={existing?.provider ?? name}
            disabled={Boolean(existing)}
            onChange={(event) => setName(event.target.value)}
            hint={
              existing
                ? "You have this provider already."
                : "Taken from the address. Change it if you like."
            }
          />
        )}
      </form>
      {state?.is === "refused" && (
        <Problem error={state.error} title="rho can’t use this server" />
      )}
      {offline && (
        <Notice tone="warn" title="This server doesn’t answer">
          Check that it’s running, and that this Mac is on the right network.
          You can also add its models now and check later.
        </Notice>
      )}
      {locked && (
        <>
          <Notice tone="warn" title="This server refused to answer">
            Servers do that when they need an API key. A VPN or a proxy can do
            it too.
          </Notice>
          {!existing?.needsKey && (
            <Checkbox
              className="is-top"
              checked={key}
              onChange={(event) => setKey(event.target.checked)}
              note={`You enter it in ${terminal} in the next step. sbx keeps it, and rho never sees it.`}
            >
              <span className="step-title">This provider needs an API key</span>
            </Checkbox>
          )}
          {!needsKey && (
            <p className="mid">Check your VPN or network, then try again.</p>
          )}
        </>
      )}
      {(found || offline || (locked && needsKey)) && (
        <>
          <section className="section">
            <div>
              <h2 className="t-head">Models to add</h2>
              <p className="mid">
                {locked
                  ? "rho can’t look these up without the key, so copy them from the provider’s documentation."
                  : offline
                    ? "rho can’t look these up, so copy them from your server."
                    : rows.length > 0
                      ? "rho filled in what the server says. Check the rest."
                      : "You have every model that this server offers."}
              </p>
            </div>
            {rows.length > 0 && (
              <NewModelTable rows={rows} manual={manual} onChange={change} />
            )}
            <MissingSizes rows={on} manual={manual} />
            {manual && (
              <div>
                <Button
                  size="sm"
                  icon="plus"
                  onClick={() => setRows((before) => [...before, emptyRow()])}
                >
                  Another model
                </Button>
              </div>
            )}
          </section>
          {on.length > 0 && !needsKey && (
            <StartWith
              label="Pi starts with"
              current={first?.id}
              ids={on.map(({ id }) => id)}
              value={startId}
              onChange={setStart}
            />
          )}
          <Problem error={task.error} />
          <div className="line">
            <Button kind="main" disabled={!ready} onClick={save}>
              {locked
                ? task.running
                  ? "Adding…"
                  : existing?.keyStored
                    ? "Add models"
                    : "Add and enter key…"
                : offline
                  ? "Add without checking"
                  : "Save models"}
            </Button>
            <Button kind="quiet" onClick={back}>
              Cancel
            </Button>
            {found && (
              <span className="t-cap">
                Nothing is saved until you press Save.
              </span>
            )}
          </div>
        </>
      )}
    </>
  );
}

/**
 * Where a server that refuses has its models. Without a key, some refuse every
 * address, and then `/v1` is the usual one.
 */
async function lockedAddress(rho: Rho, address: string): Promise<string> {
  const base = address.replace(/\/+$/, "");
  if (base.endsWith("/v1")) return base;
  const longer = `${base}/v1`;
  return rho.probeServer(longer).then(
    () => base,
    (error) => (toRhoError(error).code === "needs-key" ? longer : base),
  );
}

/** A name for a server that doesn't answer. */
function hostName(address: string): string {
  try {
    const host = new URL(address).hostname.split(".")[0]?.toLowerCase() ?? "";
    return host === "localhost" || /^\d*$/.test(host)
      ? "local"
      : host.replace(/[^a-z0-9-]/g, "-");
  } catch {
    return "";
  }
}
