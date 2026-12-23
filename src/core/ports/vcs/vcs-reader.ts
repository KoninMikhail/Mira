import type { DiffRefs } from '../../../contracts/worker/index.ts';
import type { MrContext } from './mr-context.ts';

/** Read-side access to a VCS (GitLab today). */
export interface VcsReader {
  getMrContext(projectId: string, mrIid: number): Promise<MrContext>;
  /** Read the current description without fetching diffs before a rewrite. */
  getMrDescription(projectId: string, mrIid: number): Promise<string>;
  /** MR diff anchors; `undefined` while GitLab has not computed them. */
  getDiffRefs(projectId: string, mrIid: number): Promise<DiffRefs | undefined>;
}
