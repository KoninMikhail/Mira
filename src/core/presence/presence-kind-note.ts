import { PRESENCE_KIND_PREFIX } from './constants.ts';
import type { PresenceAckKind } from './types.ts';

export function presenceKindNote(kind: PresenceAckKind): string {
  return `${PRESENCE_KIND_PREFIX}${kind}`;
}
