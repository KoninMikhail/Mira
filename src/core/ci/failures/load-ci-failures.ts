/**
 * Collect failed required-job evidence for the reviewer. Trace truncation and
 * which jobs count as blocking live in core — the VCS adapter only fetches raw
 * logs.
 */
import type { CiFailure } from '../../../contracts/worker/index.ts';
import type { CiJob, VcsCiReader } from '../../ports/index.ts';
import { CI_FAILURE_JOB_CAP } from '../constants.ts';
import { excerptTrace } from './excerpt-trace.ts';
import { requiredBlockingFailures } from './required-blocking-failures.ts';

export async function loadCiFailures(
  reader: VcsCiReader,
  projectId: string,
  jobs: readonly CiJob[],
): Promise<CiFailure[]> {
  const failed = requiredBlockingFailures(jobs).slice(0, CI_FAILURE_JOB_CAP);
  const out: CiFailure[] = [];
  for (const job of failed) {
    const item: CiFailure = { jobName: job.name, status: job.status };
    try {
      const excerpt = excerptTrace(await reader.getJobTrace(projectId, job.id));

      if (excerpt !== '')
        item.excerpt = excerpt;
    } catch {
      // Name + status still help; missing log is not fatal.
    }
    out.push(item);
  }
  return out;
}
