import type { JobKey } from '../../domain/index.ts';

/**
 * Identifies one review run for idempotency. Beyond the MR/SHA it also pins the
 * behavior versions, so bumping the prompt or partitioning re-reviews the same
 * SHA (docs/04-architecture/review-pipeline.md §6, §8).
 */
export interface ReviewKey extends JobKey {
  /** Version of the prompt template used (e.g. `review.v1`). */
  promptVersion: string;
  /** Version of the decomposition/partition logic. */
  partitionVersion: string;
}
