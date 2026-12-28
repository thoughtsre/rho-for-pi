/**
 * A problem the user can fix. The CLI prints its message without a stack trace.
 * The desktop app tells problems apart by their code, so don't change a code.
 */
export class UserError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}
