import type { ReviewStatusFilter } from './types.ts';

/** Primary key of one recorded review run. */
export interface ReviewRecordKey {
  projectId: string;
  mrIid: number;
  headSha: string;
  promptVersion: string;
  partitionVersion: string;
}

/**
 * Read recorded reviews, findings, and ignores. Results are plain JSON objects.
 * This port does not call a review or assistant engine.
 */
export interface ReviewStatusQuery {
  listReviews(filter: ReviewStatusFilter): readonly unknown[] | Promise<readonly unknown[]>;
  /** `{ review, findings }` or `undefined` when the key is absent. */
  getReview(key: ReviewRecordKey): unknown | Promise<unknown>;
  listFindings(filter: ReviewStatusFilter): readonly unknown[] | Promise<readonly unknown[]>;
  listIgnores(
    filter: Pick<ReviewStatusFilter, 'projectId' | 'mrIid' | 'limit'>,
  ): readonly unknown[] | Promise<readonly unknown[]>;
}
