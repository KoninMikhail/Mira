import type { Readiness } from '../../ci/index.ts';
import type { JobKey } from '../../domain/index.ts';
import type { ReviewedHead } from '../ci-watch.ts';
import type { PublishInput } from './publish-input.ts';

/**
 * Publishes a finished review. The MVP `LogPublisher` is dry-run (structured
 * log only — it never writes to GitLab). Idempotent MR comment publishing
 * is the GitLab publisher.
 */
export interface Publisher {
  publish(input: PublishInput): Promise<void>;
  waitForConflict?(job: JobKey): Promise<void>;
  clearConflict?(job: JobKey): Promise<void>;
  refresh?(job: ReviewedHead, status: Readiness): Promise<void>;
  outdated?(job: ReviewedHead, remind: boolean): Promise<void>;
}
