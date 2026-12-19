/** Sample core inputs for dispatch tests. Not used at runtime. */
import type { ReviewKey } from '../ports/index.ts';
import { HEAD_SHA } from './sample-head-sha.ts';

export function sampleReviewKey(): ReviewKey {
  return {
    projectId: 'group/app',
    mrIid: 42,
    headSha: HEAD_SHA,
    promptVersion: 'review.v5',
    partitionVersion: 'single.v1',
  };
}
