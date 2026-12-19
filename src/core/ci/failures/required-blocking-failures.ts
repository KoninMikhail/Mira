import type { CiJob } from '../../ports/index.ts';
import { isOptionalManualJob, RED_JOB_STATUSES } from '../presence/index.ts';

export function requiredBlockingFailures(jobs: readonly CiJob[]): CiJob[] {
  return jobs.filter(
    (job) => !isOptionalManualJob(job) && !job.allowFailure && RED_JOB_STATUSES.has(job.status),
  );
}
