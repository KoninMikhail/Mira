import type { DiffRefs } from '../../../contracts/worker/index.ts';
import type { MrContext, VcsReader } from '../vcs/index.ts';

/** Reader seeded with MR contexts; rejects unknown `(project, mr)`. */
export class FakeVcsReader implements VcsReader {
  readonly requested: Array<{ projectId: string; mrIid: number }> = [];
  /** Seeded diff anchors, keyed by project id, NUL, and MR iid. */
  readonly diffRefs = new Map<string, DiffRefs>();
  readonly requestedRefs: Array<{ projectId: string; mrIid: number }> = [];
  diffRefsFail: Error | undefined;
  private readonly mrs = new Map<string, MrContext>();

  constructor(seed: readonly MrContext[] = []) {
    for (const mr of seed) this.mrs.set(`${mr.projectId}\u0000${String(mr.mrIid)}`, mr);
  }

  getMrContext(projectId: string, mrIid: number): Promise<MrContext> {
    this.requested.push({ projectId, mrIid });
    const mr = this.mrs.get(`${projectId}\u0000${String(mrIid)}`);

    if (!mr)
      return Promise.reject(new Error(`MR ${projectId}!${String(mrIid)} not found`));

    return Promise.resolve(mr);
  }

  async getMrDescription(projectId: string, mrIid: number): Promise<string> {
    const mr = await this.getMrContext(projectId, mrIid);
    return mr.description;
  }

  getDiffRefs(projectId: string, mrIid: number): Promise<DiffRefs | undefined> {
    this.requestedRefs.push({ projectId, mrIid });
    if (this.diffRefsFail)
      return Promise.reject(this.diffRefsFail);
    return Promise.resolve(this.diffRefs.get(`${projectId}\u0000${String(mrIid)}`));
  }
}
