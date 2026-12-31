import { type FormEvent, useState } from "react";
import {
  assertVariableName,
  looksSecret,
} from "../../../../src/core/service-names.ts";
import { oneLine } from "../../../../src/core/text.ts";
import {
  Button,
  Checkbox,
  Dialog,
  Notice,
  TextField,
} from "../design/index.ts";
import type { ListedResource } from "../rho/client.ts";
import { useKeys, useMcpServers } from "../rho/context.tsx";
import { serverWarning, serviceKeys, usableNames } from "../rho/services.ts";
import { count, list, resourceName } from "../rho/text.ts";
import { Problem, problemWith } from "./parts.tsx";
import type { Draft } from "./profile-draft.ts";

type Lists = Pick<Draft, "keys" | "mcpServers">;

/** Choose the API keys and remote MCP servers of a profile. */
export function ProfileServices({
  profile,
  keys: hadKeys,
  mcpServers: hadServers,
  onUse,
  onAddKey,
  onClose,
}: Lists & {
  profile: string;
  onUse: (lists: Lists) => void;
  onAddKey: () => void;
  onClose: () => void;
}) {
  const allKeys = useKeys();
  const { data: servers, error: serversError } = useMcpServers();
  const keys = serviceKeys(allKeys.data);
  const [chosenKeys, setKeys] = useState(hadKeys);
  const [chosenServers, setServers] = useState(hadServers);
  // rho refuses a list with a name that it doesn't have.
  const usableKeys = usableNames("key", allKeys.data, undefined);
  const usableServers = usableNames("server", undefined, servers);
  const goneKeys = missing(hadKeys, usableKeys);
  const goneServers = missing(hadServers, usableServers);
  const gone = [...goneKeys, ...goneServers].map(oneLine);
  // Without an answer from sbx, a list stays as it is.
  const nextKeys = chosenKeys.filter((name) => !goneKeys.includes(name));
  const nextServers = chosenServers.filter(
    (name) => !goneServers.includes(name),
  );
  const total = nextKeys.length + nextServers.length;
  const groups = [
    {
      title: "MCP servers",
      items: (servers ?? []).map((server) => ({
        name: server.name,
        host: server.host,
        warning: serverWarning(server),
        disabled: server.onHost,
        mono: false,
        checked: nextServers.includes(server.name),
        toggle: () => setServers(toggled(chosenServers, server.name)),
      })),
    },
    {
      title: "API keys",
      items: (keys ?? []).map(({ variable, host, stored }) => ({
        name: variable,
        host,
        warning: stored ? undefined : "No key yet",
        disabled: false,
        mono: true,
        checked: nextKeys.includes(variable),
        toggle: () => setKeys(toggled(chosenKeys, variable)),
      })),
    },
  ].filter(({ items }) => items.length > 0);
  const isLoaded =
    (keys || allKeys.error) !== undefined &&
    (servers || serversError) !== undefined;
  return (
    <Dialog
      title={`Services for ${profile}`}
      text="Projects with this profile get only the ones you tick."
      onClose={onClose}
      actions={
        <>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          {groups.length === 0 && gone.length === 0 ? (
            <Button kind="main" disabled={!isLoaded} onClick={onAddKey}>
              Add an API key
            </Button>
          ) : (
            <Button
              kind="main"
              disabled={!isLoaded}
              onClick={() => onUse({ keys: nextKeys, mcpServers: nextServers })}
            >
              {total === 0
                ? "Use no services"
                : total === 1
                  ? "Use this service"
                  : `Use these ${count(total, "service")}`}
            </Button>
          )}
        </>
      }
    >
      <Problem error={allKeys.error ?? serversError} />
      {gone.length > 0 && (
        <Notice tone="warn">
          {`Projects can’t use ${list(gone)} any more, so ${gone.length === 1 ? "it goes" : "they go"} from this profile.`}
        </Notice>
      )}
      {!isLoaded && <p className="mid">Asking sbx…</p>}
      {isLoaded && groups.length === 0 && (
        <p className="mid">
          You have no API keys for services and no MCP servers yet.
        </p>
      )}
      {groups.length > 0 && (
        <section
          className="model-list"
          aria-label="Services"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard must reach it
          tabIndex={0}
        >
          {groups.map(({ title, items }) => (
            <div key={title} className="model-group">
              <h3 className="t-label">{title}</h3>
              {items.map((item) => (
                <Checkbox
                  key={item.name}
                  checked={item.checked}
                  disabled={item.disabled}
                  onChange={item.toggle}
                >
                  <span className="spread">
                    <span className={item.mono ? "mono reads" : "reads"}>
                      {oneLine(item.name)}
                    </span>{" "}
                    <span className="t-cap">
                      {item.warning && (
                        <span className="warn-text">{item.warning}</span>
                      )}
                      {item.warning && item.host && " · "}
                      {item.host && oneLine(item.host)}
                    </span>
                  </span>
                </Checkbox>
              ))}
            </div>
          ))}
        </section>
      )}
      {total > 0 && (
        <Notice tone="warn">
          {`${nextServers.length > 0 ? `Pi can do whatever your login or key allows in ${list(nextServers.map(oneLine))}. ` : ""}Anything in the sandbox can use what you tick here, not only Pi.`}
        </Notice>
      )}
    </Dialog>
  );
}

const toggled = (names: string[], name: string) =>
  names.includes(name)
    ? names.filter((item) => item !== name)
    : [...names, name];

/** The names that rho would refuse. None if it doesn't know which there are. */
const missing = (names: string[], usable: string[] | undefined) =>
  usable ? names.filter((name) => !usable.includes(name)) : [];

/** What a local MCP server that the profile picks still needs. */
interface Need {
  server: string;
  variable: string;
}

