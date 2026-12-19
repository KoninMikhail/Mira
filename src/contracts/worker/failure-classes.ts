import type { FailureClass } from './types.ts';

export const FAILURE_CLASSES: readonly FailureClass[] = [
  'transient',
  'permanent',
  'deadline',
  'stale-input',
  'invalid-command',
] as const;
