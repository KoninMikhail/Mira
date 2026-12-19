import type { FailureCode } from '../../contracts/worker/index.ts';
import type { UnavailableKind } from '../unavailable-review.ts';

function isNetworkOutage(code: FailureCode): boolean {
  return code === 'network' || code === 'timeout' || code === 'rate-limit' || code === 'checkout';
}

export function unavailableKindFor(code: FailureCode): UnavailableKind {
  if (code === 'auth')
    return 'auth';
  if (code === 'model')
    return 'model';
  if (isNetworkOutage(code))
    return 'network';
  return 'output';
}
