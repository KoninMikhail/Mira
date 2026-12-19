/**
 * Read model for recorded reviews, findings, and ignores.
 * Callers answer from these rows; this port does not run a review.
 */

/**
 * Optional filters for status reads.
 * `limit` defaults to 50 and is clamped to the inclusive range 1..100.
 */
export interface ReviewStatusFilter {
  projectId?: string;
  mrIid?: number;
  verdict?: string;
  severity?: string;
  category?: string;
  limit?: number;
}

/** One recorded review run. */
export interface StoredReview {
  projectId: string;
  mrIid: number;
  headSha: string;
  promptVersion: string;
  partitionVersion: string;
  verdict: string;
  summary: string;
  /** ISO-8601 timestamp. */
  createdAt: string;
}

/** One finding stored for a recorded review run. */
export interface StoredFinding {
  projectId: string;
  mrIid: number;
  headSha: string;
  promptVersion: string;
  partitionVersion: string;
  fingerprint: string;
  severity: string;
  category: string;
  filePath: string;
  message: string;
  lineStart: number | null;
  lineEnd: number | null;
}

/** One `@mira ignore` mute stored for a project MR. */
export interface StoredIgnore {
  projectId: string;
  mrIid: number;
  fingerprint: string;
  /** ISO-8601 timestamp. */
  createdAt: string;
}

/**
 * Durable review-status reads. Newest reviews first (`created_at DESC`),
 * with a stable tie-break on `project_id`, `mr_iid`, then `head_sha`.
 */
export interface ReviewStatusQuery {
  listReviews(filter: ReviewStatusFilter): Promise<StoredReview[]>;
  getReview(key: {
    projectId: string;
    mrIid: number;
    headSha: string;
    promptVersion: string;
    partitionVersion: string;
  }): Promise<{ review: StoredReview; findings: StoredFinding[] } | undefined>;
  listFindings(filter: ReviewStatusFilter): Promise<StoredFinding[]>;
  listIgnores(
    filter: Pick<ReviewStatusFilter, 'projectId' | 'mrIid' | 'limit'>,
  ): Promise<StoredIgnore[]>;
}
