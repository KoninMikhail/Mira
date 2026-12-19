/**
 * Message of an Error, otherwise `String(value)`.
 * A fixed fallback such as "unknown error" is a different function.
 */
export function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error);
}
