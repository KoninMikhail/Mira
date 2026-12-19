import type { CiJob } from '../../ports/index.ts';

/** `when: manual` — optional play-button jobs, including unfinished ones. */
export function isOptionalManualJob(job: CiJob): boolean {
  return job.when === 'manual';
}
