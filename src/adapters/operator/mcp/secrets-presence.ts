/**
 * Secret names mapped to presence only. Values are `set` or `missing`.
 * The MCP tool drops anything else so a secret value cannot be returned.
 */
export type SecretsPresence = () =>
  | Record<string, 'set' | 'missing'>
  | Promise<Record<string, 'set' | 'missing'>>;
