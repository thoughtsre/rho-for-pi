import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  Button,
  Notice,
  Select,
  Sheet,
  Table,
  TableCheck,
  TextField,
} from "../design/index.ts";
import type { NewModels, ProbedServer, RhoError } from "../rho/client.ts";
import {
  toRhoError,
  useModels,
  useProjects,
  useRho,
  useTask,
} from "../rho/context.tsx";
import { count, list, startModel } from "../rho/text.ts";
import { shownUrl } from "./models.tsx";
import { Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";

/** One model in the form. Sizes are text until they are saved. */
interface ModelRow {
  key: string;
  id: string;
  on: boolean;
  context: string;
  output: string;
  images: boolean;
  thinking: boolean;
}

const format = (value: number | null) => value?.toLocaleString("en-GB") ?? "";
const read = (text: string) => {
  const digits = text.replace(/[,_\s]/g, "");
  return /^\d+$/.test(digits) ? Number(digits) : 0;
};
/** The same suggestion as rho's own, for a context that the user types. */
const suggestOutput = (context: number) =>
  context ? format(Math.min(32_000, Math.max(1, Math.floor(context / 4)))) : "";

const emptyRow = (): ModelRow => ({
  key: crypto.randomUUID(),
  id: "",
  on: true,
  context: "",
  output: "",
  images: false,
  thinking: false,
});

type State =
  | { is: "asking" }
  | { is: "found"; server: ProbedServer }
  | { is: "offline" }
  | { is: "refused"; error: RhoError };

export function AddServer({
  url: given = "",
  model,
}: {
  url?: string | undefined;
  model?: string | undefined;
}) {
  const rho = useRho();
  const open = useOpen();
  const task = useTask();
  const { data: providers } = useModels();
  const { data: projects } = useProjects();
  const [url, setUrl] = useState(given);
  const [state, setState] = useState<State>();
  const [name, setName] = useState("");
  const [rows, setRows] = useState<ModelRow[]>([]);
  const [start, setStart] = useState<string>();
  const asked = useRef("");

  const connect = async (address: string) => {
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
      setRows(
        fresh.map(({ id, contextWindow, maxTokens, images }) => ({
          key: id,
          id,
          on: model ? id === model : fresh.length === 1,
          context: format(contextWindow),
          output: format(maxTokens),
          images,
          thinking: false,
        })),
      );
    } catch (caught) {
      if (asked.current !== address) return;
      const error = toRhoError(caught);
      if (error.code !== "unreachable")
        return setState({ is: "refused", error });
      setState({ is: "offline" });
      setName((before) => before || hostName(address));
      setRows([emptyRow()]);
    }
  };

  // Ask at once if the user typed the address on another screen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when it opens
  useEffect(() => {
    if (given) connect(given);
  }, []);

  const first = startModel(providers);
  const back = () =>
    open(
      first || projects?.length ? { screen: "models" } : { screen: "welcome" },
    );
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

  const on = rows.filter(
    (row) => row.on && (state?.is === "found" || row.id.trim()),
  );
  const unsized = on.filter(({ context }) => read(context) === 0);
  const noOutput = on.filter(
    (row) => read(row.context) > 0 && read(row.output) === 0,
  );
  const startId = start ?? (first ? "" : on[0]?.id);
  const ready =
    on.length > 0 &&
    unsized.length + noOutput.length === 0 &&
    name.trim() !== "" &&
    !task.running;
  const save = async () => {
    const chosen = on.find(({ id }) => id === startId);
    const models: NewModels = {
      provider: name.trim(),
      baseUrl: state?.is === "found" ? state.server.baseUrl : url.trim(),
      models: on.map(({ id, context, output, images, thinking }) => ({
        id: id.trim(),
        contextWindow: read(context),
        maxTokens: read(output),
        images,
        thinking,
      })),
      ...(chosen && { start: { provider: name.trim(), id: chosen.id.trim() } }),
    };
    if (await task.run(() => rho.addModels(models))) {
      open(
        projects?.length || first
          ? { screen: "models" }
          : { screen: "welcome" },
      );
    }
  };

  const found = state?.is === "found" ? state.server : undefined;
  const offline = state?.is === "offline";
  return (
    <Sheet
      title="Add a model server"
      gap={28}
      parent={first && { label: "Models", open: back }}
    >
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
            if (state?.is !== "offline") setState(undefined);
          }}
          hint={
            found
              ? `This server offers ${count(found.models.length, "model")}.`
              : "An OpenAI-compatible server that you run. rho never asks for an API key."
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
                  : offline
                    ? "Try again"
                    : "Connect"}
            </Button>
          }
        />
        {(found || offline) && (
          <TextField
            className="server-name"
            label="Name"
            value={name}
            disabled={Boolean(found?.provider)}
            onChange={(event) => setName(event.target.value)}
            hint={
              found?.provider
                ? "You have this server already."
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
      {(found || offline) && (
        <>
          <section className="section">
            <div>
              <h2 className="t-head">Models to add</h2>
              <p className="mid">
                {offline
                  ? "rho can’t look these up, so copy them from your server."
                  : rows.length > 0
                    ? "rho filled in what the server says. Check the rest."
                    : "You have every model that this server offers."}
              </p>
            </div>
            {rows.length > 0 && (
              <ModelTable rows={rows} offline={offline} onChange={change} />
            )}
            {unsized.length > 0 && (
              <p className="t-cap danger-text">
                {offline
                  ? "Type in how much context each model has, such as 131,072."
                  : `The server doesn’t say how much context ${list(unsized.map(({ id }) => id))} ${unsized.length === 1 ? "has" : "have"}. Type it in, such as 131,072.`}
              </p>
            )}
            {noOutput.length > 0 && (
              <p className="t-cap danger-text">
                Type in a number for each max output.
              </p>
            )}
            {offline && (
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
          {on.length > 0 && (
            <Select
              className="start-with"
              label="Pi starts with"
              value={startId}
              onChange={(event) => setStart(event.target.value)}
              options={[
                ...(first ? [{ value: "", label: `${first.id}, as now` }] : []),
                ...on.map(({ id }) => ({ value: id, label: id })),
              ]}
            />
          )}
          <Problem error={task.error} />
          <div className="line">
            <Button kind="main" disabled={!ready} onClick={save}>
              {offline ? "Add without checking" : "Save models"}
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
    </Sheet>
  );
}

function ModelTable({
  rows,
  offline,
  onChange,
}: {
  rows: ModelRow[];
  offline: boolean;
  onChange: (key: string, update: Partial<ModelRow>) => void;
}) {
  return (
    <Table
      label="Models to add"
      snug
      minWidth={660}
      columns={[
        { key: "model", title: offline ? "Model ID" : "Model", width: "32%" },
        { key: "context", title: "Context, in tokens", width: "20%" },
        { key: "output", title: "Max output", width: "20%" },
        { key: "images", title: "Images", width: "14%" },
        { key: "thinking", title: "Thinking", width: "14%" },
      ]}
      rows={rows.map((row, index) => {
        const name = row.id || `model ${index + 1}`;
        const set = (update: Partial<ModelRow>) => onChange(row.key, update);
        return {
          id: row.key,
          model: offline ? (
            <input
              className="rho-input is-mono is-low"
              aria-label="Model ID"
              spellCheck={false}
              value={row.id}
              onChange={(event) => set({ id: event.target.value })}
            />
          ) : (
            <label className="rho-pick">
              <input
                type="checkbox"
                className="rho-check"
                checked={row.on}
                onChange={(event) => set({ on: event.target.checked })}
              />
              <span className="mono reads">{row.id}</span>
            </label>
          ),
          context: (
            <input
              className="rho-input is-mono is-number"
              inputMode="numeric"
              aria-label={`Context of ${name}`}
              aria-invalid={
                row.on && !offline && read(row.context) === 0 ? true : undefined
              }
              placeholder="131,072"
              disabled={!row.on}
              value={row.context}
              onChange={(event) =>
                set({
                  context: event.target.value,
                  output: suggestOutput(read(event.target.value)),
                })
              }
            />
          ),
          output: (
            <input
              className="rho-input is-mono is-number"
              inputMode="numeric"
              aria-label={`Max output of ${name}`}
              disabled={!row.on}
              value={row.output}
              onChange={(event) => set({ output: event.target.value })}
            />
          ),
          images: (
            <TableCheck
              label={`${name} accepts images`}
              disabled={!row.on}
              checked={row.images}
              onChange={(event) => set({ images: event.target.checked })}
            />
          ),
          thinking: (
            <TableCheck
              label={`${name} supports thinking`}
              disabled={!row.on}
              checked={row.thinking}
              onChange={(event) => set({ thinking: event.target.checked })}
            />
          ),
        };
      })}
    />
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
