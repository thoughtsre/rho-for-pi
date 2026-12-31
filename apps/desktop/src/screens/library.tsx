import { useEffect, useState } from "react";
import {
  Button,
  Card,
  CardGrid,
  EmptyState,
  Menu,
  SearchField,
  Sheet,
  Table,
  Tag,
} from "../design/index.ts";
import type { ListedResource } from "../rho/client.ts";
import { useLoaded, useRho } from "../rho/context.tsx";
import {
  count,
  packageParts,
  resourceName,
  typeCounts,
  typeName,
} from "../rho/text.ts";
import { RemoveResource } from "./delete-dialogs.tsx";
import { Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";

const NO_MATCH = "Nothing matches. Try a shorter name.";

/** A card for each use-case, or the page of one of them. */
export function Library({ useCase }: { useCase?: string | undefined }) {
  return useCase === undefined ? <Cards /> : <UseCase name={useCase} />;
}

function Cards() {
  const rho = useRho();
  const open = useOpen();
  const { data: resources, error } = useLoaded("resources", rho.resources);
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const found = resources?.filter((item) => matches(item, query)) ?? [];
  const groups = useCases(found);

  return (
    <Sheet
      title="Library"
      about="Everything a profile can pick. Projects keep their own copies."
      gap={24}
      actions={
        <Actions label="Find a resource" query={query} onQuery={setQuery} />
      }
    >
      <Problem error={error} />
      {resources?.length === 0 && (
        <EmptyState title="Your library is empty">
          Add the skills, prompts and extensions that you use with Pi. Profiles
          pick from them.
        </EmptyState>
      )}
      {!searching && groups.length > 0 && (
        <CardGrid label="Use-cases">
          {groups.map(({ useCase, items }) => (
            <Card
              key={useCase}
              title={useCase}
              counts={typeCounts(items)}
              onClick={() => open({ screen: "library", useCase })}
            />
          ))}
        </CardGrid>
      )}
      {searching && resources && resources.length > 0 && (
        <p className="mid" role="status">
          {found.length === 0
            ? NO_MATCH
            : `${count(found.length, "resource")} in ${count(groups.length, "use-case")}`}
        </p>
      )}
      {searching &&
        groups.map(({ useCase, items }) => (
          <section key={useCase} className="section">
            <h2 className="t-head">{useCase}</h2>
            <ResourceTable label={useCase} items={items} />
          </section>
        ))}
    </Sheet>
  );
}

function UseCase({ name }: { name: string }) {
  const rho = useRho();
  const open = useOpen();
  const { data: resources, error } = useLoaded("resources", rho.resources);
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const items = resources?.filter(({ useCase }) => useCase === name);
  const found = items?.filter((item) => matchesInside(item, query)) ?? [];

  // Such as after removing the last resource in it.
  const isGone = items?.length === 0;
  useEffect(() => {
    if (isGone) open({ screen: "library" });
  }, [isGone, open]);

  return (
    <Sheet
      title={name}
      parent={{ label: "Library", open: () => open({ screen: "library" }) }}
      about={items && count(items.length, "resource")}
      gap={24}
      actions={
        <Actions
          label={`Find in ${name}`}
          query={query}
          onQuery={setQuery}
          useCase={name}
        />
      }
    >
      <Problem error={error} />
      {searching && items && (
        <p className="mid" role="status">
          {found.length === 0 ? NO_MATCH : count(found.length, "resource")}
        </p>
      )}
      {found.length > 0 && <ResourceTable label={name} items={found} scrolls />}
    </Sheet>
  );
}

/** What both pages have at the top. */
function Actions({
  label,
  query,
  onQuery,
  useCase,
}: {
  label: string;
  query: string;
  onQuery: (query: string) => void;
  useCase?: string;
}) {
  const open = useOpen();
  return (
    <>
      <div className="find">
        <SearchField
          label={label}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
      </div>
      <Button kind="quiet" onClick={() => open({ screen: "ask" })}>
        Ask Pi
      </Button>
      <Button
        kind="main"
        onClick={() => open({ screen: "add-resource", useCase })}
      >
        Add to library
      </Button>
    </>
  );
}

function ResourceTable({
  label,
  items,
  scrolls = false,
}: {
  label: string;
  items: ListedResource[];
  scrolls?: boolean;
}) {
  const rho = useRho();
  const [removing, setRemoving] = useState<string>();
  return (
    <>
      <Table
        label={label}
        snug
        scrolls={scrolls}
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
          type: typeName(item.type),
          goes: "scope" in item && item.scope === "repo" ? "Folder" : "Sandbox",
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
      {removing && (
        <RemoveResource id={removing} onClose={() => setRemoving(undefined)} />
      )}
    </>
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

/** Whether a search in the whole library finds it. */
export function matches(item: ListedResource, query: string): boolean {
  return has(`${item.useCase} ${item.name} ${item.type}`, query);
}

/** The same inside its use-case, whose name would match everything there. */
function matchesInside(item: ListedResource, query: string): boolean {
  return has(`${item.name} ${item.type}`, query);
}

function has(text: string, query: string): boolean {
  return text.toLowerCase().includes(query.trim().toLowerCase());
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
