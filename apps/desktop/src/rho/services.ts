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
