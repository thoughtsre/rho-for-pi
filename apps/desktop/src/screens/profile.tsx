import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import type { JsonObject } from "../../../../src/core/json.ts";
import {
  Button,
  Checkbox,
  EmptyState,
  SearchField,
  Segmented,
  Select,
  Sheet,
  Switch,
  TextField,
} from "../design/index.ts";
import type { ListedProfile, ListedResource } from "../rho/client.ts";
import {
  useLoaded,
  useModels,
  useProfiles,
  useRho,
  useTask,
} from "../rho/context.tsx";
import { packageParts, resourceName, THINKING, typeName } from "../rho/text.ts";
import { matches, ResourceName, useCases } from "./library.tsx";
import { Problem } from "./parts.tsx";
import {
  changesOf,
  type Draft,
  draftOf,
  type Item,
  itemsOf,
} from "./profile-draft.ts";
import { ModelsOf, ProfileModels } from "./profile-models.tsx";
import {
  AddVariable,
  needsOf,
  ProfileServices,
  ServicesOf,
} from "./profile-services.tsx";
import {
  type NewProjectForm,
  type Route,
  type UnsavedProfile,
  useOpen,
} from "./route.tsx";

export function ProfileScreen({
  name,
  forProject,
  choose,
  back,
  unsaved,
}: {
  name?: string | undefined;
  forProject?: NewProjectForm | undefined;
  /** Open the dialog that chooses its models or services. */
  choose?: true | "services" | undefined;
  /** Where to go afterwards, instead of the list of profiles. */
  back?: Route | undefined;
  unsaved?: UnsavedProfile | undefined;
}) {
  const rho = useRho();
  const open = useOpen();
  const { data: profiles, error: profilesError } = useProfiles();
  const { data: resources, error: resourcesError } = useLoaded(
    "resources",
    rho.resources,
  );
  const profile = profiles?.find((item) => item.name === name);
  const parent = forProject
    ? {
        label: "New project",
        open: () => open({ screen: "new-project", ...forProject }),
      }
    : back
      ? { label: "Back", open: () => open(back) }
      : { label: "Profiles", open: () => open({ screen: "profiles" }) };
  const saved = (profile: string) =>
    forProject
      ? open({ screen: "new-project", ...forProject, profile })
      : parent.open();
  const error = profilesError ?? resourcesError;
  if (!profiles || !resources || (name && !profile)) {
    return (
      <Sheet title={name ?? "New profile"} parent={parent}>
        <Problem error={error} />
        {profiles && name && !profile && (
          <p className="mid">This profile no longer exists.</p>
        )}
      </Sheet>
    );
  }
  return (
    <Editor
      key={name}
      profile={profile}
      resources={resources}
      parent={parent}
      choose={choose}
      unsaved={unsaved}
      onAddResource={() =>
        open({ screen: "add-resource", ...(forProject && { forProject }) })
      }
      onAddKey={(key, unsaved) =>
        open({
          screen: "add-service-key",
          ...(key && { name: key }),
          back: {
            screen: "profile",
            ...(name && { name }),
            ...(forProject && { forProject }),
            ...{ choose: "services", back, unsaved },
          },
        })
      }
      onSaved={saved}
    />
  );
}

