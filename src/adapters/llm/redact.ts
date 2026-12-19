/** Replaces known secret values before text is logged or thrown. */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  let redacted = text;
  for (const secret of secrets) {
    if (secret.length === 0)
      continue;
    redacted = redacted.replaceAll(secret, '***');
  }
  return redacted;
}
