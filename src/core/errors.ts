/** A problem the user can fix. The CLI prints its message without a stack trace. */
export class UserError extends Error {}

export function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}
