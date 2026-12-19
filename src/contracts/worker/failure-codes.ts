import type { FailureCode } from './types.ts';

export const FAILURE_CODES: readonly FailureCode[] = [
  'auth',
  'model',
  'network',
  'output',
  'checkout',
  'timeout',
  'rate-limit',
  'invalid',
  'internal',
] as const;
