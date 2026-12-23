import type { CiJob } from '../../ports/index.ts';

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

export type RequiredCiStatus = 'running' | 'green' | 'red' | 'none' | 'blocked' | 'canceled';

/** Status of jobs that actually gate the review wait. */
export function classifyRequiredCi(
  jobs: readonly CiJob[],
  pipelineStatus?: string,
): RequiredCiStatus {
  const required = jobs.filter((job) => !job.allowFailure);
  if (pipelineStatus === 'failed' || required.some((job) => job.status === 'failed'))
    return 'red';
  if (pipelineStatus === 'canceled' || required.some((job) => job.status === 'canceled'))
    return 'canceled';
  const optionalManual = jobs.some((job) => job.status === 'manual' && job.allowFailure);
  const requiredManual = required.some((job) => job.status === 'manual');
  if (pipelineStatus === 'blocked' || (pipelineStatus === 'manual' && !optionalManual))
    return 'blocked';
  if (requiredManual) {
    // Jobs in later stages may remain "created" behind a manual gate.
    const running = required.some((job) => job.status !== 'created' && RUNNING.has(job.status));
    return running
      ? 'running'
      : 'blocked';
  }
  if (required.some((job) => !GREEN.has(job.status)))
    return 'running';
  const optionalRunning = jobs.some((job) => job.allowFailure && RUNNING.has(job.status));
  const pipelineActive =
    pipelineStatus && !GREEN.has(pipelineStatus) && pipelineStatus !== 'manual';
  if (pipelineActive && !optionalRunning)
    return 'running';
  return required.length > 0 || pipelineStatus === 'success'
    ? 'green'
    : 'none';
}
