import { useState } from "react";
import { Button, Checkbox, Dialog, TextField } from "../design/index.ts";
import type { ListedProvider } from "../rho/client.ts";
import { useRho, useTask } from "../rho/context.tsx";
import { serverName } from "../rho/text.ts";
import {
  emptyRow,
  isSized,
  type ModelRow,
  readSize,
  suggestOutput,
  toNewModel,
} from "./model-form.tsx";
import { Problem } from "./parts.tsx";

/** Add a model by its ID, for a provider that gave rho no list of its models. */
export function AddModel({
  server,
  onClose,
  onDone,
}: {
  server: ListedProvider;
  onClose: () => void;
  onDone: () => void;
}) {
  const rho = useRho();
  const task = useTask();
  const [row, setRow] = useState(emptyRow);
  const { provider, baseUrl, error, needsKey, models } = server;
  const name = serverName(server);
  const isOpenAi = name !== provider;

  const id = row.id.trim();
  const isTaken = models.some((model) => model.added && model.id === id);
  const set = (update: Partial<ModelRow>) => {
    task.clear();
    setRow((before) => ({ ...before, ...update }));
  };
  const save = async () => {
    const added = await task.run(() =>
      rho.addModels({ provider, baseUrl, models: [toNewModel(row)] }),
    );
    if (added) onDone();
  };
  return (
    <Dialog
      title={`Add a model to ${provider}`}
      text={
        isOpenAi
          ? "For a model that’s newer than rho’s list. Copy its details from OpenAI’s documentation."
          : "Copy its details from the provider’s documentation."
      }
      onClose={onClose}
      actions={
        <>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button
            kind="main"
            disabled={!id || isTaken || !isSized(row) || task.running}
            onClick={save}
          >
            {task.running ? "Adding…" : "Add model"}
          </Button>
        </>
      }
    >
      <Problem error={task.error} />
      <TextField
        label="Model ID"
        mono
        placeholder={isOpenAi ? "gpt-…" : undefined}
        value={row.id}
        error={isTaken && "You have this model already."}
        onChange={(event) => set({ id: event.target.value })}
      />
      <div className="model-sizes">
        <TextField
          label="Context, in tokens"
          mono
          inputMode="numeric"
          placeholder={isOpenAi ? "272,000" : "131,072"}
          value={row.context}
          onChange={(event) =>
            set({
              context: event.target.value,
              output: suggestOutput(readSize(event.target.value)),
            })
          }
        />
        <TextField
          label="Max output"
          mono
          inputMode="numeric"
          value={row.output}
          onChange={(event) => set({ output: event.target.value })}
        />
      </div>
      <div className="line is-far">
        <Checkbox
          checked={row.images}
          onChange={(event) => set({ images: event.target.checked })}
        >
          Accepts images
        </Checkbox>
        <Checkbox
          checked={row.thinking}
          onChange={(event) => set({ thinking: event.target.checked })}
        >
          Supports thinking
        </Checkbox>
      </div>
      {(error || needsKey) && (
        <p className="t-cap">
          {error
            ? "rho can’t check this, because the server doesn’t answer."
            : `rho can’t check this with ${name}, because only a sandbox can use the key.`}
        </p>
      )}
    </Dialog>
  );
}
