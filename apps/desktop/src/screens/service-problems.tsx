import { oneLine } from "../../../../src/core/text.ts";
import { Button, Notice } from "../design/index.ts";
import type { ListedKey, ListedServer, RhoError } from "../rho/client.ts";
import { useKeys, useMcpServers } from "../rho/context.tsx";
import {
  type ServiceProblem,
  type ServiceRef,
  serviceProblem,
} from "../rho/services.ts";
import { useEnterService } from "./enter-service.tsx";
import { type Route, useOpen } from "./route.tsx";

interface Listed {
  keys?: string[] | undefined;
  mcpServers?: string[] | undefined;
}

/** A service that a project lists, and what is wrong with it. */
interface Found {
  service: ServiceRef;
  problem: ServiceProblem;
}

const refsOf = ({ keys = [], mcpServers = [] }: Listed): ServiceRef[] => [
  ...mcpServers.map((name) => ({ type: "server", name }) as const),
  ...keys.map((name) => ({ type: "key", name }) as const),
];

function problemsOf(
  listed: Listed,
  keys: ListedKey[] | undefined,
  servers: ListedServer[] | undefined,
): Found[] {
  return refsOf(listed).flatMap((service) => {
    const problem = serviceProblem(service, keys, servers);
    return problem ? { service, problem } : [];
  });
}

/** What stops a launch, all at once. rho itself names only the first one. */
export function useMissingServices(listed: Listed | undefined): {
  /** Undefined until rho has read everything. */
  missing: Found[] | undefined;
  error: RhoError | undefined;
} {
  const keys = useKeys();
  const servers = useMcpServers();
  const isLoaded = listed && keys.data && servers.data;
  return {
    missing: isLoaded
      ? problemsOf(listed, keys.data, servers.data).filter(
          ({ problem }) => problem.stops,
        )
      : undefined,
    error: keys.error ?? servers.error,
  };
}

/** The button that fixes a problem, if rho can fix it. */
export function FixService({
  service: { type, name },
  problem,
  back,
}: Found & { back: Route }) {
  const open = useOpen();
  const enter = useEnterService();
  const fixes: Record<ServiceProblem["is"], [string, () => void] | undefined> =
    {
      "unknown-key": [
        "Add key…",
        () => open({ screen: "add-service-key", name, back }),
      ],
      "no-key": ["Enter key…", () => enter({ is: "set-key", name }, back)],
      "unknown-server": [
        "Add server…",
        () => open({ screen: "add-mcp", name, back }),
      ],
      "needs-login": ["Sign in…", () => enter({ is: "sign-in", name }, back)],
      "host-server": ["Open Services", () => open({ screen: "services" })],
      "needs-key": undefined,
      unsure: undefined,
    };
  const fix = fixes[problem.is];
  if (!fix) return null;
  const [text, run] = fix;
  return (
    <Button
      size="sm"
      label={`${text} for ${type} ${oneLine(name)}`}
      onClick={run}
    >
      {text}
    </Button>
  );
}

/** Such as `linear, GITHUB_TOKEN`. */
export function ServiceNames(listed: Listed) {
  return refsOf(listed).map(({ type, name }, index) => (
    <span key={`${type} ${name}`}>
      {index > 0 && ", "}
      <span className={type === "key" ? "mono" : undefined}>
        {oneLine(name)}
      </span>
    </span>
  ));
}

/** What stops Pi from using a project's keys and servers. For a narrow column. */
export function ServiceWarnings({
  keys,
  mcpServers,
  back,
}: Listed & { back: Route }) {
  const { data: allKeys } = useKeys();
  const { data: servers } = useMcpServers();
  return problemsOf({ keys, mcpServers }, allKeys, servers).map((found) => (
    <Notice
      key={`${found.service.type} ${found.service.name}`}
      tone="warn"
      title={oneLine(found.service.name)}
    >
      <div className="stack-2">
        <p>{found.problem.text}</p>
        <div>
          <FixService {...found} back={back} />
        </div>
      </div>
    </Notice>
  ));
}
