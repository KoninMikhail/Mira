/** Non-Error values stay the fixed string. Shared `errorMessage` stringifies them. */
export function unknownErrorMessage(error: unknown): string {
  if (error instanceof Error)
    return error.message;
  return 'unknown error';
}