/** The variables that picked servers read, and that the profile doesn't give. */
export function needsOf(resources: ListedResource[], draft: Draft): Need[] {
  return resources
    .filter(({ id }) => draft.picked.has(id))
    .flatMap(({ name, needs = [] }) =>
      needs
        .filter(
          (variable) =>
            !draft.keys.includes(variable) &&
            !Object.hasOwn(draft.env, variable),
        )
        .map((variable) => ({ server: resourceName(name), variable })),
    );
}

/** A profile's keys and servers, and the way to choose others. */
export function ServicesOf({
  keys,
  mcpServers,
  needs,
  onChoose,
  onUseKey,
  onAddKey,
  onAddVariable,
}: Lists & {
  needs: Need[];
  onChoose: () => void;
  /** Add a key to the profile that rho has already. */
  onUseKey: (name: string) => void;
  onAddKey: (name: string) => void;
  onAddVariable: (name: string) => void;
}) {
  const { data: allKeys } = useKeys();
  const { data: servers } = useMcpServers();
  const known = serviceKeys(allKeys);
  const rows = [
    ...mcpServers.map((name) => {
      const server = servers?.find((item) => item.name === name);
      return {
        name,
        type: "MCP server",
        warning: server
          ? serverWarning(server)
          : servers && "No longer in Services",
      };
    }),
    ...keys.map((name) => {
      const key = known?.find(({ variable }) => variable === name);
      return {
        name,
        type: "API key",
        warning: !key
          ? known && "No longer in Services"
          : key.stored
            ? undefined
            : "No key yet",
      };
    }),
  ];
  return (
    <div className="stack-2">
      <h2 className="t-head">Services</h2>
      {rows.length > 0 ? (
        <>
          <ul>
            {rows.map(({ name, type, warning }) => (
              <li key={`${type} ${name}`} className="rho-row is-model">
                <span
                  className={
                    type === "API key"
                      ? "mono reads rho-grow"
                      : "reads rho-grow"
                  }
                >
                  {oneLine(name)}
                </span>
                {warning ? (
                  <span className="t-cap warn-text">{warning}</span>
                ) : (
                  <span className="t-cap">{type}</span>
                )}
              </li>
            ))}
          </ul>
          <p className="t-cap">
            Anything in the sandbox can use {rows.length === 1 ? "it" : "these"}
            , not only Pi.
          </p>
        </>
      ) : (
        <p className="mid">No API keys for services, and no remote servers.</p>
      )}
      {needs.map(({ server, variable }) => {
        const hasKey = known?.some((key) => key.variable === variable);
        const isKey = hasKey || looksSecret(variable);
        return (
          <Notice key={`${server} ${variable}`} tone="warn">
            <div className="stack-2">
              <p className="reads">
                {server} doesn’t start without{" "}
                <span className="mono">{variable}</span>, which this profile
                doesn’t have.
              </p>
              <div>
                <Button
                  size="sm"
                  label={`Add ${variable}`}
                  disabled={!known}
                  onClick={() =>
                    hasKey
                      ? onUseKey(variable)
                      : isKey
                        ? onAddKey(variable)
                        : onAddVariable(variable)
                  }
                >
                  {hasKey ? "Add it" : "Add…"}
                </Button>
              </div>
            </div>
          </Notice>
        );
      })}
      <div>
        <Button size="sm" onClick={onChoose}>
          Choose services…
        </Button>
      </div>
    </div>
  );
}

/** Add a plain variable, or lead to an API key if it looks like one. */
export function AddVariable({
  profile,
  name: given = "",
  taken,
  onAdd,
  onUseKey,
  onAddKey,
  onClose,
}: {
  profile: string;
  name?: string | undefined;
  /** The names of the profile's variables and keys. */
  taken: string[];
  onAdd: (name: string, value: string) => void;
  onUseKey: (name: string) => void;
  onAddKey: (name: string) => void;
  onClose: () => void;
}) {
  const { data: allKeys } = useKeys();
  const [name, setName] = useState(given);
  const [value, setValue] = useState("");
  const [left, setLeft] = useState(false);
  const isSecret = looksSecret(name);
  const hasKey = serviceKeys(allKeys)?.some(
    ({ variable }) => variable === name.toUpperCase(),
  );
  const isTaken = taken.includes(name);
  const problem = isTaken
    ? "The profile has this already."
    : !isSecret && problemWith(() => assertVariableName(name));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (problem) return;
    if (!isSecret) onAdd(name, value);
    else if (hasKey) onUseKey(name.toUpperCase());
    else onAddKey(name.toUpperCase());
  };
  return (
    <Dialog
      title={`Add a variable to ${profile}`}
      text="Skills and scripts in the sandbox can read it."
      onClose={onClose}
      actions={
        <>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button
            kind="main"
            type="submit"
            form="add-variable"
            disabled={Boolean(problem) || (!isSecret && value === "")}
          >
            {!isSecret
              ? "Add variable"
              : hasKey
                ? "Use your API key"
                : "Add an API key instead"}
          </Button>
        </>
      }
    >
      <form id="add-variable" className="section" onSubmit={submit}>
        <TextField
          label="Name"
          mono
          placeholder="LOG_LEVEL"
          value={name}
          onChange={(event) => setName(event.target.value.trim())}
          onBlur={() => name && setLeft(true)}
          error={(isTaken || left) && problem}
        />
        {!isSecret && (
          <TextField
            label="Value"
            mono
            placeholder="debug"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        )}
      </form>
      {isSecret && !isTaken && (
        <Notice tone="warn" title="This looks like a key">
          {hasKey
            ? "rho has an API key with this name. The profile can list that one."
            : "rho saves variables as plain text, and Git keeps every old version. Add it as an API key, and only sbx has it."}
        </Notice>
      )}
    </Dialog>
  );
}
