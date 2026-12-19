import type { ReviewJob } from '../../domain/index.ts';

/**
 * Job buffer between triggers (webhook, ChatOps) and the worker. Implementations
 * dedup by {@link JobKey} so the same `(project, mr, sha)` is not processed
 * twice while pending (docs/04-architecture/review-pipeline.md §2.2). The
 * adapter is RabbitMQ — `core` only knows this interface.
 */
export interface Queue {
  /**
   * Add a job to the queue. Returns `false` if an identical job (same
   * {@link JobKey}) is already pending and was therefore deduplicated.
   */
  enqueue(job: ReviewJob): Promise<boolean>;
  /** Remove and return the next pending job (FIFO), or `undefined` if empty. */
  dequeue(): Promise<ReviewJob | undefined>;
  /** Number of jobs currently pending. */
  size(): Promise<number>;
}
