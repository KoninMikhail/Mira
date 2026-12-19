import type { PresenceSnapshot, VcsCiReader } from '../vcs/index.ts';

/** CI/presence reader seeded with a snapshot; optional `fail` to simulate API errors. */
export class FakeVcsCiReader implements VcsCiReader {
  readonly requested: Array<{ projectId: string; mrIid: number; sha: string }> = [];
  readonly tracesRequested: Array<{ projectId: string; jobId: number }> = [];
  snapshot: PresenceSnapshot = { description: '', jobs: [] };
  traces = new Map<number, string>();
  fail: Error | undefined;
  traceFail: Error | undefined;

  getPresenceSnapshot(projectId: string, mrIid: number, sha: string): Promise<PresenceSnapshot> {
    this.requested.push({ projectId, mrIid, sha });

    if (this.fail)
      return Promise.reject(this.fail);

    return Promise.resolve({
      description: this.snapshot.description,
      jobs: [...this.snapshot.jobs],
    });
  }

  getJobTrace(projectId: string, jobId: number): Promise<string> {
    this.tracesRequested.push({ projectId, jobId });

    if (this.traceFail)
      return Promise.reject(this.traceFail);

    return Promise.resolve(this.traces.get(jobId) ?? '');
  }
}
