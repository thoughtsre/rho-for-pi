import { UserError } from "./errors.ts";
import { readText, reason, UnreachableError } from "./http.ts";
import { isObject } from "./json.ts";
import { type PackageSource, parsePackage } from "./resources.ts";

const REGISTRY = "https://registry.npmjs.org";
const TIMEOUT = 10_000;

/**
 * Ask npm for the current version of a public package. Sends only its name, and
 * downloads nothing else.
 */
export async function latestVersion(name: string): Promise<PackageSource> {
  const url = `${REGISTRY}/-/package/${encodeURIComponent(name)}/dist-tags`;
  const instead = `To add it without asking npm, give an exact version, such as npm:${name}@1.2.3.`;
  let status: number;
  let text: string | undefined;
  try {
    const response = await fetch(url, {
      credentials: "omit",
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT),
    });
    status = response.status;
    if (response.ok) text = await readText(response);
    else await response.body?.cancel();
  } catch (error) {
    throw new UnreachableError(
      `Can't reach npm to find the current version of ${name}: ${reason(error, TIMEOUT)}. ${instead}`,
    );
  }
  // npm answers 401 for a missing package that has a scope.
  if ([401, 403, 404].includes(status)) {
    throw new UserError(`npm has no public package named ${name}.`);
  }
  if (status < 200 || status >= 300) {
    throw new UserError(
      `npm answered with status ${status} for ${name}. ${instead}`,
    );
  }
  const found = text === undefined ? undefined : parseLatest(name, text);
  if (!found) {
    throw new UserError(
      `npm didn't give a usable current version of ${name}. ${instead}`,
    );
  }
  return found;
}

/** Undefined if the answer has no exact version. */
function parseLatest(name: string, text: string): PackageSource | undefined {
  try {
    const tags: unknown = JSON.parse(text);
    if (!isObject(tags) || typeof tags.latest !== "string") return undefined;
    return parsePackage(`npm:${name}@${tags.latest}`);
  } catch {
    return undefined;
  }
}
