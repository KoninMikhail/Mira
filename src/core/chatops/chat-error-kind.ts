import type { FailureCode } from '../../contracts/worker/index.ts';

/** Copy bucket for a terminal ChatOps failure. */
export type ChatErrorKind =
  | 'auth'
  | 'rate-limit'
  | 'model'
  | 'network'
  | 'timeout'
  | 'output'
  | 'generic';

/** Maps a worker failure code onto ChatOps error copy. */
export function chatErrorKind(code: FailureCode): ChatErrorKind {
  if (code === 'auth')
    return 'auth';
  if (code === 'rate-limit')
    return 'rate-limit';
  if (code === 'model')
    return 'model';
  if (code === 'timeout')
    return 'timeout';
  if (code === 'network' || code === 'checkout')
    return 'network';
  if (code === 'output')
    return 'output';
  return 'generic';
}
