import { errorCode, UserError } from "./errors.ts";

const MAX_BYTES = 5_000_000;

/** The server gave no answer at all. */
export class UnreachableError extends UserError {
  constructor(message: string) {
    super(message, "unreachable");
  }
}

/** Resolves to undefined if the response is too long. */
export async function readText(
  response: Response,
): Promise<string | undefined> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > MAX_BYTES) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Why `fetch` failed, given its timeout in milliseconds. */
export function reason(error: unknown, timeout: number): string {
  const { name, message, cause } = error as Error;
  if (name === "TimeoutError") return `no answer in ${timeout / 1000} seconds`;
  if (!(cause instanceof Error)) return message;
  return errorCode(cause) ?? cause.message;
}
