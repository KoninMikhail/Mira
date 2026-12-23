import type { CiJob } from '../../ports/index.ts';

/** The jobs endpoint can omit `when`. Manual gates can also be mandatory. */
export function isOptionalManualJob(job: CiJob): boolean {
  return job.allowFailure && (job.when === 'manual' || job.status === 'manual');
}
