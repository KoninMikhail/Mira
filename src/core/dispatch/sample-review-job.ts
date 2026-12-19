/** Sample core inputs for dispatch tests. Not used at runtime. */
import type { TriggerKind } from '../../contracts/worker/index.ts';
import type { ReviewJob } from '../domain/index.ts';
import { HEAD_SHA } from './sample-head-sha.ts';

export function sampleReviewJob(trigger: TriggerKind = 'push'): ReviewJob {
  return {
    projectId: 'group/app',
    mrIid: 42,
    headSha: HEAD_SHA,
    trigger,
    enqueuedAt: '2026-01-01T00:00:00.000Z',
  };
}
