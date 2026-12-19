import type { ReviewResult } from '../../contracts/worker/index.ts';
import { PRESENCE_ACK_NOTE } from './constants.ts';
import { presenceKindNote } from './presence-kind-note.ts';
import type { PresenceAckKind } from './types.ts';

export function presenceAckResult(summary: string, kind: PresenceAckKind): ReviewResult {
  return {
    verdict: 'ok',
    summary,
    findings: [],
    degradations: [PRESENCE_ACK_NOTE, presenceKindNote(kind)],
  };
}
