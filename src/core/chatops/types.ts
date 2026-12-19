/** Discriminated union of supported ChatOps commands. */
export type ChatOpsCommand =
  | { kind: 'review'; full: boolean }
  | { kind: 'ignore'; fingerprint: string }
  | { kind: 'rewrite-description' };
