/** Project the command's target, MR, and branches into a prompt view. */
import type { CiContext, WorkerCommand } from '../../contracts/worker/index.ts';
import type { PromptMrView } from './types.ts';

export function promptMrView(command: WorkerCommand, ci: CiContext | undefined): PromptMrView {
  return {
    mrIid: command.target.mrIid,
    headSha: command.target.headSha,
    baseSha: command.repo.diffRefs.baseSha,
    title: command.mr.title,
    description: command.mr.description,
    sourceBranch: command.repo.sourceBranch,
    targetBranch: command.repo.targetBranch,
    changedFiles: command.mr.changedFiles,
    ...(ci
      ? { ci }
      : {}),
  };
}
