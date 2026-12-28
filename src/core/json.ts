import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { errorCode, UserError } from "./errors.ts";

export type JsonObject = Record<string, unknown>;

export function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Resolves to undefined if there is no such file. */
export async function readJson(file: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes(errorCode(error) ?? "")) {
      return undefined;
    }
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new UserError(`${file}: ${(error as Error).message}`);
  }
}

/**
 * Replaces the file in one step, so an interruption can't leave half of it.
 * `mode` sets the new file's permissions.
 */
export async function writeJson(
  file: string,
  data: unknown,
  mode = 0o666,
): Promise<void> {
  await replaceFile(file, `${JSON.stringify(data, null, 2)}\n`, mode);
}

/** Replaces the file in one step, or creates it. */
export async function replaceFile(
  file: string,
  data: string | Buffer,
  mode: number,
): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  await writeFile(temporary, data, { mode });
  await rename(temporary, file);
}
