/**
 * Classify required CI for an MR SHA. Optional manual jobs (deploy "play"
 * buttons and similar) are ignored — Mira waits only on jobs that run themselves.
 */
import type { CiJob } from '../../ports/index.ts';
import { isOptionalManualJob } from './is-optional-manual-job.ts';
import { RED_JOB_STATUSES } from './red-job-statuses.ts';

/** Still in flight. */
const RUNNING = new Set([
  'created',
  'pending',
  'running',
  'preparing',
  'waiting_for_resource',
  'scheduled',
  'waiting_for_callback',
]);

/** Finished without blocking. */
const GREEN = new Set(['success', 'skipped']);

export type RequiredCiStatus = 'running' | 'green' | 'red' | 'none';

/** Status of jobs that actually gate the review wait. */
export function classifyRequiredCi(jobs: readonly CiJob[]): RequiredCiStatus {
  const required = jobs.filter((job) => !isOptionalManualJob(job));

  if (required.length === 0)
    return 'none';

  if (required.some((job) => RUNNING.has(job.status) || isUnknownStatus(job.status)))
    return 'running';

  const blocking = required.filter((job) => !job.allowFailure);

  if (blocking.some((job) => RED_JOB_STATUSES.has(job.status)))
    return 'red';

  return 'green';
}

function isUnknownStatus(status: string): boolean {
  return (
    !RUNNING.has(status)
    && !RED_JOB_STATUSES.has(status)
    && !GREEN.has(status)
    && status !== 'manual'
  );
}
