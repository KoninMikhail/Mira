/** Valid sample messages for tests. Not used at runtime. */

import type {
  DescribeCommand,
  DescribeWorkerResult,
  DiffRefs,
  MrSnapshot,
  PolicySnapshot,
  ReplyCommand,
  RepoRef,
  ReviewCommand,
  ReviewWorkerResult,
  TargetRef,
} from './types.ts';

const ISSUED_AT = '2026-01-01T00:00:00.000Z';
const DEADLINE_AT = '2026-01-01T00:15:00.000Z';
const HEAD_SHA = 'a'.repeat(40);

export function sampleTarget(): TargetRef {
  return {
    projectId: 'group/app',
    projectPath: 'group/app',
    mrIid: 42,
    headSha: HEAD_SHA,
  };
}

export function sampleRepo(): RepoRef {
  const diffRefs: DiffRefs = {
    baseSha: 'b'.repeat(40),
    startSha: 'c'.repeat(40),
    headSha: HEAD_SHA,
  };
  return {
    httpUrl: 'https://gitlab.example.com/group/app.git',
    diffRefs,
    sourceBranch: 'feature/x',
    targetBranch: 'main',
  };
}

export function sampleMr(): MrSnapshot {
  return {
    title: 'Add parser',
    description: 'Adds a parser.',
    author: 'alice',
    changedFiles: [{ path: 'src/parser.ts', isBinary: false, isNew: true, isDeleted: false }],
  };
}

export function samplePolicy(): PolicySnapshot {
  return {
    locale: 'en',
    strictness: 'balanced',
    ignoredGlobs: ['**/*.lock'],
    maxFindings: 50,
  };
}

function commandBase(): Pick<
  ReviewCommand,
  | 'schemaVersion'
  | 'attempt'
  | 'issuedAt'
  | 'deadlineAt'
  | 'route'
  | 'model'
  | 'target'
  | 'repo'
  | 'mr'
  | 'policy'
> {
  return {
    schemaVersion: 2,
    attempt: 1,
    issuedAt: ISSUED_AT,
    deadlineAt: DEADLINE_AT,
    route: 'default',
    model: 'gpt-test',
    target: sampleTarget(),
    repo: sampleRepo(),
    mr: sampleMr(),
    policy: samplePolicy(),
  };
}

export function sampleReviewCommand(): ReviewCommand {
  return {
    ...commandBase(),
    kind: 'review',
    commandId: 'review:group/app:42:aaaa',
    payload: {
      trigger: 'push',
      mode: 'standard',
      ci: { status: 'red', failures: [{ jobName: 'test', status: 'failed', excerpt: 'boom' }] },
    },
  };
}

export function sampleDescribeCommand(): DescribeCommand {
  return {
    ...commandBase(),
    kind: 'describe',
    commandId: 'describe:group/app:42:note:7',
    payload: {
      request: { role: 'user', author: 'alice', body: '@mira describe' },
      thread: [],
    },
  };
}

export function sampleReplyCommand(): ReplyCommand {
  return {
    ...commandBase(),
    kind: 'reply',
    commandId: 'reply:group/app:42:note:8',
    payload: {
      channel: 'thread',
      discussionId: 'd1',
      question: { role: 'user', author: 'bob', body: 'Why?' },
      thread: [{ role: 'mira', body: 'Finding text' }],
    },
  };
}

export function sampleRoutedReply(): ReplyCommand {
  const command = sampleReplyCommand();
  command.payload.routing = {
    context: 'finding',
    examples: [{ phrase: 'check the fix', intent: 'check_fix' }],
  };
  return command;
}

export function sampleReviewResult(): ReviewWorkerResult {
  return {
    schemaVersion: 2,
    kind: 'review',
    commandId: 'review:group/app:42:aaaa',
    attempt: 1,
    route: 'default',
    model: 'gpt-test',
    headSha: HEAD_SHA,
    workerId: 'worker-1',
    startedAt: '2026-01-01T00:00:01.000Z',
    finishedAt: '2026-01-01T00:01:00.000Z',
    adapter: { name: 'openai', version: '7.74.1' },
    harnessRevision: 'default@12345678',
    usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 },
    outcome: {
      status: 'succeeded',
      degradations: [],
      output: {
        verdict: 'risks',
        summary: 'One issue.',
        findings: [
          {
            severity: 'major',
            category: 'bug',
            filePath: 'src/parser.ts',
            message: 'Null deref',
            lineStart: 3,
            lineEnd: 4,
          },
        ],
      },
    },
  };
}

export function sampleFailedResult(): DescribeWorkerResult {
  return {
    schemaVersion: 2,
    kind: 'describe',
    commandId: 'describe:group/app:42:note:7',
    attempt: 1,
    route: 'default',
    model: 'gpt-test',
    headSha: HEAD_SHA,
    workerId: 'worker-1',
    startedAt: '2026-01-01T00:00:01.000Z',
    finishedAt: '2026-01-01T00:01:00.000Z',
    adapter: { name: 'openai', version: '7.74.1' },
    harnessRevision: 'default@87654321',
    outcome: {
      status: 'failed',
      failure: { class: 'transient', code: 'network', message: 'fetch failed' },
    },
  };
}
