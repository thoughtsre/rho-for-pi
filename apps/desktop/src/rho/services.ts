import type { ProfileChanges } from "../../../../src/core/profile.ts";
import type { ListedKey, ListedProfile, ListedServer } from "./client.ts";

/** An API key, by its variable, or a remote MCP server. */
export interface ServiceRef {
  type: "key" | "server";
  name: string;
}

/** An API key for a service. Other keys are for models, or unknown to rho. */
export interface ServiceKey extends ListedKey {
  variable: string;
}

export function serviceKeys(
  keys: ListedKey[] | undefined,
): ServiceKey[] | undefined {
  return keys?.filter((key): key is ServiceKey => key.variable !== undefined);
}

/** What stops Pi from using a server. Undefined if nothing does. */
export function serverWarning({
  status,
  onHost,
}: ListedServer): string | undefined {
  if (onHost) return "Runs on this Mac";
  switch (status) {
    case "ready":
      return undefined;
    case "needs-login":
      return "Needs sign-in";
    case "needs-key":
      return "Needs a key";
    case "unknown":
      return "May not be ready";
  }
}

/** Why Pi can't use a service that a project lists. */
export interface ServiceProblem {
  is:
    | "unknown-key"
    | "no-key"
    | "unknown-server"
    | "host-server"
    | "needs-login"
    | "needs-key"
    | "unsure";
  text: string;
  /** rho refuses to launch the project. */
  stops: boolean;
}

/** Undefined if there is no problem, or if rho hasn't read the list yet. */
export function serviceProblem(
  { type, name }: ServiceRef,
  keys: ListedKey[] | undefined,
  servers: ListedServer[] | undefined,
): ServiceProblem | undefined {
  if (type === "key") {
    if (!keys) return undefined;
    const key = serviceKeys(keys)?.find(({ variable }) => variable === name);
    if (!key)
      return {
        is: "unknown-key",
        text: "rho has no key with this name.",
        stops: true,
      };
    if (key.stored) return undefined;
    return {
      is: "no-key",
      text: "sbx doesn’t have the key yet.",
      stops: false,
    };
  }
  if (!servers) return undefined;
  const server = servers.find((item) => item.name === name);
  if (!server)
    return {
      is: "unknown-server",
      text: "This MCP server isn’t set up on this Mac.",
      stops: true,
    };
  if (server.onHost)
    return {
      is: "host-server",
      text: "It runs on this Mac, outside the sandbox, so projects can’t use it.",
      stops: true,
    };
  switch (server.status) {
    case "ready":
      return undefined;
    case "needs-login":
      return {
        is: "needs-login",
        text: "Pi can’t use it until you sign in.",
        stops: false,
      };
    case "needs-key":
      return {
        is: "needs-key",
        text: "It needs a key that sbx doesn’t have. Remove the server in Services, and add it again with its key.",
        stops: false,
      };
    case "unknown":
      return {
        is: "unsure",
        text: "sbx doesn’t say whether it works.",
        stops: false,
      };
  }
}

/**
 * The names that a profile can list. rho refuses a list with any other.
 * Undefined until rho has read the ones of this type.
 */
export function usableNames(
  type: ServiceRef["type"],
  keys: ListedKey[] | undefined,
  servers: ListedServer[] | undefined,
): string[] | undefined {
  return type === "key"
    ? serviceKeys(keys)?.map(({ variable }) => variable)
    : servers?.filter(({ onHost }) => !onHost).map(({ name }) => name);
}

const FIELDS = { key: "keys", server: "mcpServers" } as const;

/** Whether a profile lists a service. */
export function listsService(
  profile: ListedProfile,
  { type, name }: ServiceRef,
): boolean {
  return profile[FIELDS[type]]?.includes(name) ?? false;
}

/**
 * Add a service to a profile's list, or take it out. This also takes out names
 * that no longer exist, because rho would refuse the list.
 */
export function changeService(
  profile: ListedProfile,
  { type, name }: ServiceRef,
  on: boolean,
  usable: string[],
): ProfileChanges {
  const others = (profile[FIELDS[type]] ?? []).filter(
    (item) => item !== name && usable.includes(item),
  );
  return { [FIELDS[type]]: on ? [...others, name] : others };
}
