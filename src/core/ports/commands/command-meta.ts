import type { TriggerKind } from '../../../contracts/worker/index.ts';
import type { ReviewKey } from '../state/index.ts';

export interface CommandMeta {
  /** Review only: recorded in StateStore after publication. */
  reviewKey?: ReviewKey;
  /** Review only: freshSummary = isExplicitReview(trigger). */
  trigger?: TriggerKind;
  /** Describe/reply. */
  noteId?: number;
  /** Describe/reply: where the confirmation / reply is posted. */
  discussionId?: string;
  /** ChatOps status note that core edits in place. */
  ackNoteId?: number;
}
