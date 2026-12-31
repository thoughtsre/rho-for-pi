import { type ReactNode, useState } from "react";
import { oneLine } from "../../../../src/core/text.ts";
import {
  Button,
  Icon,
  type IconName,
  Menu,
  type MenuItem,
  Sheet,
  Table,
  Tag,
} from "../design/index.ts";
import type { ListedServer } from "../rho/client.ts";
import { useKeys, useMcpServers } from "../rho/context.tsx";
import {
  type ServiceKey,
  type ServiceRef,
  serverWarning,
  serviceKeys,
} from "../rho/services.ts";
import { RemoveService } from "./delete-dialogs.tsx";
import { useEnterService } from "./enter-service.tsx";
import { Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";

const COLUMNS = [
  { key: "access", title: "Access", width: "20%" },
  { key: "used", title: "Used by", width: "18%" },
  { key: "actions", width: "22%", end: true },
];

/** The remote MCP servers, and the API keys that aren't for models. */
export function Services() {
  const open = useOpen();
  const servers = useMcpServers();
  const allKeys = useKeys();
  const keys = serviceKeys(allKeys.data);
  const [removing, setRemoving] = useState<ServiceRef>();
  const addServer = () => open({ screen: "add-mcp" });
  const addKey = () => open({ screen: "add-service-key" });
  const isEmpty = servers.data?.length === 0 && keys?.length === 0;
  return (
    <Sheet
      title="Services"
      about="What Pi can use besides its models. A project gets only what its profile lists."
    >
      {isEmpty ? (
        <div className="offers">
          <Offer
            icon="services"
            title="MCP servers"
            text="Give Pi tools from a service such as Linear or Notion. You sign in once, and sbx keeps the login."
            action={<Button onClick={addServer}>Add a server</Button>}
          />
          <Offer
            icon="key"
            title="API keys"
            text="Let a skill or script call a service such as GitHub or Firecrawl. Pi never sees the key."
            action={<Button onClick={addKey}>Add a key</Button>}
          />
        </div>
      ) : (
        <>
          <section className="section is-tight">
            <div className="spread">
              <h2 className="t-head">MCP servers</h2>
              <Button size="sm" icon="plus" onClick={addServer}>
                Add a server
              </Button>
            </div>
            <Problem error={servers.error} />
            {servers.data ? (
              <Servers servers={servers.data} onRemove={setRemoving} />
            ) : (
              !servers.error && <p className="mid">Asking sbx…</p>
            )}
            <p className="t-cap table-note">
              These run on the web. sbx keeps your logins and connects Pi to
              them. Servers that run inside a sandbox are in your{" "}
              <button
                type="button"
                className="link is-inline"
                onClick={() => open({ screen: "library" })}
              >
                library
              </button>
              .
            </p>
          </section>
          <section className="section is-tight">
            <div className="spread">
              <h2 className="t-head">API keys</h2>
              <Button size="sm" icon="plus" onClick={addKey}>
                Add a key
              </Button>
            </div>
            <Problem error={allKeys.error} />
            {keys ? (
              <Keys keys={keys} onRemove={setRemoving} />
            ) : (
              !allKeys.error && <p className="mid">Asking sbx…</p>
            )}
            <p className="t-cap table-note">
              For skills, scripts and servers that call a service. sbx keeps
              each key, and adds it only to requests to its address. Keys for
              models are in{" "}
              <button
                type="button"
                className="link is-inline"
                onClick={() => open({ screen: "models" })}
              >
                Models
              </button>
              .
            </p>
          </section>
        </>
      )}
      {removing && (
        <RemoveService
          service={removing}
          onClose={() => setRemoving(undefined)}
        />
      )}
    </Sheet>
  );
}

function Offer({
  icon,
  title,
  text,
  action,
}: {
  icon: IconName;
  title: string;
  text: string;
  action: ReactNode;
}) {
  return (
    <section className="offer">
      <Icon name={icon} size={32} />
      <div className="lines">
        <h2 className="t-head">{title}</h2>
        <p className="mid">{text}</p>
      </div>
      {action}
    </section>
  );
}

function Servers({
  servers,
  onRemove,
}: {
  servers: ListedServer[];
  onRemove: (service: ServiceRef) => void;
}) {
  const open = useOpen();
  const enter = useEnterService();
  return (
    <Table
      label="MCP servers"
      snug
      minWidth={640}
      empty="None yet."
      columns={[{ key: "server", title: "Server", width: "40%" }, ...COLUMNS]}
      rows={servers.map((server) => {
        const { name, host, status, onHost, profiles } = server;
        const service = { type: "server", name } as const;
        const signIn = (again: boolean) =>
          enter({ is: "sign-in", name, again });
        const items: MenuItem[] = [
          ...(onHost
            ? []
            : [
                {
                  label: "Choose profiles…",
                  onSelect: () => open({ screen: "service-users", service }),
                },
              ]),
          ...(!onHost && status === "ready"
            ? [{ label: "Sign in again…", onSelect: () => signIn(true) }]
            : []),
          {
            label: "Remove server…",
            deletes: true,
            onSelect: () => onRemove(service),
          },
        ];
        return {
          id: name,
          server: <Named name={name} host={host} />,
          access: <Access warning={serverWarning(server)} fine="Ready" />,
          used: onHost ? "Projects can’t use it" : <UsedBy names={profiles} />,
          actions: (
            <>
              {!onHost && status === "needs-login" && (
                <Button
                  size="sm"
                  label={`Sign in to ${oneLine(name)}`}
                  onClick={() => signIn(false)}
                >
                  Sign in…
                </Button>
              )}
              <Menu label={`More for ${oneLine(name)}`} items={items} />
            </>
          ),
        };
      })}
    />
  );
}

function Keys({
  keys,
  onRemove,
}: {
  keys: ServiceKey[];
  onRemove: (service: ServiceRef) => void;
}) {
  const open = useOpen();
  const enter = useEnterService();
  return (
    <Table
      label="API keys"
      snug
      minWidth={640}
      empty="None yet."
      columns={[{ key: "key", title: "Key", width: "40%" }, ...COLUMNS]}
      rows={keys.map(({ variable, host, stored, profiles = [] }) => {
        const service = { type: "key", name: variable } as const;
        const enterKey = () =>
          enter({ is: "set-key", name: variable, replaces: stored });
        return {
          id: variable,
          key: <Named name={variable} host={host} mono />,
          access: (
            <Access
              warning={stored ? undefined : "No key yet"}
              fine="Key stored"
            />
          ),
          used: <UsedBy names={profiles} />,
          actions: (
            <>
              {!stored && (
                <Button
                  size="sm"
                  label={`Enter ${variable}`}
                  onClick={enterKey}
                >
                  Enter key…
                </Button>
              )}
              <Menu
                label={`More for ${variable}`}
                items={[
                  {
                    label: "Choose profiles…",
                    onSelect: () => open({ screen: "service-users", service }),
                  },
                  ...(stored
                    ? [{ label: "Replace key…", onSelect: enterKey }]
                    : []),
                  {
                    label: "Remove key…",
                    deletes: true,
                    onSelect: () => onRemove(service),
                  },
                ]}
              />
            </>
          ),
        };
      })}
    />
  );
}

function Named({
  name,
  host,
  mono,
}: {
  name: string;
  host: string | null;
  mono?: boolean;
}) {
  return (
    <>
      <div className={mono ? "mono reads" : "reads"}>{oneLine(name)}</div>
      {host && <div className="t-cap mono reads">{oneLine(host)}</div>}
    </>
  );
}

function Access({
  warning,
  fine,
}: {
  warning: string | undefined;
  fine: string;
}) {
  return warning ? <Tag tone="warn">{warning}</Tag> : fine;
}

function UsedBy({ names }: { names: string[] }) {
  if (names.length === 0) return "No profile";
  return (
    <span className="line">
      {names.map((name) => (
        <Tag key={name}>{name}</Tag>
      ))}
    </span>
  );
}
