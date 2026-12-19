import type { CiContext, CiFailure, CiReviewStatus } from '../../../contracts/worker/index.ts';
import type { PresenceKind } from '../types.ts';

export function ciContextForKind(
  kind: PresenceKind,
  failures: readonly CiFailure[],
): CiContext | undefined {
  if (kind === 'wait')
    return undefined;

  const status: CiReviewStatus = kind;
  return {
    status,
    failures: status === 'red'
      ? [...failures]
      : [],
  };
}
