/**
 * Hands a prepared review to the worker. Dispatcher errors propagate.
 * `no-diff-refs` becomes `not-ready`; the pipeline decides whether to wait.
 */
import type { CiContext } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import type { ReviewJob } from '../domain/index.ts';
import type { ProjectPolicy } from '../policy/index.ts';
import type { ReviewKey } from '../ports/index.ts';
import type { CommandDispatcher } from './dispatcher.ts';
import { reviewCommandId } from './review-command-id.ts';

export type ReviewDispatchOutcome =
  | 'dispatched'
  | 'duplicate'
  | 'stale-head'
  | 'not-ready'
  | 'bus-unavailable';

export interface ReviewDispatchInput {
  job: ReviewJob;
  policy: ProjectPolicy;
  reviewKey: ReviewKey;
  ci: CiContext | undefined;
}

export type ReviewDispatch = (input: ReviewDispatchInput) => Promise<ReviewDispatchOutcome>;

export function createReviewDispatch(deps: { dispatcher: CommandDispatcher }): ReviewDispatch {
  return async (input) => {
    const ci = input.ci;
    const outcome = await deps.dispatcher.dispatch({
      kind: 'review',
      commandId: reviewCommandId(input.reviewKey, input.job),
      projectId: input.job.projectId,
      mrIid: input.job.mrIid,
      expectedHeadSha: input.job.headSha,
      policy: input.policy,
      payload: {
        trigger: input.job.trigger,
        mode: input.job.full
          ? 'full'
          : 'standard',
        ...(isPresent(ci)
          ? { ci }
          : {}),
      },
      meta: {
        reviewKey: input.reviewKey,
        trigger: input.job.trigger,
        ...(isPresent(input.job.ackNoteId)
          ? { ackNoteId: input.job.ackNoteId }
          : {}),
        ...(isPresent(input.job.discussionId)
          ? { discussionId: input.job.discussionId }
          : {}),
      },
    });
    if (outcome === 'no-diff-refs')
      return 'not-ready';
    return outcome;
  };
}
