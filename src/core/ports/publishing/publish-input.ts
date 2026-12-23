import type { ReviewResult } from '../../../contracts/worker/index.ts';
import type { Readiness } from '../../ci/index.ts';
import type { JobKey } from '../../domain/index.ts';

/** What the {@link Publisher} needs to emit a review: the target + the result. */
export interface PublishInput {
  job: JobKey;
  result: ReviewResult;
  /** Present only for completed worker reviews; stable across result redelivery. */
  publication?: { id: string; automatic: boolean };
  readiness?: Readiness | undefined;
  /** Start a new note rather than reusing a protected pre-conflict wait thread. */
  afterConflict?: boolean;
  /**
   * Explicit `@mira review` / CLI. Do not edit an old completed summary —
   * post a new note (so the reply lands at the bottom of the MR). An
   * in-progress presence ack for this SHA is still updated in place.
   */
  freshSummary?: boolean;
}
