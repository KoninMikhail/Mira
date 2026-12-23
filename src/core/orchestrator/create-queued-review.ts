import { CI_RETRY_MS, isExplicitReview } from '../ci/index.ts';
import type { ReviewJob } from '../domain/index.ts';
import type { CiWatchStore } from '../ports/index.ts';
import { createReviewPipeline, type ReviewPipelineDeps } from './pipeline.ts';

/**
 * A push hook and a conflict watch can wake on the same commit. Keep a single
 * owner of deferred work; an explicit review takes over even after a new push.
 */
export function createQueuedReview(deps: ReviewPipelineDeps & { watches: CiWatchStore }) {
  const pipeline = {
    ...deps,
    onWaiting: (job: ReviewJob) => deps.watches.schedule({ kind: 'wait', job }, CI_RETRY_MS),
  };
  const handle = createReviewPipeline(pipeline);
  return async (job: ReviewJob): Promise<void> => {
    const active = await deps.watches.forMr(job);
    const wait = active.find((item) => item.kind === 'wait')?.job;
    if (isExplicitReview(job.trigger)) {
      const manual = createReviewPipeline({
        ...pipeline,
        // The pending wait can still point at the head before the last push.
        onExplicitReady: () =>
          deps.watches.cancelWait(
            wait && (job.trigger === 'chatops' || wait.conflictSha)
              ? wait
              : job,
          ),
      });
      await manual(wait?.conflictSha
        ? { ...job, conflictSha: wait.conflictSha }
        : job);
      return;
    }
    const reviewed = active.some(
      (item) => item.kind === 'review' && item.job.headSha === job.headSha,
    );
    if (reviewed || wait?.conflictSha || wait?.trigger === 'chatops') {
      await deps.watches.wake(job.projectId, job.mrIid, job.headSha);
      return;
    }
    await handle(job);
  };
}
