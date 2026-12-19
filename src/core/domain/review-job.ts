import type { TriggerKind } from '../../contracts/worker/index.ts';
import type { JobKey } from './job-key.ts';

/** A normalized unit of work on the queue: a {@link JobKey} plus its origin. */
export interface ReviewJob extends JobKey {
  /** What triggered this job. */
  trigger: TriggerKind;
  /** ISO-8601 timestamp of when the job was enqueued. */
  enqueuedAt: string;
}
