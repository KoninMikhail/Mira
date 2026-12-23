import { isEqual } from 'es-toolkit';

import { CI_RETRY_MS, readiness } from '../ci/index.ts';
import type { CiClaim, CiWatch, CiWatchStore, VcsCiReader } from '../ports/index.ts';
import { createReviewPipeline, type ReviewPipelineDeps } from './pipeline.ts';

type WatchDeps = ReviewPipelineDeps & { ciReader: VcsCiReader; watches: CiWatchStore };

/**
 * Only an existing wait can start a review. A completed review is refreshed
 * without touching findings, the review key or the worker bus.
 */
export async function checkCiWatch(deps: WatchDeps, claim: CiClaim): Promise<void> {
  const { watch } = claim;
  if (watch.kind === 'wait') {
    let next: { watch: CiWatch; delayMs: number } | undefined;
    const handle = createReviewPipeline({
      ...deps,
      onWaiting: (job) => {
        next = {
          watch: { kind: 'wait', job },
          delayMs: job.headSha === watch.job.headSha
            ? CI_RETRY_MS
            : 0,
        };
      },
    });
    await handle(watch.job);
    await deps.watches.finish(claim, next);
    return;
  }

  if (deps.publishReplies === false) {
    await deps.watches.finish(claim, { watch, delayMs: 5 * 60_000 });
    return;
  }
  const { job } = watch;
  const snapshot = await deps.ciReader.getPresenceSnapshot(job.projectId, job.mrIid, job.headSha);
  if (!snapshot.state)
    throw new Error('GitLab did not return the MR state');
  if (snapshot.state !== 'opened') {
    await deps.watches.finish(claim);
    return;
  }
  if (!snapshot.headSha)
    throw new Error('GitLab did not return the MR head');
  if (snapshot.headSha !== job.headSha) {
    const policy = deps.resolvePolicy(job.projectId);
    const remind = !snapshot.draft && !policy.reviewOn.push && policy.reviewOn.manual;
    await deps.publisher.outdated?.(job, remind);
    await deps.watches.finish(claim);
    return;
  }

  const status = readiness(snapshot, job.timedOut);
  if (!isEqual(status, job.last))
    await deps.publisher.refresh?.(job, status);
  const active =
    ['running', 'timeout', 'unknown'].includes(status.ci) || status.merge === 'checking';
  await deps.watches.finish(claim, {
    watch: { kind: 'review', job: { ...job, last: status } },
    delayMs: active
      ? CI_RETRY_MS
      : 5 * 60_000,
  });
}
