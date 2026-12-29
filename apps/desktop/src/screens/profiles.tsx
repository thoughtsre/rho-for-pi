import { useState } from "react";
import {
  Button,
  EmptyState,
  Menu,
  Notice,
  Sheet,
  Table,
} from "../design/index.ts";
import type { ListedProfile } from "../rho/client.ts";
import { useLoaded, useProjects, useRho } from "../rho/context.tsx";
import { byType, count } from "../rho/text.ts";
import { RemoveProfile } from "./delete-dialogs.tsx";
import { Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";

export function Profiles() {
  const rho = useRho();
  const open = useOpen();
  const { data: profiles, error } = useLoaded("profiles", rho.profiles);
  const { data: projects } = useProjects();
  const [removing, setRemoving] = useState<string>();
  const create = () => open({ screen: "profile" });
  const appliedTo = (name: string) => {
    const number =
      projects?.filter(({ profile }) => profile === name).length ?? 0;
    return number > 0 ? count(number, "project") : "None";
  };
  return (
    <Sheet
      title="Profiles"
      about="Sets of resources and settings that a project can start from."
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
        <EmptyState title="No profiles yet">
          Pick resources from your library for one kind of work, such as coding
          or research.
        </EmptyState>
      )}
      {profiles && profiles.length > 0 && (
        <>
          <Table
            label="Profiles"
            minWidth={640}
            columns={[
              { key: "name", title: "Name", width: "20%" },
              { key: "resources", title: "Resources", width: "28%" },
              { key: "settings", title: "Settings", width: "18%" },
              { key: "applied", title: "Last applied to", width: "18%" },
              { key: "actions", width: "16%", end: true },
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
                resources: contents(profile),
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
