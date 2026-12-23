import type { CiJob } from './ci-job.ts';

/** Snapshot for the pre-review presence comment (CI wait). */
export interface PresenceSnapshot {
  /** MR description at classify time. */
  description: string;
  /** Jobs of the newest pipeline for the requested SHA. Empty if none exist yet. */
  jobs: CiJob[];
  headSha?: string;
  state?: string;
  draft?: boolean;
  mergeStatus?: string;
  hasConflicts?: boolean;
  pipelineStatus?: string;
  pipelineId?: number;
  ciUnavailable?: boolean;
}
