/** Flattened MR fields for prompts. Review unit types live under handlers/review. */
import type { ChangedFile, CiContext } from '../../contracts/worker/index.ts';

export interface PromptMrView {
  mrIid: number;
  headSha: string;
  baseSha: string;
  title: string;
  description: string;
  sourceBranch: string;
  targetBranch: string;
  changedFiles: ChangedFile[];
  ci?: CiContext;
}
