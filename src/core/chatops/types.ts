/** Discriminated union of supported ChatOps commands. */
export type ChatOpsCommand =
  | { kind: 'review'; full: boolean }
  | { kind: 'ignore'; fingerprint: string }
  | { kind: 'unignore'; fingerprint: string }
  | { kind: 'rewrite-description' }
  | { kind: 'status' }
  | { kind: 'help' };
