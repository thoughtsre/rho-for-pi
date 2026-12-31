import { useState } from "react";
import { oneLine } from "../../../../src/core/text.ts";
import { Button, Checkbox, Notice, Sheet } from "../design/index.ts";
import {
  useKeys,
  useMcpServers,
  useProfiles,
  useProjects,
  useRho,
  useTask,
} from "../rho/context.tsx";
import {
  changeService,
  listsService,
  type ServiceRef,
  serviceKeys,
  usableNames,
} from "../rho/services.ts";
import { count } from "../rho/text.ts";
import { Problem } from "./parts.tsx";
import { type Route, useOpen } from "./route.tsx";

/** Which profiles list an API key or a remote MCP server. */
export function ServiceUsers({
  service,
  signedIn = false,
}: {
  service: ServiceRef;
  /** The user has just signed in to it. */
  signedIn?: boolean | undefined;
}) {
  const rho = useRho();
  const open = useOpen();
  const task = useTask();
  const { data: profiles, error } = useProfiles();
  const { data: projects } = useProjects();
  const { data: keys, error: keysError } = useKeys();
  const { data: servers, error: serversError } = useMcpServers();
  /** What the user ticked or cleared. The others are as they were saved. */
  const [picked, setPicked] = useState<ReadonlyMap<string, boolean>>(new Map());
  const isKey = service.type === "key";
  const name = oneLine(service.name);
  const usable = usableNames(service.type, keys, servers);
  const isGone = usable && !usable.includes(service.name);
  const hasKey = serviceKeys(keys)?.some(
    ({ variable, stored }) => variable === service.name && stored,
  );
  const changed = (profiles ?? []).filter((profile) => {
    const on = picked.get(profile.name);
    return on !== undefined && on !== listsService(profile, service);
  });
  const isUsed = profiles?.some((profile) => listsService(profile, service));
  const isFirst = profiles?.length === 0;
  const leave = () => open({ screen: "services" });
  const save = async () => {
    const saved = await task.run(async () => {
      if (!usable) return;
      for (const profile of changed) {
        const on = picked.get(profile.name) ?? false;
        await rho.saveProfile(
          "edit",
          profile.name,
          changeService(profile, service, on, usable),
        );
      }
    });
    if (saved) leave();
  };
  const here: Route = { screen: "service-users", service };
  const create = () =>
    open({ screen: "profile", choose: "services", back: here });

  const lead = isKey
    ? hasKey && "sbx has the key."
    : signedIn
      ? "You’re signed in."
      : "sbx has this server.";
  const who = isUsed
    ? "Only projects whose profile lists it can use it."
    : "No project can use it until its profile lists it.";
  return (
    <Sheet
      title={`Who can use ${name}?`}
      parent={{ label: "Services", open: leave }}
      about={!isGone && [lead, who].filter(Boolean).join(" ")}
    >
      <section className="stack-5 narrow">
        <Problem
          error={task.error ?? error ?? (isKey ? keysError : serversError)}
        />
        {isGone && (
          <Notice tone="warn">
            {isKey
              ? `rho has no key ${name} any more.`
              : `sbx has no server ${name} that projects can use.`}
          </Notice>
        )}
        <div className="stack-2">
          <h2 className="t-head" id="profiles">
            Profiles
          </h2>
          {isFirst && (
            <p className="mid">
              You have none yet. Create one that lists {name}. It doesn’t need
              any resources.
            </p>
          )}
          {/* A fieldset brings its own border and layout. */}
          {/* biome-ignore lint/a11y/useSemanticElements: see above */}
          <div role="group" aria-labelledby="profiles">
            {profiles?.map((profile) => {
              const uses =
                projects?.filter((project) => project.profile === profile.name)
                  .length ?? 0;
              return (
                <Checkbox
                  key={profile.name}
                  className="is-row"
                  disabled={!usable || isGone || task.running}
                  checked={
                    picked.get(profile.name) ?? listsService(profile, service)
                  }
                  onChange={(event) => {
                    const on = event.target.checked;
                    setPicked((before) =>
                      new Map(before).set(profile.name, on),
                    );
                  }}
                  note={
                    uses > 0
                      ? `Last applied to ${count(uses, "project")}`
                      : "No project uses it yet"
                  }
                >
                  <span className="step-title">{profile.name}</span>
                </Checkbox>
              );
            })}
          </div>
          {!isFirst && (
            <div>
              <Button size="sm" icon="plus" onClick={create}>
                New profile
              </Button>
            </div>
          )}
        </div>
        {!isGone && (
          <Notice
            tone="warn"
            title={
              signedIn
                ? `Pi can act as you in ${name}`
                : `Anything in the sandbox can use ${isKey ? "this key" : name}`
            }
          >
            {isKey
              ? "That includes Pi, extensions and packages. They can do whatever the key allows, and spend money if the service charges."
              : signedIn
                ? "It can do whatever your login allows, such as create, change and delete. So can anything else in the sandbox."
                : "That includes Pi, extensions and packages. They can do whatever your login or key allows, such as create, change and delete."}
          </Notice>
        )}
        {!isFirst && !isGone && (
          <Notice>
            {`Projects keep their own copies. After you save, apply the profile again to each project that should use ${name}.`}
          </Notice>
        )}
        <div className="line">
          {isFirst ? (
            <Button kind="main" onClick={create}>
              Create a profile
            </Button>
          ) : (
            <Button
              kind="main"
              disabled={changed.length === 0 || !usable || task.running}
              onClick={save}
            >
              {task.running ? "Saving…" : "Save"}
            </Button>
          )}
          <Button kind="quiet" onClick={leave}>
            {isUsed ? "Close" : "Later"}
          </Button>
        </div>
      </section>
    </Sheet>
  );
}
