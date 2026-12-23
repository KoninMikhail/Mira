import type { ReviewResult } from '../../contracts/worker/index.ts';
import type { Readiness } from '../ci/index.ts';
import type { JobKey, ReviewJob } from '../domain/index.ts';

export interface ReviewedHead extends JobKey {
  verdict: ReviewResult['verdict'];
  reviewedAt: string;
  timedOut: boolean;
  last?: Readiness;
}

export type CiWatch = { kind: 'wait'; job: ReviewJob } | { kind: 'review'; job: ReviewedHead };

export interface CiClaim {
  watch: CiWatch;
  lease: string;
}

export interface CiWatchStore {
  forMr(job: JobKey): Promise<CiWatch[]>;
  schedule(watch: CiWatch, delayMs: number): Promise<void>;
  cancelWait(job: JobKey): Promise<void>;
  wake(projectId: string, mrIid: number | undefined, sha: string): Promise<void>;
  claim(): Promise<CiClaim | undefined>;
  finish(claim: CiClaim, next?: { watch: CiWatch; delayMs: number }): Promise<void>;
}
