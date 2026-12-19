/** Sample core inputs for dispatch tests. Not used at runtime. */
import type { MrContext } from '../ports/index.ts';
import { HEAD_SHA } from './sample-head-sha.ts';

export function sampleMrContext(): MrContext {
  return {
    projectId: 'group/app',
    mrIid: 42,
    title: 'Add parser',
    description: 'Adds a parser.',
    sourceBranch: 'feature/x',
    targetBranch: 'main',
    headSha: HEAD_SHA,
    changedFiles: [{ path: 'src/parser.ts', isBinary: false, isNew: true, isDeleted: false }],
  };
}
