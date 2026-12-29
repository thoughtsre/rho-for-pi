import type { ReactNode } from "react";
import { isOpenAi } from "../../../../src/core/model-keys.ts";
import { OPENAI_MODELS } from "../../../../src/core/openai-models.ts";
import { Button, Icon, type IconName } from "../design/index.ts";
import { useAbout, useModels, useRho, useTask } from "../rho/context.tsx";
import { count } from "../rho/text.ts";
import { useEnterKey } from "./enter-key.tsx";
import { Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";

/** Add all the OpenAI models that rho knows, and then the key. */
export function AddOpenAi({ onCancel }: { onCancel: () => void }) {
  const rho = useRho();
  const open = useOpen();
  const task = useTask();
  const enterKey = useEnterKey();
  const { terminal } = useAbout();
  const { data: servers, error } = useModels();
  const server = servers?.find(isOpenAi);
  const has = new Set(server?.models.map(({ id }) => id));
  const fresh = OPENAI_MODELS.filter(({ id }) => !has.has(id)).length;
  const needsKey = !server?.keyStored;
  const add = () =>
    task.run(async () => {
      if (fresh > 0) await rho.addOpenAi();
      await enterKey(isOpenAi);
    });
  return (
    <div className="columns is-far">
      <section className="stack-5 ask-main">
        <ol>
          <AddStep
            icon="layers"
            title={
              !server
                ? `rho adds all ${fresh} models`
                : fresh > 0
                  ? `rho adds ${count(fresh, "new model")}`
                  : "You have all of its models"
            }
          >
            {fresh > 0
              ? "It knows their sizes already, so there’s nothing to fill in."
              : `rho knows ${OPENAI_MODELS.length}, and they are all in Models.`}
          </AddStep>
          <AddStep
            icon="key"
            title={
              needsKey
                ? `You enter your API key in ${terminal}`
                : "sbx has your API key"
            }
          >
            {needsKey
              ? "sbx asks for it and keeps it. rho and Pi never see it."
              : "You can replace it in Models. rho and Pi never see it."}
          </AddStep>
          <AddStep icon="lock" title="You choose which profiles can use them">
            Until then, every project is blocked from OpenAI.
          </AddStep>
        </ol>
        <Problem error={task.error ?? error} />
        <div className="line">
          {fresh === 0 && !needsKey ? (
            <Button kind="main" onClick={() => open({ screen: "models" })}>
              Open Models
            </Button>
          ) : (
            <Button
              kind="main"
              disabled={!servers || task.running}
              onClick={add}
            >
              {task.running
                ? "Adding…"
                : fresh === 0
                  ? "Enter key…"
                  : needsKey
                    ? "Add and enter key…"
                    : "Add models"}
            </Button>
          )}
          <Button kind="quiet" disabled={task.running} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </section>
      <section className="stack-5 side-column">
        <div className="lines">
          <h2 className="t-head">Use a separate key</h2>
          <p className="mid">
            Give it a low budget at OpenAI. Pi can’t read the key, but anything
            in the sandbox can spend money with it.
          </p>
        </div>
        <div className="lines">
          <h2 className="t-head">What OpenAI gets</h2>
          <p className="mid">
            Your prompts, and the code that Pi reads, from projects that use
            these models.
          </p>
        </div>
      </section>
    </div>
  );
}

function AddStep({
  icon,
  title,
  children,
}: {
  icon: IconName;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="step">
      <span className="step-number is-icon">
        <Icon name={icon} />
      </span>
      <div className="rho-grow">
        <div className="step-title">{title}</div>
        <div className="mid">{children}</div>
      </div>
    </li>
  );
}
