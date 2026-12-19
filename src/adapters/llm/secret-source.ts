/**
 * Per-call secret sources. `read()` hits the env or the file every time so a
 * rotation is visible without restarting the process.
 */
export interface SecretSource {
  read(): string;
}
