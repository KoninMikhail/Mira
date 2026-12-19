import type { PresenceSnapshot } from './presence-snapshot.ts';

/**
 * Read CI/pipeline state for an MR SHA. Mira is not a CI job — this
 * port only *reads* status (and failed-job traces) so the orchestrator can wait
 * on required jobs and pass CI as extra review evidence.
 */
export interface VcsCiReader {
  getPresenceSnapshot(projectId: string, mrIid: number, sha: string): Promise<PresenceSnapshot>;
  /** Raw job log; core truncates. Empty string when the VCS has no trace. */
  getJobTrace(projectId: string, jobId: number): Promise<string>;
}
