import { useState } from "react";
import {
  Button,
  EmptyState,
  Menu,
  Notice,
  SearchField,
  Sheet,
  Table,
  Tag,
} from "../design/index.ts";
import type { ListedResource } from "../rho/client.ts";
import { useLoaded, useRho } from "../rho/context.tsx";
import { useDrops } from "../rho/drops.ts";
import { capital, packageParts, resourceName } from "../rho/text.ts";
import { AddFolder } from "./add-resource.tsx";
import { RemoveResource } from "./delete-dialogs.tsx";
import { Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";

export function Library() {
  const rho = useRho();
  const open = useOpen();
  const { data: resources, error } = useLoaded("resources", rho.resources);
  const [query, setQuery] = useState("");
  const [removing, setRemoving] = useState<string>();
  const [dropped, setDropped] = useState<string[]>();
  const over = useDrops(setDropped);
  const shown = resources?.filter((item) => matches(item, query));

  return (
    <div className={over ? "drop-target is-dropping" : "drop-target"}>
      <Sheet
        title="Library"
        about="Everything a profile can pick. Projects keep their own copies."
        gap={24}
        actions={
          <>
            <div className="find">
              <SearchField
                label="Find a resource"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <Button kind="quiet" onClick={() => open({ screen: "ask" })}>
              Ask Pi
            </Button>
            <Button
              kind="main"
              onClick={() => open({ screen: "add-resource" })}
            >
              Add to library
            </Button>
          </>
        }
      >
        <Problem error={error} />
        {resources?.length === 0 && (
          <EmptyState title="Your library is empty">
            Add the skills, prompts and extensions that you use with Pi.
            Profiles pick from them.
          </EmptyState>
        )}
        {resources && resources.length > 0 && shown?.length === 0 && (
          <p className="mid">
            Nothing in the library matches. Try a shorter name.
          </p>
        )}
        {useCases(shown ?? []).map(({ useCase, items }) => (
          <section key={useCase} className="section">
            <h2 className="t-head">{useCase}</h2>
            <Table
              label={useCase}
              snug
              minWidth={620}
              columns={[
                { key: "name", title: "Name", width: "32%" },
                { key: "type", title: "Type", width: "20%" },
                { key: "goes", title: "Goes to", width: "18%" },
                { key: "used", title: "Used by", width: "22%" },
                { key: "more", width: "8%", end: true },
              ]}
              rows={items.map((item) => ({
                id: item.id,
                name: <ResourceName item={item} />,
                type: capital(item.type),
                goes:
                  "scope" in item && item.scope === "repo"
                    ? "Folder"
                    : "Sandbox",
                used:
                  item.profiles.length > 0 ? (
                    <span className="line">
                      {item.profiles.map((profile) => (
                        <Tag key={profile}>{profile}</Tag>
                      ))}
                    </span>
                  ) : (
                    "No profile"
                  ),
                more: (
                  <Menu
                    label={`More for ${resourceName(item.name)}`}
                    items={[
                      ...("path" in item
                        ? [
                            {
                              label: "Show in Finder",
                              onSelect: () =>
                                void rho.host
                                  .showInFinder(item.path)
                                  .catch(console.error),
                            },
                          ]
                        : []),
                      {
                        label: "Remove…",
                        deletes: true,
                        onSelect: () => setRemoving(item.id),
                      },
                    ]}
                  />
                ),
              }))}
            />
          </section>
        ))}
        <div className="bottom drop-notice">
          <Notice icon="import">
            Drop a skill, an extension or a whole use-case folder here to add
            it.
          </Notice>
        </div>
      </Sheet>
      {removing && (
        <RemoveResource id={removing} onClose={() => setRemoving(undefined)} />
      )}
      {dropped && (
        <AddFolder paths={dropped} onClose={() => setDropped(undefined)} />
      )}
    </div>
  );
}

export function ResourceName({ item }: { item: ListedResource }) {
  if (!("source" in item)) return resourceName(item.id);
  const { name, version } = packageParts(item.source);
  return (
    <>
      {name} <span className="mono dim">{version}</span>
    </>
  );
}

export function matches(item: ListedResource, query: string): boolean {
  const text = `${item.useCase} ${item.name} ${item.type}`.toLowerCase();
  return text.includes(query.trim().toLowerCase());
}

/** Group resources by use-case, in the library's order. */
export function useCases(
  resources: ListedResource[],
): { useCase: string; items: ListedResource[] }[] {
  return [...new Set(resources.map(({ useCase }) => useCase))].map(
    (useCase) => ({
      useCase,
      items: resources.filter((item) => item.useCase === useCase),
    }),
  );
}
