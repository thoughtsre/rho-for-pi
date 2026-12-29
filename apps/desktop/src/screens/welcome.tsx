import { type FormEvent, type ReactNode, useState } from "react";
import { Button, Icon, Mark, Sheet, TextField } from "../design/index.ts";
import type { Check } from "../rho/client.ts";
import { useLoaded, useModels, useRho } from "../rho/context.tsx";
import { hasModels, list, startModel } from "../rho/text.ts";
import { Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";

/** The first launch: check this Mac, connect a model provider, choose a folder. */
export function Welcome() {
  const rho = useRho();
  const open = useOpen();
  const [url, setUrl] = useState("");
  const {
    data: checks,
    error,
    reload,
  } = useLoaded("machine", () => rho.doctor({ start: false }));
  const { data: providers } = useModels();
  const connected = hasModels(providers);
  const model = startModel(providers);
  const machine = checks?.filter(({ group }) => group === "machine");
  const failed = machine?.filter(({ status }) => status === "fail");
  const ready = failed?.length === 0;

  const connect = (event: FormEvent) => {
    event.preventDefault();
    if (url.trim()) open({ screen: "add-server", url: url.trim() });
  };
  const choose = async () => {
    const folder = await rho.host.choose(
      "folder",
      "Choose a folder for Pi to work in",
    );
    if (folder) open({ screen: "new-project", folder });
  };
  return (
    <Sheet centred>
      <div className="welcome stack-5">
        <div className="stack">
          <Mark size={64} />
          <div>
            <h1 className="t-display">Set up rho</h1>
            <p className="mid welcome-text">
              Three steps, and Pi can start in its own sandbox.
            </p>
          </div>
        </div>
        <ol>
          <WelcomeStep
            number={1}
            state={ready ? "done" : failed ? "bad" : "now"}
            title={
              ready
                ? "This Mac is ready"
                : failed
                  ? "This Mac isn’t ready"
                  : "Checking this Mac"
            }
          >
            <Problem error={error} />
            {ready && <p className="mid">{machineSentence(machine ?? [])}</p>}
            {failed?.map(({ name, message }) => (
              <p key={name} className="reads selectable">
                <strong>{name}</strong>: {message}
              </p>
            ))}
            {(error || (failed && !ready)) && (
              <div className="line welcome-actions">
                <Button onClick={reload}>Check again</Button>
              </div>
            )}
          </WelcomeStep>
          <WelcomeStep
            number={2}
            state={connected ? "done" : ready ? "now" : "later"}
            title="Connect a model provider"
          >
            {connected ? (
              <p className="mid">
                {model ? (
                  <>
                    Pi starts with <span className="mono">{model.id}</span>.
                  </>
                ) : (
                  "A profile chooses which of your models Pi starts with."
                )}
              </p>
            ) : (
              <>
                <p className="mid">
                  Any OpenAI-compatible server, on this Mac or another one. Or
                  OpenAI itself.
                </p>
                {ready && (
                  <form className="welcome-actions stack" onSubmit={connect}>
                    <TextField
                      label="Server address"
                      mono
                      placeholder="http://localhost:1234/v1"
                      value={url}
                      onChange={(event) => setUrl(event.target.value)}
                      action={
                        <Button
                          kind="main"
                          type="submit"
                          disabled={!url.trim()}
                        >
                          Connect
                        </Button>
                      }
                    />
                    <div>
                      <Button
                        onClick={() =>
                          open({ screen: "add-server", openai: true })
                        }
                      >
                        Use OpenAI’s API…
                      </Button>
                    </div>
                  </form>
                )}
              </>
            )}
          </WelcomeStep>
          <WelcomeStep
            number={3}
            state={ready && connected ? "now" : "later"}
            title="Choose your first folder"
          >
            <p className="mid">
              Pi will be able to open this folder, and no other folder on your
              Mac.
            </p>
            {ready && connected && (
              <div className="line welcome-actions">
                <Button kind="main" onClick={choose}>
                  Choose a folder…
                </Button>
              </div>
            )}
          </WelcomeStep>
        </ol>
      </div>
    </Sheet>
  );
}

function WelcomeStep({
  number,
  state,
  title,
  children,
}: {
  number: number;
  state: "done" | "now" | "bad" | "later";
  title: string;
  children: ReactNode;
}) {
  return (
    <li className={`step is-tall is-${state}`}>
      <span
        className={state === "now" ? "step-number" : `step-number is-${state}`}
      >
        {state === "done" ? (
          <Icon name="check" label="Done" />
        ) : state === "bad" ? (
          <Icon name="cross" label="Failed" />
        ) : (
          number
        )}
      </span>
      <div className="rho-grow lines">
        <h2 className="t-head">{title}</h2>
        {children}
      </div>
    </li>
  );
}

/** Such as `macOS on Apple silicon, Node.js 26.15.0 and Git 2.50.1. sbx 0.57.0 works, and is signed in.` */
function machineSentence(checks: Check[]): string {
  const say = ({ name, message }: Check) =>
    name === "Platform" ? message : `${name} ${message}`;
  const sbx = checks.filter(({ name }) => name === "sbx").map(say);
  return `${[list(checks.filter(({ name }) => name !== "sbx").map(say)), ...sbx].join(". ")}.`;
}
