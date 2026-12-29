import { useState } from "react";
import { isOpenAi } from "../../../../src/core/model-keys.ts";
import {
  Button,
  Checkbox,
  Dialog,
  Notice,
  Radio,
  SearchField,
  Select,
} from "../design/index.ts";
import type { ListedProvider } from "../rho/client.ts";
import {
  count,
  list,
  modelLabel,
  serverName,
  serverOf,
  startModel,
} from "../rho/text.ts";

/** Choose what the projects of a profile may use. */
export function ProfileModels({
  profile,
  models,
  servers,
  choosing,
  onUse,
  onClose,
}: {
  profile: string;
  /** Undefined for every model that needs no API key. */
  models: string[] | undefined;
  servers: ListedProvider[];
  /** The user came here to choose models, so start with that. */
  choosing: boolean;
  onUse: (models: string[] | undefined) => void;
  onClose: () => void;
}) {
  const usual = startModel(servers);
  const [only, setOnly] = useState(models !== undefined || choosing || !usual);
  // rho refuses a list with a model that it doesn't have.
  const gone = models?.filter((name) => !serverOf(name, servers)) ?? [];
  const [chosen, setChosen] = useState(
    models?.filter((name) => !gone.includes(name)) ?? [],
  );
  const [query, setQuery] = useState("");
  const wanted = query.trim().toLowerCase();
  const groups = servers
    .map((server) => ({
      server,
      items: server.models.filter(
        ({ id, added }) => added && id.toLowerCase().includes(wanted),
      ),
    }))
    .filter(({ items }) => items.length > 0);
  const paid = keyServers(chosen, servers);

  const toggle = (name: string) =>
    setChosen((before) =>
      before.includes(name)
        ? before.filter((item) => item !== name)
        : [...before, name],
    );
  const startWith = (name: string) =>
    setChosen((before) => [name, ...before.filter((item) => item !== name)]);
  return (
    <Dialog
      title={`Models for ${profile}`}
      onClose={onClose}
      actions={
        <>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button
            kind="main"
            disabled={only && chosen.length === 0}
            onClick={() => onUse(only ? chosen : undefined)}
          >
            {!only
              ? "Use them all"
              : chosen.length > 1
                ? `Use these ${count(chosen.length, "model")}`
                : "Use this model"}
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Which models">
        <Radio
          className="is-row"
          name="which-models"
          checked={!only}
          onChange={() => setOnly(false)}
          note={
            usual
              ? `Pi starts with ${usual.id}.`
              : "You have none, so Pi couldn’t start."
          }
        >
          Every model that needs no API key
        </Radio>
        <Radio
          className="is-row"
          name="which-models"
          checked={only}
          onChange={() => setOnly(true)}
          note="With or without an API key. A model that needs a key has to be chosen here."
        >
          Only the ones you choose
        </Radio>
      </div>
      {only && (
        <>
          {gone.length > 0 && (
            <Notice tone="warn">
              {`Models no longer has ${list(gone)}, so ${gone.length === 1 ? "it isn’t" : "they aren’t"} in this list.`}
            </Notice>
          )}
          <SearchField
            label="Find a model"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <section
            className="model-list"
            aria-label="Models"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard must reach it
            tabIndex={0}
          >
            {groups.map(({ server, items }) => (
              <div key={server.provider} className="model-group">
                <div className="spread">
                  <h3 className="t-label">{server.provider}</h3>
                  <span className="t-cap">
                    {!server.needsKey
                      ? "No API key needed"
                      : server.keyStored === false
                        ? "Needs an API key, which is missing"
                        : "Needs an API key"}
                  </span>
                </div>
                {items.map(({ id }) => {
                  const name = `${server.provider}/${id}`;
                  return (
                    <Checkbox
                      key={id}
                      checked={chosen.includes(name)}
                      onChange={() => toggle(name)}
                    >
                      <span className="mono reads">{id}</span>
                    </Checkbox>
                  );
                })}
              </div>
            ))}
            {groups.length === 0 && (
              <p className="mid model-group">
                {wanted
                  ? "No model matches. Try a shorter name."
                  : "You have no models yet. Add a server in Models first."}
              </p>
            )}
          </section>
          {chosen.length > 0 && (
            <Select
              label="Pi starts with"
              value={chosen[0]}
              onChange={(event) => startWith(event.target.value)}
              options={servers
                .flatMap(({ provider, models }) =>
                  models.map(({ id }) => `${provider}/${id}`),
                )
                .filter((name) => chosen.includes(name))
                .map((name) => ({
                  value: name,
                  label: modelLabel(name, servers),
                }))}
            />
          )}
          {paid.length > 0 && (
            <Notice>
              {`Projects with this profile can send prompts and code to ${list(paid.map(serverName))}, and ${paid.some(isOpenAi) ? "spend money with" : "use"} your API key.`}
            </Notice>
          )}
        </>
      )}
    </Dialog>
  );
}

/** The servers of these models that need an API key. */
export function keyServers(
  models: string[],
  servers: ListedProvider[] | undefined,
): ListedProvider[] {
  const found = models.flatMap((name) => serverOf(name, servers) ?? []);
  return [...new Set(found)].filter(({ needsKey }) => needsKey);
}

/** What a profile's models are, and the way to choose others. */
export function ModelsOf({
  models,
  servers,
  onChoose,
}: {
  models: string[] | undefined;
  servers: ListedProvider[] | undefined;
  onChoose: () => void;
}) {
  const usual = startModel(servers);
  const start = models?.find((name) => !servers || serverOf(name, servers));
  return (
    <div className="stack-2">
      <h2 className="t-head">Models</h2>
      {models ? (
        <>
          <ul>
            {models.map((name) => (
              <li key={name} className="rho-row is-model">
                <span className="mono reads rho-grow">
                  {modelLabel(name, servers)}
                </span>
                {name === start ? (
                  <span className="t-cap">Pi starts with this</span>
                ) : (
                  servers &&
                  !serverOf(name, servers) && (
                    <span className="t-cap warn-text">No longer in Models</span>
                  )
                )}
              </li>
            ))}
          </ul>
          <p className="t-cap">
            Projects can use only {models.length === 1 ? "this one" : "these"}.{" "}
            {whatIsSent(models, servers)}
          </p>
        </>
      ) : (
        <p className="mid">
          Every model that needs no API key.
          {usual && (
            <>
              {" "}
              Pi starts with <span className="mono">{usual.id}</span>.
            </>
          )}
        </p>
      )}
      <div>
        <Button size="sm" disabled={!servers} onClick={onChoose}>
          Choose models…
        </Button>
      </div>
    </div>
  );
}

const WORDS = ["", "one", "two", "three", "four", "five", "six"];

/** Such as `The first two send prompts and code to OpenAI, with your API key.` */
function whatIsSent(
  models: string[],
  servers: ListedProvider[] | undefined,
): string {
  const paid = models.filter((name) => serverOf(name, servers)?.needsKey);
  if (paid.length === 0) return "";
  const leads = paid.every((name, index) => name === models[index]);
  const one = paid.length === 1;
  const who =
    paid.length === models.length
      ? one
        ? "It"
        : "They"
      : leads
        ? one
          ? "The first one"
          : `The first ${WORDS[paid.length] ?? paid.length}`
        : list(paid.map((name) => modelLabel(name, servers)));
  const names = list(keyServers(paid, servers).map(serverName));
  return `${who} ${one ? "sends" : "send"} prompts and code to ${names}, with your API key.`;
}
