import type { TriggerKind } from '../../contracts/worker/index.ts';
import type { JobKey } from './job-key.ts';

/** A normalized unit of work on the queue: a {@link JobKey} plus its origin. */
export interface ReviewJob extends JobKey {
  /** Explicit request for a full pass. */
  full?: boolean;
  /** What triggered this job. */
  trigger: TriggerKind;
  /** ISO-8601 timestamp of when the job was enqueued. */
  enqueuedAt: string;
  /** Original head of a deferred auto-review, retained across conflict-resolution pushes. */
  conflictSha?: string;
  /** ChatOps `@mira review`: the status note to edit when the review finishes. */
  ackNoteId?: number;
  /** ChatOps `@mira review`: discussion that holds {@link ackNoteId}. */
  discussionId?: string;
}
