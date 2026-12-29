import { useState } from "react";
import {
  Button,
  EmptyState,
  Menu,
  Notice,
  Sheet,
  Table,
} from "../design/index.ts";
import type { ListedProfile, ListedProvider } from "../rho/client.ts";
import { useModels, useProfiles, useProjects } from "../rho/context.tsx";
import {
  byType,
  count,
  firstModel,
  modelLabel,
  needsList,
} from "../rho/text.ts";
import { RemoveProfile } from "./delete-dialogs.tsx";
import { Problem, WhyListed } from "./parts.tsx";
import { useOpen } from "./route.tsx";

export function Profiles() {
  const open = useOpen();
  const { data: profiles, error } = useProfiles();
  const { data: servers } = useModels();
  const { data: projects } = useProjects();
  const [removing, setRemoving] = useState<string>();
  const mustList = needsList(servers);
  const create = () =>
    open({ screen: "profile", ...(mustList && { choose: true }) });
  const appliedTo = (name: string) => {
    const number =
      projects?.filter(({ profile }) => profile === name).length ?? 0;
    return number > 0 ? count(number, "project") : "None";
  };
  return (
    <Sheet
      title="Profiles"
      about="Sets of resources, models and settings that a project can start from."
      actions={
        <>
          <Button kind="quiet" onClick={() => open({ screen: "ask" })}>
            Ask Pi
          </Button>
          <Button kind="main" onClick={create}>
            New profile
          </Button>
        </>
      }
    >
      <Problem error={error} />
      {profiles?.length === 0 && (
        <>
          <EmptyState title="No profiles yet">
            A profile has the models, settings and resources for one kind of
            work, such as coding or research. It can also have no resources, for
            plain Pi.
          </EmptyState>
          {mustList && (
            <Notice icon="lock" title="You need one to use your models">
              <WhyListed />
            </Notice>
          )}
        </>
      )}
      {profiles && profiles.length > 0 && (
        <>
          <Table
            label="Profiles"
            minWidth={720}
            columns={[
              { key: "name", title: "Name", width: "13%" },
              { key: "resources", title: "Resources", width: "25%" },
              { key: "models", title: "Models", width: "22%" },
              { key: "settings", title: "Settings", width: "14%" },
              { key: "applied", title: "Last applied to", width: "13%" },
              { key: "actions", width: "13%", end: true },
            ]}
            rows={profiles.map((profile) => {
              const { name } = profile;
              const edit = () => open({ screen: "profile", name });
              return {
                id: name,
                name: (
                  <button type="button" className="link" onClick={edit}>
                    {name}
                  </button>
                ),
                resources: contents(profile) || "None",
                models: (
                  <ModelsCell models={profile.models} servers={servers} />
                ),
                settings: settingNames(profile.settings),
                applied: appliedTo(name),
                actions: (
                  <>
                    <Button size="sm" label={`Edit ${name}`} onClick={edit}>
                      Edit
                    </Button>
                    <Menu
                      label={`More for ${name}`}
                      items={[
                        {
                          label: "Remove profile…",
                          deletes: true,
                          onSelect: () => setRemoving(name),
                        },
                      ]}
                    />
                  </>
                ),
              };
            })}
          />
          <Notice>
            Changing a profile doesn’t change projects that already use it. To
            bring one up to date, open it and choose Apply a profile.
          </Notice>
        </>
      )}
      {removing && (
        <RemoveProfile name={removing} onClose={() => setRemoving(undefined)} />
      )}
    </Sheet>
  );
}

/** Such as `3, starting with gpt-6.3-astra`. */
function ModelsCell({
  models,
  servers,
}: {
  models: string[] | undefined;
  servers: ListedProvider[] | undefined;
}) {
  if (!models) return "Any without an API key";
  const start = firstModel(models, servers);
  if (!start) return `${models.length}, none still in Models`;
  const name = <span className="mono">{modelLabel(start, servers)}</span>;
  if (models.length === 1) return name;
  return (
    <>
      {models.length}, starting with {name}
    </>
  );
}

/** Such as `3 skills, 2 agents, 1 package`. */
function contents({ resources, packages }: ListedProfile): string {
  // A library resource is its use-case, then its type's folder, then its name.
  const names = resources.map(({ resource }) =>
    resource.split("/").slice(1).join("/"),
  );
  const parts = byType(names).map(({ title, names }) =>
    count(names.length, title.toLowerCase().replace(/s$/, "")),
  );
  if (packages.length > 0) parts.push(count(packages.length, "package"));
  return parts.join(", ");
}

const SETTINGS: Record<string, string> = {
  defaultThinkingLevel: "Thinking",
  hideThinkingBlock: "Hidden thinking",
};

function settingNames(settings: ListedProfile["settings"]): string {
  const names = Object.keys(settings).map((name) => SETTINGS[name] ?? name);
  return names.join(", ") || "None";
}
