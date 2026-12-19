import type { ReviewResult } from '../../contracts/worker/index.ts';
import { PRESENCE_ACK_NOTE } from './constants.ts';

export function isPresenceAck(result: ReviewResult): boolean {
  return result.degradations?.includes(PRESENCE_ACK_NOTE) === true;
}
