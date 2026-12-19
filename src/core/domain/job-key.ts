/**
 * Identity of a single review target: a specific MR pinned to a specific head
 * SHA. This triple is the idempotency anchor — automatic triggers skip a SHA
 * already recorded; `@mira review` / CLI re-run it
 * (see docs/04-architecture/review-pipeline.md §6).
 */
export interface JobKey {
  projectId: string;
  mrIid: number;
  /** Head commit SHA the review is pinned to. */
  headSha: string;
}