function Editor({
  profile,
  resources,
  parent,
  choose,
  unsaved,
  onAddResource,
  onAddKey,
  onSaved,
}: {
  profile: ListedProfile | undefined;
  resources: ListedResource[];
  parent: { label: string; open: () => void };
  choose: true | "services" | undefined;
  unsaved: UnsavedProfile | undefined;
  onAddResource: () => void;
  /** Add an API key, and come back to what isn't saved yet. */
  onAddKey: (key: string | undefined, unsaved: UnsavedProfile) => void;
  onSaved: (name: string) => void;
}) {
  const rho = useRho();
  const task = useTask();
  const { data: servers } = useModels();
  const [choosing, setChoosing] = useState<Dialogs>(
    choose === true ? "models" : choose,
  );
  const [name, setName] = useState(unsaved?.name ?? "");
  const [query, setQuery] = useState("");
  const items = useMemo(
    () => itemsOf(resources, profile),
    [resources, profile],
  );
  const saved = useMemo(() => draftOf(items, profile), [items, profile]);
  const [draft, setDraft] = useState<Draft>(unsaved?.draft ?? saved);
  const untouched = useRef(!unsaved);
  // Follow the saved profile until the user changes something here.
  useEffect(() => {
    if (untouched.current) setDraft(saved);
  }, [saved]);

  const change = (update: Partial<Draft>) => {
    untouched.current = false;
    task.clear();
    setDraft((before) => ({ ...before, ...update }));
  };
  const pick = (ids: string[], on: boolean) => {
    const picked = new Set(draft.picked);
    for (const id of ids) {
      if (on) picked.add(id);
      else picked.delete(id);
    }
    change({ picked });
  };
  const setSetting = (key: string, value: unknown) => {
    const { [key]: _, ...others } = draft.settings;
    change({
      settings: value === undefined ? others : { ...others, [key]: value },
    });
  };

  const changes = changesOf(items, saved, draft, !profile);
  const total = draft.picked.size;
  const canSave =
    changes !== undefined && (profile || name.trim()) && !task.running;
  const save = async () => {
    if (!changes) return;
    const saving = profile?.name ?? name.trim();
    const done = await task.run(() =>
      rho.saveProfile(profile ? "edit" : "create", saving, changes),
    );
    if (done) onSaved(saving);
  };
  const title = profile?.name ?? (name.trim() || "the new profile");
  const close = () => setChoosing(undefined);
  const addKey = (key?: string) => onAddKey(key, { name, draft });
  const addToKeys = (key: string) => {
    if (!draft.keys.includes(key)) change({ keys: [...draft.keys, key] });
    close();
  };
  const setVariable = (key: string, value: string | undefined) => {
    const { [key]: _, ...others } = draft.env;
    change({ env: value === undefined ? others : { ...others, [key]: value } });
  };
  const undo = () => {
    untouched.current = true;
    setDraft(saved);
    task.clear();
  };
  const shown = items.filter(({ resource, id }) =>
    resource
      ? matches(resource, query)
      : id.includes(query.trim().toLowerCase()),
  );
  const missing = shown.filter(({ resource }) => !resource);

  return (
    <Sheet
      title={profile?.name ?? "New profile"}
      parent={parent}
      about={
        profile &&
        "Projects that already use this profile keep their own copies."
      }
      actions={
        <>
          {profile && (
            <Button
              kind="quiet"
              disabled={!changes || task.running}
              onClick={undo}
            >
              Undo changes
            </Button>
          )}
          <Button kind="main" disabled={!canSave} onClick={save}>
            Save profile
          </Button>
        </>
      }
    >
      <Problem error={task.error} />
      <div className="columns">
        <section className="section main-column">
          {!profile && (
            <TextField
              label="Name"
              placeholder="writing"
              value={name}
              onChange={(event) => setName(event.target.value)}
              hint="Lowercase letters, digits and dashes, starting with a letter."
            />
          )}
          {items.length === 0 ? (
            <EmptyState
              outlined
              title="Your library is empty"
              action={<Button onClick={onAddResource}>Add to library</Button>}
            >
              Add skills and other resources there to pick them here. A profile
              also works without any.
            </EmptyState>
          ) : (
            <>
              <SearchField
                label="Find a resource"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <p className="t-cap">
                <strong>Sandbox</strong> copies are only for Pi.{" "}
                <strong>Folder</strong> copies go in the project’s own{" "}
                <span className="mono">.pi</span> folder, so your repo can track
                them.
              </p>
            </>
          )}
          {useCases(shown.flatMap(({ resource }) => resource ?? [])).map(
            ({ useCase }) => (
              <UseCase
                key={useCase}
                name={useCase}
                all={items.filter(
                  ({ resource }) => resource?.useCase === useCase,
                )}
                shown={shown.filter(
                  ({ resource }) => resource?.useCase === useCase,
                )}
                draft={draft}
                onPick={pick}
                onScope={(id, scope) =>
                  change({ scopes: new Map(draft.scopes).set(id, scope) })
                }
              />
            ),
          )}
          {missing.length > 0 && (
            <UseCase
              name="No longer in the library"
              all={missing}
              shown={missing}
              draft={draft}
              onPick={pick}
            />
          )}
          {items.length > 0 && shown.length === 0 && (
            <p className="mid">
              Nothing in the library matches. Try a shorter name.
            </p>
          )}
        </section>
        <section className="stack-5 side-column">
          <div className="lines">
            <div className="t-display">{total}</div>
            <p className="mid">
              {total === 1 ? "resource" : "resources"} in this profile
            </p>
            {total === 0 && (
              <p className="mid">
                This is plain Pi. You can add resources later.
              </p>
            )}
          </div>
          <ModelsOf
            models={draft.models}
            servers={servers}
            onChoose={() => setChoosing("models")}
          />
          <ServicesOf
            keys={draft.keys}
            mcpServers={draft.mcpServers}
            needs={needsOf(resources, draft)}
            onChoose={() => setChoosing("services")}
            onUseKey={addToKeys}
            onAddKey={addKey}
            onAddVariable={(variable) => setChoosing({ variable })}
          />
          <Settings settings={draft.settings} onSet={setSetting} />
          <Variables
            env={draft.env}
            onRemove={(variable) => setVariable(variable, undefined)}
            onAdd={() => setChoosing({ variable: "" })}
          />
        </section>
      </div>
      {choosing === "models" && servers && (
        <ProfileModels
          profile={title}
          models={draft.models}
          servers={servers}
          choosing={choose === true}
          onUse={(models) => {
            change({ models });
            close();
          }}
          onClose={close}
        />
      )}
      {choosing === "services" && (
        <ProfileServices
          profile={title}
          keys={draft.keys}
          mcpServers={draft.mcpServers}
          onUse={(lists) => {
            change(lists);
            close();
          }}
          onAddKey={() => addKey()}
          onClose={close}
        />
      )}
      {typeof choosing === "object" && (
        <AddVariable
          profile={title}
          name={choosing.variable}
          taken={[...Object.keys(draft.env), ...draft.keys]}
          onAdd={(variable, value) => {
            setVariable(variable, value);
            close();
          }}
          onUseKey={addToKeys}
          onAddKey={addKey}
          onClose={close}
        />
      )}
    </Sheet>
  );
}

