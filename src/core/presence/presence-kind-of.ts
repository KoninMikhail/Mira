import type { ReviewResult } from '../../contracts/worker/index.ts';
import { PRESENCE_KIND_PREFIX } from './constants.ts';
import type { PresenceAckKind } from './types.ts';

export function presenceKindOf(result: ReviewResult): PresenceAckKind | undefined {
  const note = result.degradations?.find((item) => item.startsWith(PRESENCE_KIND_PREFIX));

  if (note === undefined)
    return undefined;

  const kind = note.slice(PRESENCE_KIND_PREFIX.length);
  const knownKind =
    kind === 'wait'
    || kind === 'green'
    || kind === 'red'
    || kind === 'none'
    || kind === 'timeout'
    || kind === 'rereview';

  if (knownKind)
    return kind;

  return undefined;
}
