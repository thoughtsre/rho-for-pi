import { Select, Table, TableCheck } from "../design/index.ts";
import type { NewModels } from "../rho/client.ts";
import { list } from "../rho/text.ts";

/** One model in the form. Sizes are text until they are saved. */
export interface ModelRow {
  key: string;
  id: string;
  on: boolean;
  context: string;
  output: string;
  images: boolean;
  thinking: boolean;
}

const format = (value: number | null | undefined) =>
  value?.toLocaleString("en-GB") ?? "";

/** The number that the user typed, or 0 if it isn't one. */
export const readSize = (text: string) => {
  const digits = text.replace(/[,_\s]/g, "");
  return /^\d+$/.test(digits) ? Number(digits) : 0;
};

/** The same suggestion as rho's own, for a context that the user types. */
export const suggestOutput = (context: number) =>
  context ? format(Math.min(32_000, Math.max(1, Math.floor(context / 4)))) : "";

export const emptyRow = (): ModelRow => ({
  key: crypto.randomUUID(),
  id: "",
  on: true,
  context: "",
  output: "",
  images: false,
  thinking: false,
});

/** What a server says about a model. No server says whether it can think. */
export const offeredRow = (
  model: { id: string; contextWindow?: number | null; images: boolean },
  on: boolean,
): ModelRow => ({
  key: model.id,
  id: model.id,
  on,
  context: format(model.contextWindow),
  output: suggestOutput(model.contextWindow ?? 0),
  images: model.images,
  thinking: false,
});

export const toNewModel = (row: ModelRow): NewModels["models"][number] => ({
  id: row.id.trim(),
  contextWindow: readSize(row.context),
  maxTokens: readSize(row.output),
  images: row.images,
  thinking: row.thinking,
});

export const isSized = ({ context, output }: ModelRow) =>
  readSize(context) > 0 && readSize(output) > 0;

/** Which sizes the user still has to type. */
export function MissingSizes({
  rows,
  manual,
}: {
  rows: ModelRow[];
  /** The server said nothing about any of them. */
  manual?: boolean;
}) {
  const unsized = rows.filter(({ context }) => readSize(context) === 0);
  const noOutput = rows.some((row) => !unsized.includes(row) && !isSized(row));
  return (
    <>
      {unsized.length > 0 && (
        <p className="t-cap danger-text">
          {manual
            ? "Type in how much context each model has, such as 131,072."
            : `The server doesn’t say how much context ${list(unsized.map(({ id }) => id))} ${unsized.length === 1 ? "has" : "have"}. Type it in, such as 131,072.`}
        </p>
      )}
      {noOutput && (
        <p className="t-cap danger-text">
          Type in a number for each max output.
        </p>
      )}
    </>
  );
}

/** Which model Pi starts with: the one it has now, or one of the new ones. */
export function StartWith({
  label,
  current,
  ids,
  value,
  onChange,
}: {
  label: string;
  current: string | undefined;
  ids: string[];
  value: string | undefined;
  onChange: (id: string) => void;
}) {
  return (
    <Select
      className="start-with"
      label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      options={[
        ...(current ? [{ value: "", label: `${current}, as now` }] : []),
        ...ids.map((id) => ({ value: id, label: id })),
      ]}
    />
  );
}

export function NewModelTable({
  rows,
  manual,
  onChange,
  scrolls,
  empty,
}: {
  rows: ModelRow[];
  /** The user types the IDs, because the server doesn't say them. */
  manual?: boolean;
  onChange: (key: string, update: Partial<ModelRow>) => void;
  scrolls?: boolean;
  empty?: string;
}) {
  return (
    <Table
      label="Models to add"
      snug
      minWidth={660}
      {...(scrolls && { scrolls })}
      {...(empty && { empty })}
      columns={[
        { key: "model", title: manual ? "Model ID" : "Model", width: "32%" },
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
          model: manual ? (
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
                row.on && !manual && readSize(row.context) === 0
                  ? true
                  : undefined
              }
              placeholder="131,072"
              disabled={!row.on}
              value={row.context}
              onChange={(event) =>
                set({
                  context: event.target.value,
                  output: suggestOutput(readSize(event.target.value)),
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
