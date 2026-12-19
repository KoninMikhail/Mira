import type { ChangedFile } from '../../../contracts/worker/index.ts';

/** Minimal MR metadata + changed files (diff is taken from local checkout). */
export interface MrContext {
  projectId: string;
  mrIid: number;
  title: string;
  description: string;
  sourceBranch: string;
  targetBranch: string;
  headSha: string;
  changedFiles: ChangedFile[];
}
