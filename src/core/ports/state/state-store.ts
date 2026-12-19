import type { ReviewResult } from '../../../contracts/worker/index.ts';
import type { ReviewKey } from './review-key.ts';

/**
 * Durable record of processed reviews and their results. SQLite for the MVP,
 * Postgres later (docs/04-architecture/overview.md §2.7). Guarantees that re-running on
 * an already-reviewed SHA is detected as "already done".
 */
export interface StateStore {
  /** True if a review for this exact key has already been recorded. */
  seen(key: ReviewKey): Promise<boolean>;
  /** Persist a completed review; marks {@link seen} for this key from now on. */
  record(key: ReviewKey, result: ReviewResult): Promise<void>;
}
