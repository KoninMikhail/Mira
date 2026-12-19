import type { PublishInput } from './publish-input.ts';

/**
 * Publishes a finished review. The MVP `LogPublisher` is dry-run (structured
 * log only — it never writes to GitLab). Idempotent MR comment publishing
 * is the GitLab publisher.
 */
export interface Publisher {
  publish(input: PublishInput): Promise<void>;
}