/** Which dialog is open. A variable can have a name already. */
type Dialogs = "models" | "services" | { variable: string } | undefined;

function UseCase({
  name,
  all,
  shown,
  draft,
  onPick,
  onScope,
}: {
  name: string;
  all: Item[];
  shown: Item[];
  draft: Draft;
  onPick: (ids: string[], on: boolean) => void;
  onScope?: (id: string, scope: "user" | "repo") => void;
}) {
  const on = all.filter(({ id }) => draft.picked.has(id)).length;
  const head = useRef<HTMLDivElement>(null);
  const some = on > 0 && on < all.length;
  useEffect(() => {
    const box = head.current?.querySelector("input");
    if (box) box.indeterminate = some;
  }, [some]);
  return (
    <div className="pick-group">
      <div ref={head} className="pick-line is-head">
        <Checkbox
          checked={on === all.length}
          onChange={() =>
            onPick(
              all.map(({ id }) => id),
              on !== all.length,
            )
          }
        >
          <span className="t-head">{name}</span>
        </Checkbox>
        <span className="t-cap">
          {on} of {all.length}
        </span>
      </div>
      {shown.map(({ id, resource }) => (
        <div key={id} className="pick-line">
          <Checkbox
            checked={draft.picked.has(id)}
            onChange={(event) => onPick([id], event.target.checked)}
          >
            <span className="line">
              {resource && !("source" in resource) ? (
                <ResourceName item={resource} />
              ) : (
                <PackageName id={id} item={resource} />
              )}
              <span className="dim">{resource && typeName(resource.type)}</span>
            </span>
          </Checkbox>
          {resource &&
            "scope" in resource &&
            // rho refuses a folder copy of an MCP server.
            resource.type !== "mcp" &&
            draft.picked.has(id) &&
            onScope && (
              <Segmented
                size="sm"
                label={`Where ${resourceName(id)} goes`}
                options={[
                  { value: "user", label: "Sandbox" },
                  { value: "repo", label: "Folder" },
                ]}
                value={draft.scopes.get(id) ?? resource.scope}
                onChange={(scope) => onScope(id, scope)}
              />
            )}
          {resource && "source" in resource && (
            <span className="mono dim">
              {packageParts(resource.source).version}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

function PackageName({
  id,
  item,
}: {
  id: string;
  item: ListedResource | undefined;
}) {
  return (
    <>
      {item && "source" in item
        ? packageParts(item.source).name
        : resourceName(id)}
    </>
  );
}

const THINKING_KEY = "defaultThinkingLevel";
const HIDE_KEY = "hideThinkingBlock";

function Settings({
  settings,
  onSet,
}: {
  settings: JsonObject;
  onSet: (key: string, value: unknown) => void;
}) {
  const [adding, setAdding] = useState(false);
  const others = Object.entries(settings).filter(
    ([key]) => key !== THINKING_KEY && key !== HIDE_KEY,
  );
  return (
    <div className="section">
      <h2 className="t-head">Pi settings</h2>
      <Select
        label="Thinking"
        value={String(settings[THINKING_KEY] ?? "")}
        onChange={(event) =>
          onSet(THINKING_KEY, event.target.value || undefined)
        }
        options={[{ value: "", label: "Pi’s own setting" }, ...THINKING]}
      />
      <Switch
        checked={settings[HIDE_KEY] === true}
        onChange={(event) => onSet(HIDE_KEY, event.target.checked || undefined)}
      >
        Hide Pi’s thinking
      </Switch>
      <div className="rho-field">
        <span className="t-label">Other settings</span>
        {others.map(([key, value]) => (
          <div key={key} className="setting">
            <div className="rho-grow mono">
              <div className="rho-cut">{key}</div>
              <div className="dim rho-cut">{JSON.stringify(value)}</div>
            </div>
            <Button
              size="sm"
              kind="quiet"
              icon="cross"
              label={`Remove ${key}`}
              onClick={() => onSet(key, undefined)}
            />
          </div>
        ))}
        {adding ? (
          <NewSetting
            taken={Object.keys(settings)}
            onAdd={(key, value) => {
              onSet(key, value);
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        ) : (
          <div>
            <Button size="sm" icon="plus" onClick={() => setAdding(true)}>
              Add a setting
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Variables({
  env,
  onRemove,
  onAdd,
}: {
  env: Record<string, string>;
  onRemove: (name: string) => void;
  onAdd: () => void;
}) {
  return (
    <div className="section">
      <h2 className="t-head">Variables</h2>
      {Object.entries(env).map(([name, value]) => (
        <div key={name} className="setting">
          <div className="rho-grow mono">
            <div className="rho-cut">{name}</div>
            <div className="dim rho-cut">{value}</div>
          </div>
          <Button
            size="sm"
            kind="quiet"
            icon="cross"
            label={`Remove ${name}`}
            onClick={() => onRemove(name)}
          />
        </div>
      ))}
      <div>
        <Button size="sm" icon="plus" onClick={onAdd}>
          Add a variable
        </Button>
      </div>
    </div>
  );
}

function NewSetting({
  taken,
  onAdd,
  onCancel,
}: {
  taken: string[];
  onAdd: (key: string, value: unknown) => void;
  onCancel: () => void;
}) {
  const [key, setKey] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const add = (event: FormEvent) => {
    event.preventDefault();
    const value = readValue(text);
    if (value === undefined)
      setError("Start with { or [ only for complete JSON.");
    else onAdd(key.trim(), value);
  };
  const isTaken = taken.includes(key.trim());
  return (
    <form className="section" onSubmit={add}>
      <TextField
        label="Setting"
        mono
        placeholder="compaction"
        value={key}
        onChange={(event) => setKey(event.target.value)}
        error={isTaken && "The profile has this setting already."}
        hint="As in Pi’s settings.json."
      />
      <TextField
        label="Value"
        mono
        placeholder='{"enabled": false}'
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setError("");
        }}
        error={error}
        hint="Text, a number, true, false or JSON."
      />
      <div className="line">
        <Button
          size="sm"
          type="submit"
          disabled={
            !key.trim() || !text.trim() || isTaken || /[=\s]/.test(key.trim())
          }
        >
          Add
        </Button>
        <Button size="sm" kind="quiet" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Read a value as `rho profile edit --set` does. Undefined if it is broken JSON. */
function readValue(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    return /^[{["]/.test(trimmed) ? undefined : trimmed;
  }
}
