import { createHash } from "node:crypto";
import { basename } from "node:path";

/** A readable ID for the project in `folder`, such as `my-app-7f3c2a`. */
export function projectId(folder: string): string {
  const slug = basename(folder)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 30)
    .replace(/^-+|-+$/g, "");
  const hash = shortHash(folder, 6);
  return slug ? `${slug}-${hash}` : hash;
}

/** Each workspace of a project has its own sandbox. */
export function sandboxName(projectId: string, workspace: string): string {
  return `rho-${projectId}-${shortHash(workspace, 10)}`;
}

function shortHash(text: string, length: number): string {
  return createHash("sha256").update(text).digest("hex").slice(0, length);
}
